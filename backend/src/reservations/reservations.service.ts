import { inTransaction, type Database } from '../db/database.js';
import { ApiError, notFound } from '../lib/errors.js';
import {
  MAX_DURATION_MINUTES,
  MIN_DURATION_MINUTES,
  ceilToSlot,
  currentServiceDate,
  localNow,
  toMinutes,
} from '../lib/time.js';
import type { LiveEvents } from '../live/live-events.js';
import type { Restaurant, RestaurantsRepository } from '../restaurants/restaurants.repository.js';
import { peakUsage, requireServiceDate } from './availability.js';
import type {
  Reservation,
  ReservationRecord,
  ReservationsRepository,
} from './reservations.repository.js';
import type {
  ReservationFilter,
  ReservationInput,
  ReservationUpdate,
  Status,
  StatusChange,
} from './reservations.schema.js';

/** Every step can be undone, because hosts tap the wrong button during a busy service. */
const TRANSITIONS: Record<Status, Status[]> = {
  booked: ['seated', 'cancelled', 'no_show'],
  seated: ['completed', 'booked'],
  completed: ['seated'],
  cancelled: ['booked'],
  no_show: ['booked'],
};

const releasesTable = (status: Status) => status === 'cancelled' || status === 'no_show';

const label = (status: Status) => status.replace('_', '-');

export class ReservationsService {
  constructor(
    private readonly db: Database,
    private readonly reservations: ReservationsRepository,
    private readonly restaurants: RestaurantsRepository,
    private readonly live: LiveEvents,
    private readonly clock: () => Date,
  ) {}

  get(id: number): Reservation {
    const reservation = this.reservations.find(id);
    if (!reservation) throw notFound('Reservation');
    return reservation;
  }

  search(filter: ReservationFilter): { items: Reservation[]; total: number } {
    const now = this.clock();
    return this.reservations.search(
      filter,
      Object.fromEntries(this.restaurants.list().map((r) => [r.id, localNow(r.timezone, now)])),
    );
  }

  create(input: ReservationInput): Reservation {
    const created = this.write(() => {
      const restaurant = this.restaurants.getByTable(input.tableId);
      const { record, services } = this.plan(restaurant, input);
      const id = this.reservations.insert(record, this.timestamp());
      this.reservations.setServices(id, services);
      return this.get(id);
    });
    this.announce('created', created, [created.serviceDate]);
    return created;
  }

  update(id: number, input: ReservationUpdate): Reservation {
    const { before, after } = this.write(() => {
      const before = this.getCurrent(id, input.version);
      if (before.status !== 'booked' && before.status !== 'seated') {
        throw new ApiError(
          409,
          'INVALID_STATUS_CHANGE',
          `This reservation is ${label(before.status)}. Reopen it before editing.`,
        );
      }
      const restaurant = this.restaurants.getByTable(input.tableId);
      if (restaurant.id !== before.restaurantId) {
        throw new ApiError(
          422,
          'VALIDATION',
          'A reservation cannot move to another restaurant. Cancel it and book a new one.',
        );
      }
      const { record, services } = this.plan(restaurant, input, before);
      this.reservations.update(id, record, this.timestamp());
      this.reservations.setServices(id, services);
      return { before, after: this.get(id) };
    });
    this.announce('updated', after, [before.serviceDate, after.serviceDate]);
    return after;
  }

  changeStatus(id: number, change: StatusChange): Reservation {
    const updated = this.write(() => {
      const current = this.getCurrent(id, change.version);
      if (!TRANSITIONS[current.status].includes(change.status)) {
        throw new ApiError(
          409,
          'INVALID_STATUS_CHANGE',
          `A ${label(current.status)} reservation cannot become ${label(change.status)}.`,
        );
      }

      const restaurant = this.restaurants.get(current.restaurantId);
      const now = localNow(restaurant.timezone, this.clock());
      if (
        (change.status === 'seated' || change.status === 'no_show') &&
        current.serviceDate > currentServiceDate(now, restaurant)
      ) {
        throw new ApiError(
          409,
          'INVALID_STATUS_CHANGE',
          `This reservation is for ${current.serviceDate}, which has not come yet.`,
        );
      }

      // Restoring a cancelled booking claims the table and services again.
      if (releasesTable(current.status)) this.assertAvailable(restaurant, current, current);

      // A party that leaves early gives the table back for the rest of its slot.
      const leftAt = ceilToSlot(now);
      const leftEarly =
        change.status === 'completed' && leftAt > current.startsAt && leftAt < current.endsAt;

      this.reservations.setStatus(
        id,
        {
          status: change.status,
          endsAt: leftEarly ? leftAt : current.endsAt,
          billCents: change.status === 'completed' ? change.billCents! : null,
        },
        this.timestamp(),
      );
      return this.get(id);
    });
    this.announce('updated', updated, [updated.serviceDate]);
    return updated;
  }

