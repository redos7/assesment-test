import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { DiningTable, Reservation, Restaurant } from '../core/models';
import { MoneyPipe } from '../core/money';
import {
  attention,
  guests,
  guestsOverTime,
  holdsTable,
  isCurrent,
  statusLabels,
} from '../core/reservations';
import {
  MIN_DURATION,
  SLOT,
  atMinutes,
  formatClock,
  formatDuration,
  minutesInto,
  timeOf,
} from '../core/time';
import { Drawer } from '../reservation/drawer';
import { Icon } from '../shared/icon';

const LOAD_STEP = 30;
const DEFAULT_DURATION = 90;

/** Hour labels this close to the current time would be half hidden behind its label. */
const HIDE_BEFORE_NOW = 55;
const HIDE_AFTER_NOW = 25;

/** One day at one restaurant: a row per table, with time running from opening to closing. */
@Component({
  selector: 'app-timeline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, MoneyPipe],
  templateUrl: './timeline.html',
  styleUrl: './timeline.scss',
})
export class Timeline {
  protected readonly drawer = inject(Drawer);

  readonly restaurant = input.required<Restaurant>();
  readonly date = input.required<string>();
  readonly reservations = input.required<Reservation[]>();
  readonly now = input.required<string>();

  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');

  private readonly length = computed(
    () => this.restaurant().closesMin - this.restaurant().opensMin,
  );
  protected readonly hours = computed(() => this.length() / 60);
  protected readonly ticks = computed(() => {
    const now = this.nowMinutes();
    return Array.from({ length: Math.ceil(this.hours()) }, (_, i) => {
      const minutes = this.restaurant().opensMin + i * 60;
      return {
        label: formatClock(minutes),
        left: this.percent(minutes),
        hidden: now !== null && minutes > now - HIDE_BEFORE_NOW && minutes < now + HIDE_AFTER_NOW,
      };
    });
  });

  protected readonly areas = computed(() => {
    const { areas, tables } = this.restaurant();
    const active = this.reservations().filter(holdsTable);
    return areas.map((area) => ({
      ...area,
      tables: tables
        .filter((t) => t.areaId === area.id)
        .map((t) => ({
          ...t,
          blocks: active.filter((r) => r.tableId === t.id).map((r) => this.toBlock(r)),
        })),
    }));
  });

  protected readonly load = computed(() => {
    const { opensMin, closesMin, tables } = this.restaurant();
    const seats = tables.reduce((sum, t) => sum + t.seats, 0);
    return guestsOverTime(this.reservations(), this.date(), opensMin, closesMin, LOAD_STEP).map(
      (point) => ({
        ...point,
        time: formatClock(point.minutes),
        isNow: this.isWithin(this.nowMinutes(), point.minutes, point.minutes + LOAD_STEP),
        // Capped so the number stays readable on the darkest cell.
        tint: Math.round(Math.min(1, point.guests / seats) * 60),
      }),
    );
  });

  /** The current time as minutes into this day, or null when the restaurant is closed then. */
  private readonly nowMinutes = computed(() => {
    const minutes = minutesInto(this.date(), this.now());
    const { opensMin, closesMin } = this.restaurant();
    return minutes >= opensMin && minutes <= closesMin ? minutes : null;
  });
  protected readonly nowPosition = computed(() => {
    const minutes = this.nowMinutes();
    return minutes === null ? null : { left: this.percent(minutes), label: timeOf(this.now()) };
  });

  protected readonly hover = signal<{ tableId: number; left: number; label: string } | null>(null);

  constructor() {
    // On a narrow screen, start at the current time instead of at opening time.
    let scrolledFor = '';
    afterRenderEffect(() => {
      const key = `${this.restaurant().id}/${this.date()}`;
      const now = this.nowPosition();
      if (key === scrolledFor) return;
      scrolledFor = key;
      const element = this.scroller().nativeElement;
      element.scrollLeft = now
        ? (now.left / 100) * element.scrollWidth - element.clientWidth / 2
        : 0;
    });
  }

