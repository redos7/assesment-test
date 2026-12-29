import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import {
  FormField,
  form,
  maxLength,
  min,
  pattern,
  required,
  submit,
  validate,
} from '@angular/forms/signals';
import { ApiFailure, ReservationsApi, keepLatest, toFailure } from '../core/api';
import { Clock } from '../core/clock';
import { LiveUpdates } from '../core/live-updates';
import { Availability, Reservation, TableAvailability } from '../core/models';
import { MoneyPipe } from '../core/money';
import { priceExtras } from '../core/pricing';
import { Restaurants } from '../core/restaurants';
import {
  MAX_DURATION,
  MIN_DURATION,
  SLOT,
  atMinutes,
  defaultStart,
  formatClock,
  formatDuration,
  minutesInto,
  timeOf,
} from '../core/time';
import { Prefill } from './drawer';

const DEFAULT_DURATION = 90;

interface FormValue {
  restaurantId: string;
  date: string;
  /** Minutes after midnight of the service date, as text because it is bound to a select. */
  start: string;
  duration: string;
  partySize: number | null;
  tableId: number | null;
  serviceIds: number[];
  guestName: string;
  guestPhone: string;
  notes: string;
}

@Component({
  selector: 'app-reservation-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormField, MoneyPipe],
  templateUrl: './reservation-form.html',
  styleUrl: './reservation-form.scss',
})
export class ReservationForm {
  private readonly api = inject(ReservationsApi);
  private readonly clock = inject(Clock);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly restaurants = inject(Restaurants);

  /** The reservation to edit, or undefined to create one from `prefill`. */
  readonly reservation = input<Reservation>();
  readonly prefill = input<Prefill>();
  readonly saved = output<Reservation>();
  readonly failed = output<ApiFailure | null>();

  private readonly initial = computed(() => {
    this.reservation();
    this.prefill();
    // Only a different booking resets the form, not the passing of time.
    return untracked(() => this.initialValue());
  });
  protected readonly value = linkedSignal<FormValue>(() => this.initial());

  protected readonly form = form(this.value, (p) => {
    required(p.date, { message: 'Choose a date.' });
    validate(p.date, ({ value }) =>
      value() && value() < this.today() && value() !== this.reservation()?.serviceDate
        ? { kind: 'past', message: 'This date has passed.' }
        : undefined,
    );
    required(p.partySize, { message: 'Enter the number of guests.' });
    min(p.partySize, 1, { message: 'A party needs at least one guest.' });
    validate(p.partySize, ({ value }) =>
      Number.isInteger(value() ?? 1)
        ? undefined
        : { kind: 'integer', message: 'Enter a whole number.' },
    );
    validate(p.guestName, ({ value }) =>
      value().trim() ? undefined : { kind: 'required', message: 'Enter the guest’s name.' },
    );
    maxLength(p.guestName, 120, { message: 'Use at most 120 characters.' });
    maxLength(p.guestPhone, 30, { message: 'Use at most 30 characters.' });
    pattern(p.guestPhone, /^[+\d\s().-]*$/, {
      message: 'Use only digits, spaces and + ( ) - .',
    });
    maxLength(p.notes, 1000, { message: 'Use at most 1,000 characters.' });
    validate(p.tableId, ({ value, valueOf }) => this.tableError(value(), valueOf(p.partySize)));
    validate(p.serviceIds, ({ value }) => {
      const gone = this.availability()?.services.find(
        (s) => s.remaining === 0 && value().includes(s.id),
      );
      return gone && { kind: 'taken', message: `${gone.name} is fully booked at this time.` };
    });
  });

  // Computed as primitives, so typing a name does not look up availability again.
  private readonly restaurantId = computed(() => Number(this.value().restaurantId));
  private readonly date = computed(() => this.value().date);
  private readonly start = computed(() => Number(this.value().start));
  private readonly duration = computed(() => Number(this.value().duration));

  protected readonly restaurant = computed(() =>
    this.restaurants.all().find((r) => r.id === this.restaurantId())!,
  );
  private readonly now = computed(() => this.clock.now(this.restaurant()));
  private readonly today = computed(() => this.clock.today(this.restaurant()));
  private readonly startsAt = computed(() =>
    this.date() ? atMinutes(this.date(), this.start()) : null,
  );
  private readonly endsAt = computed(() =>
    this.date() ? atMinutes(this.date(), this.start() + this.duration()) : null,
  );

  protected readonly startOptions = computed(() => {
    const { opensMin, closesMin } = this.restaurant();
    const options: { value: string; label: string }[] = [];
    for (let m = opensMin; m <= closesMin - MIN_DURATION; m += SLOT) {
      const isOver = this.date() && atMinutes(this.date(), m + MIN_DURATION) <= this.now();
      if (isOver && m !== this.start()) continue;
      options.push({
        value: String(m),
        label: m >= 1440 ? `${formatClock(m)} (after midnight)` : formatClock(m),
      });
    }
    return options;
  });
  private readonly longest = computed(() =>
    Math.min(MAX_DURATION, this.restaurant().closesMin - this.start()),
  );
  protected readonly durationOptions = computed(() => {
    const options: { value: string; label: string }[] = [];
    for (let m = MIN_DURATION; m <= this.longest(); m += SLOT) {
      options.push({
        value: String(m),
        label: `${formatDuration(m)}, until ${formatClock(this.start() + m)}`,
      });
    }
    return options;
  });

