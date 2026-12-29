import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { keepLatest } from '../core/api';
import { Clock } from '../core/clock';
import { LiveUpdates } from '../core/live-updates';
import { Availability, TableAvailability } from '../core/models';
import { MoneyPipe } from '../core/money';
import { guests } from '../core/reservations';
import { Restaurants } from '../core/restaurants';
import {
  MIN_DURATION,
  SLOT,
  atMinutes,
  defaultStart,
  formatClock,
  formatDate,
  formatDuration,
  timeOf,
} from '../core/time';
import { Drawer } from '../reservation/drawer';
import { LoadError } from '../shared/load-error';
import { RestaurantSelect } from '../shared/restaurant-select';
import { StatusBadge } from '../shared/status-badge';

const DURATIONS = [30, 60, 90, 120, 150, 180, 240];

@Component({
  selector: 'app-tables-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadError, MoneyPipe, RestaurantSelect, StatusBadge],
  templateUrl: './tables-page.html',
  styleUrl: './tables-page.scss',
})
export class TablesPage {
  private readonly clock = inject(Clock);
  private readonly drawer = inject(Drawer);
  private readonly restaurants = inject(Restaurants);
  protected readonly restaurant = computed(() => this.restaurants.selected()!);

  protected readonly date = linkedSignal(() => {
    const restaurant = this.restaurant();
    return untracked(() => this.clock.today(restaurant));
  });
  protected readonly start = linkedSignal(() => {
    const restaurant = this.restaurant();
    return untracked(() => defaultStart(this.date(), this.clock.now(restaurant), restaurant));
  });
  private readonly wantedDuration = signal(90);
  protected readonly duration = computed(() =>
    Math.min(this.wantedDuration(), this.restaurant().closesMin - this.start()),
  );
  protected readonly partySize = signal(2);

  protected readonly startOptions = computed(() => {
    const { opensMin, closesMin } = this.restaurant();
    const count = Math.floor((closesMin - MIN_DURATION - opensMin) / SLOT) + 1;
    return Array.from({ length: count }, (_, i) => {
      const value = opensMin + i * SLOT;
      return { value, label: formatClock(value) };
    });
  });
  protected readonly durationOptions = computed(() =>
    [...new Set([...DURATIONS, this.duration()])]
      .filter((d) => this.start() + d <= this.restaurant().closesMin)
      .sort((a, b) => a - b)
      .map((value) => ({ value, label: formatDuration(value) })),
  );

  protected readonly resource = httpResource<Availability>(() => ({
    url: `/api/restaurants/${this.restaurant().id}/availability`,
    params: {
      from: atMinutes(this.date(), this.start()),
      to: atMinutes(this.date(), this.start() + this.duration()),
    },
  }));
  protected readonly availability = keepLatest(this.resource);
  protected readonly isStale = computed(() => this.resource.status() === 'loading');

  protected readonly areas = computed(() => {
    const tables = this.availability()?.tables ?? [];
    return this.restaurant()
      .areas.map((area) => ({ ...area, tables: tables.filter((t) => t.areaId === area.id) }))
      .filter((area) => area.tables.length > 0);
  });
  protected readonly suitable = computed(
    () => (this.availability()?.tables ?? []).filter((t) => t.isFree && this.fits(t)).length,
  );
  protected readonly period = computed(() => {
    const until = formatClock(this.start() + this.duration());
    return `${formatDate(this.date(), 'long')}, ${formatClock(this.start())}–${until}`;
  });

  constructor() {
    inject(LiveUpdates).onChange(
      () => this.resource.reload(),
      (change) => change.restaurantId === this.restaurant().id,
    );
  }

  protected readonly guests = guests;
  protected readonly timeOf = timeOf;

  protected setDate(date: string): void {
    if (date) this.date.set(date);
  }

  protected setDuration(minutes: number): void {
    this.wantedDuration.set(minutes);
  }

  protected setPartySize(value: number): void {
    if (Number.isInteger(value) && value > 0) this.partySize.set(value);
  }

  protected fits(table: TableAvailability): boolean {
    return table.seats >= this.partySize();
  }

  protected freeText(table: TableAvailability): string {
    return table.next
      ? `Until ${timeOf(table.next.startsAt)}, then ${table.next.guestName}`
      : 'Until closing';
  }

  protected remainingText(remaining: number | null): string {
    if (remaining === null) return 'available';
    return remaining === 0 ? 'fully booked' : `${remaining} left`;
  }

  protected reserve(table: TableAvailability): void {
    this.drawer.create({
      restaurantId: this.restaurant().id,
      date: this.date(),
      startMin: this.start(),
      duration: this.duration(),
      tableId: table.id,
      partySize: this.partySize(),
    });
  }

  protected open(reservation: TableAvailability['reservations'][number]): void {
    this.drawer.open(reservation);
  }
}