  protected onHover(event: PointerEvent, table: DiningTable): void {
    const slot = event.pointerType === 'mouse' ? this.freeSlotAt(event, table) : null;
    this.hover.set(
      slot && {
        tableId: table.id,
        left: this.percent(slot.startMin),
        label: formatClock(slot.startMin),
      },
    );
  }

  protected book(event: MouseEvent, table: DiningTable): void {
    const slot = this.freeSlotAt(event, table);
    if (!slot) return;
    this.hover.set(null);
    this.drawer.create({
      restaurantId: this.restaurant().id,
      date: this.date(),
      tableId: table.id,
      partySize: Math.min(2, table.seats),
      ...slot,
    });
  }

  /** The bookable slot under the pointer, with a duration that fits before the next party. */
  private freeSlotAt(event: MouseEvent, table: DiningTable) {
    if (event.target !== event.currentTarget) return null;
    const track = event.currentTarget as HTMLElement;
    const { opensMin, closesMin } = this.restaurant();
    const minutes =
      opensMin + (event.offsetX / track.getBoundingClientRect().width) * this.length();
    const startMin = Math.floor(minutes / SLOT) * SLOT;
    const startsAt = atMinutes(this.date(), startMin);
    const nextStart = this.reservations()
      .filter((r) => holdsTable(r) && r.tableId === table.id && r.startsAt >= startsAt)
      .map((r) => minutesInto(this.date(), r.startsAt));
    const available = Math.min(closesMin, ...nextStart) - startMin;
    const isOver = atMinutes(this.date(), startMin + MIN_DURATION) <= this.now();
    if (available < MIN_DURATION || isOver) return null;
    return { startMin, duration: Math.min(DEFAULT_DURATION, available) };
  }

  private toBlock(r: Reservation) {
    const from = minutesInto(this.date(), r.startsAt);
    const to = minutesInto(this.date(), r.endsAt);
    const now = this.nowMinutes();
    const isNow = now !== null && isCurrent(r, this.now());
    const moment = this.describeMoment(r, from, to);
    return {
      reservation: r,
      state: attention(r, this.now()) ?? r.status,
      isNow,
      /** The part of the slot that has passed, from 0 to 1, for parties at the table. */
      elapsed:
        isNow && r.status === 'seated'
          ? Math.min(1, Math.max(0, (now - from) / (to - from)))
          : null,
      left: this.percent(from),
      // The 2px keep back-to-back parties apart.
      width: `calc(${((to - from) / this.length()) * 100}% - 2px)`,
      caption: [moment || timeOf(r.startsAt), guests(r.partySize)].join(' · '),
      description: [
        `${r.guestName}, ${guests(r.partySize)}`,
        `${timeOf(r.startsAt)}–${timeOf(r.endsAt)}, table ${r.tableName}`,
        [statusLabels[r.status], moment].filter(Boolean).join(', '),
        r.services.map((s) => s.name).join(', '),
        r.notes,
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }

  /** What matters about a party right now: how long it stays, or how late it is. */
  private describeMoment(r: Reservation, from: number, to: number): string {
    const now = this.nowMinutes();
    const flag = attention(r, this.now());
    if (now === null) return flag === 'late' ? 'Late' : flag === 'overtime' ? 'Over time' : '';
    if (flag === 'late') return `${formatDuration(now - from)} late`;
    if (flag === 'overtime') return now > to ? `${formatDuration(now - to)} over` : 'Time is up';
    if (!isCurrent(r, this.now())) return '';
    return r.status === 'seated' ? `${formatDuration(to - now)} left` : 'Due now';
  }

  private isWithin(value: number | null, from: number, to: number): boolean {
    return value !== null && value >= from && value < to;
  }

  private percent(minutes: number): number {
    return ((minutes - this.restaurant().opensMin) / this.length()) * 100;
  }
}