  private readonly availabilityResource = httpResource<Availability>(() => {
    const from = this.startsAt();
    const to = this.endsAt();
    if (!from || !to || this.duration() > this.longest()) return undefined;
    const reservation = this.reservation();
    return {
      url: `/api/restaurants/${this.restaurantId()}/availability`,
      params: { from, to, ...(reservation && { excludeReservationId: reservation.id }) },
    };
  });
  private readonly availability = keepLatest(this.availabilityResource);
  protected readonly availabilityFailed = computed(() => !!this.availabilityResource.error());

  protected readonly areas = computed(() => {
    const tables = this.availability()?.tables ?? [];
    const partySize = this.value().partySize ?? 1;
    return this.restaurant()
      .areas.map((area) => ({
        ...area,
        tables: tables
          .filter((t) => t.areaId === area.id)
          .map((t) => ({
            ...t,
            hint: !t.isFree ? 'Taken' : `${t.seats} seats`,
            disabled: !t.isFree || t.seats < partySize,
          })),
      }))
      .filter((area) => area.tables.length > 0);
  });

  protected readonly services = computed(() =>
    (this.availability()?.services ?? []).map((s) => ({
      ...s,
      checked: this.value().serviceIds.includes(s.id),
      hint:
        s.remaining === 0
          ? 'Fully booked at this time'
          : s.remaining !== null
            ? `${s.remaining} available`
            : '',
    })),
  );

  protected readonly priceLines = computed(() =>
    priceExtras(this.restaurant(), this.value(), this.reservation()),
  );
  protected readonly total = computed(() =>
    this.priceLines().reduce((sum, line) => sum + line.cents, 0),
  );

  protected readonly showErrors = signal(false);
  /**
   * Whether anything differs from the start. `form().dirty()` does not work for this: Angular sets
   * it for date and number inputs as soon as they render.
   */
  readonly dirty = computed(() => {
    const comparable = (v: FormValue) =>
      JSON.stringify({ ...v, serviceIds: [...v.serviceIds].sort((a, b) => a - b) });
    return comparable(this.value()) !== comparable(this.initial());
  });

  constructor() {
    // A later start leaves less time before closing.
    effect(() => {
      const longest = this.longest();
      if (this.duration() > longest) {
        this.value.update((v) => ({ ...v, duration: String(longest) }));
      }
    });
    inject(LiveUpdates).onChange(
      () => this.availabilityResource.reload(),
      (change) => change.restaurantId === this.restaurantId(),
    );
  }

  protected changeRestaurant(): void {
    const restaurant = this.restaurant();
    this.value.update((v) => ({
      ...v,
      tableId: null,
      serviceIds: [],
      start: String(defaultStart(v.date, this.clock.now(restaurant), restaurant)),
    }));
  }

  protected chooseTable(tableId: number): void {
    this.form.tableId().value.set(tableId);
  }

  protected toggleService(id: number): void {
    this.form
      .serviceIds()
      .value.update((ids) =>
        ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id],
      );
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    this.failed.emit(null);
    this.showErrors.set(true);
    const isValid = await submit(this.form, async () => {
      const v = this.value();
      const input = {
        tableId: v.tableId!,
        startsAt: this.startsAt()!,
        endsAt: this.endsAt()!,
        partySize: v.partySize!,
        guestName: v.guestName.trim(),
        guestPhone: v.guestPhone.trim(),
        notes: v.notes.trim(),
        serviceIds: v.serviceIds,
      };
      const before = this.reservation();
      try {
        this.saved.emit(await (before ? this.api.update(before, input) : this.api.create(input)));
      } catch (error) {
        this.failed.emit(toFailure(error));
        this.availabilityResource.reload();
      }
    });
    if (!isValid) {
      setTimeout(() =>
        this.host.nativeElement
          .querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid] input:enabled')
          ?.focus(),
      );
    }
  }

  private tableError(tableId: number | null, partySize: number | null) {
    if (tableId === null) return { kind: 'required', message: 'Choose a table.' };
    const table = this.availability()?.tables.find((t) => t.id === tableId);
    if (!table) return undefined;
    if (!table.isFree) return { kind: 'taken', message: this.describeConflict(table) };
    if (partySize && partySize > table.seats) {
      return { kind: 'small', message: `Table ${table.name} only seats ${table.seats}.` };
    }
    return undefined;
  }

  private describeConflict(table: TableAvailability): string {
    const [other] = table.reservations;
    return `Table ${table.name} is taken ${timeOf(other.startsAt)}–${timeOf(other.endsAt)} by ${other.guestName}.`;
  }

  private initialValue(): FormValue {
    const existing = this.reservation();
    if (existing) {
      const start = minutesInto(existing.serviceDate, existing.startsAt);
      const end = minutesInto(existing.serviceDate, existing.endsAt);
      return {
        restaurantId: String(existing.restaurantId),
        date: existing.serviceDate,
        start: String(start),
        duration: String(Math.max(MIN_DURATION, end - start)),
        partySize: existing.partySize,
        tableId: existing.tableId,
        serviceIds: existing.services.map((s) => s.id),
        guestName: existing.guestName,
        guestPhone: existing.guestPhone,
        notes: existing.notes,
      };
    }
    const prefill = this.prefill()!;
    const restaurant = this.restaurants.all().find((r) => r.id === prefill.restaurantId)!;
    const date = prefill.date ?? this.clock.today(restaurant);
    const start = prefill.startMin ?? defaultStart(date, this.clock.now(restaurant), restaurant);
    return {
      restaurantId: String(restaurant.id),
      date,
      start: String(start),
      duration: String(
        prefill.duration ?? Math.min(DEFAULT_DURATION, restaurant.closesMin - start),
      ),
      partySize: prefill.partySize ?? 2,
      tableId: prefill.tableId ?? null,
      serviceIds: [],
      guestName: '',
      guestPhone: '',
      notes: '',
    };
  }
}
