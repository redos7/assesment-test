import { formatMinutes, serviceDateFor, serviceWindow } from '../lib/time.js';
import { ApiError } from '../lib/errors.js';
import type { Restaurant, Service } from '../restaurants/restaurants.repository.js';
import type { Reservation, ReservationsRepository } from './reservations.repository.js';

export interface TableAvailability {
  id: number;
  name: string;
  seats: number;
  areaId: number;
  areaName: string;
  areaFeeCents: number;
  isFree: boolean;
  /** Reservations holding the table during the requested time. */
  reservations: Reservation[];
  /** When free: how long it stays free. When taken: null. */
  freeUntil: string | null;
  /** The next party on this table after the requested time, on the same service date. */
  next: Reservation | null;
}

export interface ServiceAvailability extends Service {
  /** How many more parties can book it for the requested time; null means no limit. */
  remaining: number | null;
}

export interface Availability {
  serviceDate: string;
  from: string;
  to: string;
  tables: TableAvailability[];
  services: ServiceAvailability[];
}

/** The most parties using a service at any single moment between `from` and `to`. */
export function peakUsage(
  serviceId: number,
  reservations: Pick<Reservation, 'startsAt' | 'endsAt' | 'services'>[],
  from: string,
  to: string,
): number {
  const users = reservations.filter(
    (r) => r.startsAt < to && r.endsAt > from && r.services.some((s) => s.id === serviceId),
  );
  // Usage only rises when someone starts, so the peak is at `from` or at one of the start times.
  const moments = [from, ...users.map((r) => r.startsAt).filter((start) => start > from)];
  return Math.max(
    ...moments.map((at) => users.filter((r) => r.startsAt <= at && r.endsAt > at).length),
  );
}

export function requireServiceDate(restaurant: Restaurant, from: string, to: string): string {
  const serviceDate = serviceDateFor(from, to, restaurant);
  if (!serviceDate) {
    throw new ApiError(
      422,
      'OUTSIDE_OPENING_HOURS',
      `${restaurant.name} is open ${formatMinutes(restaurant.opensMin)}–${formatMinutes(restaurant.closesMin)}.`,
    );
  }
  return serviceDate;
}

export function getAvailability(
  reservations: ReservationsRepository,
  restaurant: Restaurant,
  from: string,
  to: string,
  excludeReservationId?: number,
): Availability {
  const serviceDate = requireServiceDate(restaurant, from, to);
  const closing = serviceWindow(serviceDate, restaurant).to;
  const active = reservations.findActiveBetween(
    restaurant.id,
    from,
    closing > to ? closing : to,
    excludeReservationId,
  );
  const areas = new Map(restaurant.areas.map((area) => [area.id, area]));

  return {
    serviceDate,
    from,
    to,
    tables: restaurant.tables.map((table) => {
      const area = areas.get(table.areaId)!;
      const onTable = active.filter((r) => r.tableId === table.id);
      const during = onTable.filter((r) => r.startsAt < to);
      const next = onTable.find((r) => r.startsAt >= to) ?? null;
      const isFree = during.length === 0;
      return {
        ...table,
        areaName: area.name,
        areaFeeCents: area.feeCents,
        isFree,
        reservations: during,
        freeUntil: isFree ? (next?.startsAt ?? closing) : null,
        next,
      };
    }),
    services: restaurant.services.map((service) => ({
      ...service,
      remaining:
        service.maxConcurrent === null
          ? null
          : Math.max(0, service.maxConcurrent - peakUsage(service.id, active, from, to)),
    })),
  };
}