  delete(id: number, version: number): void {
    const deleted = this.write(() => {
      const current = this.getCurrent(id, version);
      if (current.status === 'completed') {
        throw new ApiError(
          409,
          'INVALID_STATUS_CHANGE',
          'Completed reservations are part of the revenue history. Reopen it first to delete it.',
        );
      }
      this.reservations.delete(id);
      return current;
    });
    this.announce('deleted', deleted, [deleted.serviceDate]);
  }

  /** Checks every booking rule and works out what to store. */
  private plan(restaurant: Restaurant, input: ReservationInput, before?: Reservation) {
    const duration = toMinutes(input.endsAt) - toMinutes(input.startsAt);
    if (duration < MIN_DURATION_MINUTES || duration > MAX_DURATION_MINUTES) {
      throw new ApiError(
        422,
        'VALIDATION',
        `A reservation lasts between ${MIN_DURATION_MINUTES} minutes and ${MAX_DURATION_MINUTES / 60} hours.`,
      );
    }
    const serviceDate = requireServiceDate(restaurant, input.startsAt, input.endsAt);

    // Guest details of a party that overstays its slot can still be corrected.
    const moved =
      !before ||
      input.tableId !== before.tableId ||
      input.startsAt !== before.startsAt ||
      input.endsAt !== before.endsAt;
    if (moved) this.assertNotOver(restaurant, input.endsAt);

    const table = restaurant.tables.find((t) => t.id === input.tableId)!;
    if (input.partySize > table.seats) {
      throw new ApiError(
        422,
        'PARTY_TOO_LARGE',
        `Table ${table.name} seats ${table.seats}. Choose a larger table for ${input.partySize} guests.`,
      );
    }

    const services = input.serviceIds.map((id) => {
      const service = restaurant.services.find((s) => s.id === id);
      if (!service) {
        throw new ApiError(422, 'VALIDATION', `${restaurant.name} does not offer this service.`);
      }
      // Services that were already booked keep the price the guest agreed to.
      const agreed = before?.services.find((s) => s.id === id)?.priceCents;
      return { id, name: service.name, priceCents: agreed ?? service.priceCents };
    });

    const area = restaurant.areas.find((a) => a.id === table.areaId)!;
    const keepsArea =
      before && restaurant.tables.find((t) => t.id === before.tableId)?.areaId === area.id;

    this.assertAvailable(restaurant, { ...input, services }, before);

    const record: ReservationRecord = {
      restaurantId: restaurant.id,
      tableId: table.id,
      serviceDate,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      guestName: input.guestName,
      guestPhone: input.guestPhone,
      partySize: input.partySize,
      notes: input.notes,
      areaFeeCents: keepsArea ? before.areaFeeCents : area.feeCents,
    };
    return { record, services };
  }

  private assertAvailable(
    restaurant: Restaurant,
    wanted: Pick<Reservation, 'tableId' | 'startsAt' | 'endsAt' | 'services'>,
    existing?: Reservation,
  ): void {
    const { startsAt, endsAt } = wanted;
    const others = this.reservations.findActiveBetween(
      restaurant.id,
      startsAt,
      endsAt,
      existing?.id,
    );

    const conflict = others.find((r) => r.tableId === wanted.tableId);
    if (conflict) {
      throw new ApiError(
        409,
        'TABLE_TAKEN',
        `Table ${conflict.tableName} is taken ${conflict.startsAt.slice(11)}–${conflict.endsAt.slice(11)} by ${conflict.guestName}.`,
        { reservationId: conflict.id },
      );
    }

    for (const { id } of wanted.services) {
      const service = restaurant.services.find((s) => s.id === id)!;
      if (
        service.maxConcurrent !== null &&
        peakUsage(id, others, startsAt, endsAt) >= service.maxConcurrent
      ) {
        throw new ApiError(
          409,
          'SERVICE_UNAVAILABLE',
          `${service.name} is already fully booked at this time.`,
          { serviceId: id },
        );
      }
    }
  }

  private assertNotOver(restaurant: Restaurant, endsAt: string): void {
    // Only the end is checked: a walk-in is often entered a few minutes after sitting down.
    if (endsAt <= localNow(restaurant.timezone, this.clock())) {
      throw new ApiError(422, 'IN_THE_PAST', 'This time has already passed.');
    }
  }

  private getCurrent(id: number, version: number): Reservation {
    const current = this.get(id);
    if (current.version !== version) {
      throw new ApiError(
        409,
        'STALE_VERSION',
        'Someone else changed this reservation while you had it open. Review the latest version and try again.',
      );
    }
    return current;
  }

  private write<T>(work: () => T): T {
    try {
      return inTransaction(this.db, work);
    } catch (error) {
      if (error instanceof Error && error.message === 'TABLE_TAKEN') {
        throw new ApiError(409, 'TABLE_TAKEN', 'This table was just taken for that time.');
      }
      throw error;
    }
  }

  private timestamp(): string {
    return this.clock().toISOString();
  }

  private announce(
    type: 'created' | 'updated' | 'deleted',
    reservation: Reservation,
    serviceDates: string[],
  ): void {
    this.live.publish({
      type,
      reservationId: reservation.id,
      restaurantId: reservation.restaurantId,
      serviceDates: [...new Set(serviceDates)],
    });
  }
}
