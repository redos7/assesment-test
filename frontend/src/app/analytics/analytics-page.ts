import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { keepLatest } from '../core/api';
import { Clock } from '../core/clock';
import { LiveUpdates } from '../core/live-updates';
import { Analytics, Totals } from '../core/models';
import { MoneyPipe, formatMoneyRounded } from '../core/money';
import { Restaurants } from '../core/restaurants';
import { daysBetween } from '../core/time';
import { LoadError } from '../shared/load-error';
import { Bar, BarList } from './bar-list';
import { lastDays, percentChange, toColumns } from './chart-math';
import { ColumnChart } from './column-chart';

const count = (value: number) => value.toLocaleString('en');
const TABLES_SHOWN = 10;

interface Kpi {
  label: string;
  value: string;
  /** Change against the previous period, with its meaning for the business. */
  delta: { text: string; trend: 'good' | 'bad' | 'flat' } | null;
}

@Component({
  selector: 'app-analytics-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BarList, ColumnChart, LoadError, MoneyPipe],
  templateUrl: './analytics-page.html',
  styleUrl: './analytics-page.scss',
})
export class AnalyticsPage {
  private readonly clock = inject(Clock);
  protected readonly restaurants = inject(Restaurants);

  protected readonly presets = [7, 30, 90];
  /** A number of days up to today, or fixed dates. */
  protected readonly period = signal<number | { from: string; to: string }>(30);
  private readonly range = computed(() => {
    const period = this.period();
    return typeof period === 'number' ? lastDays(this.clock.browserToday(), period) : period;
  });
  protected readonly from = computed(() => this.range().from);
  protected readonly to = computed(() => this.range().to);
  protected readonly restaurantId = signal<number | null>(null);

  protected readonly rangeError = computed(() => {
    const days = daysBetween(this.from(), this.to()) + 1;
    if (days < 1) return 'The end date is before the start date.';
    if (days > 366) return 'Choose a period of up to one year.';
    return '';
  });

  protected readonly resource = httpResource<Analytics>(() => {
    if (this.rangeError()) return undefined;
    const restaurantId = this.restaurantId();
    return {
      url: '/api/analytics',
      params: { from: this.from(), to: this.to(), ...(restaurantId && { restaurantId }) },
    };
  });
  protected readonly data = keepLatest(this.resource);
  protected readonly isStale = computed(
    () => !!this.rangeError() || this.resource.status() === 'loading',
  );

  protected readonly kpis = computed<Kpi[]>(() => {
    const data = this.data();
    if (!data) return [];
    const { totals, previous } = data;
    const delta = (of: (t: Totals) => number, higherIsBetter = true): Kpi['delta'] => {
      const change = percentChange(of(totals), of(previous));
      if (change === null) return null;
      if (change === 0) return { text: 'No change', trend: 'flat' };
      return {
        text: `${change > 0 ? '+' : '−'}${Math.abs(change)}%`,
        trend: change > 0 === higherIsBetter ? 'good' : 'bad',
      };
    };
    const perParty = (t: Totals) => (t.completed ? t.revenueCents / t.completed : 0);
    const lost = (t: Totals) => t.cancelled + t.noShows;
    const lostShare = totals.reservations
      ? Math.round((lost(totals) / totals.reservations) * 100)
      : 0;
    return [
      {
        label: 'Reservations',
        value: count(totals.reservations),
        delta: delta((t) => t.reservations),
      },
      {
        label: 'Revenue',
        value: formatMoneyRounded(totals.revenueCents),
        delta: delta((t) => t.revenueCents),
      },
      {
        label: 'Guests served',
        value: count(totals.guestsServed),
        delta: delta((t) => t.guestsServed),
      },
      {
        label: 'Average per party',
        value: formatMoneyRounded(perParty(totals)),
        delta: delta(perParty),
      },
      {
        label: 'Cancelled or no-show',
        value: `${count(lost(totals))} (${lostShare}%)`,
        delta: delta(lost, false),
      },
    ];
  });
  protected readonly comparison = computed(() => {
    const data = this.data();
    if (!data) return '';
    const days = daysBetween(data.from, data.to) + 1;
    return days === 1 ? 'vs the day before' : `vs the ${days} days before`;
  });

  protected readonly reservationBars = computed(() =>
    this.restaurantBars((t) => t.reservations, count),
  );
  protected readonly revenueBars = computed(() =>
    this.restaurantBars((t) => t.revenueCents, formatMoneyRounded),
  );

  protected readonly metric = signal<'revenue' | 'reservations'>('revenue');
  protected readonly trend = computed(() => {
    const isRevenue = this.metric() === 'revenue';
    const days = this.data()?.byDay ?? [];
    return {
      points: toColumns(days, (t) => (isRevenue ? t.revenueCents / 100 : t.reservations)),
      measure: isRevenue ? 'Revenue' : 'Reservations',
      format: isRevenue ? (value: number) => formatMoneyRounded(value * 100) : count,
    };
  });

  protected readonly showAllTables = signal(false);
  protected readonly tables = computed(() => {
    const all = this.data()?.byTable ?? [];
    const top = Math.max(1, ...all.map((t) => t.revenueCents));
    const shown = this.showAllTables() ? all : all.slice(0, TABLES_SHOWN);
    return shown.map((t) => ({
      ...t,
      share: (t.revenueCents / top) * 100,
      average: t.completed ? t.revenueCents / t.completed : 0,
    }));
  });
  protected readonly hiddenTables = computed(
    () => (this.data()?.byTable.length ?? 0) - TABLES_SHOWN,
  );

  protected readonly extraBars = computed<Bar[]>(() =>
    (this.data()?.byExtra ?? []).map((extra) => ({
      label: extra.name,
      detail: `${count(extra.bookings)} booked`,
      value: extra.revenueCents,
      text: formatMoneyRounded(extra.revenueCents),
    })),
  );

  protected readonly count = count;

  constructor() {
    inject(LiveUpdates).onChange(() => this.resource.reload());
  }

  protected setRange(from: string, to: string): void {
    if (from && to) this.period.set({ from, to });
  }

  /** All restaurants stay visible; a selected one is highlighted against the others. */
  private restaurantBars(valueOf: (t: Totals) => number, format: (value: number) => string): Bar[] {
    const selected = this.restaurantId();
    return (this.data()?.byRestaurant ?? [])
      .map((r) => ({
        label: r.name,
        value: valueOf(r),
        text: format(valueOf(r)),
        muted: selected !== null && selected !== r.id,
      }))
      .sort((a, b) => b.value - a.value);
  }
}
