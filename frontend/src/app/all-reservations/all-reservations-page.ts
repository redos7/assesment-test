import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';
import { keepLatest } from '../core/api';
import { LiveUpdates } from '../core/live-updates';
import { ReservationPage, Status } from '../core/models';
import { statusLabels } from '../core/reservations';
import { Restaurants } from '../core/restaurants';
import { LoadError } from '../shared/load-error';
import { ReservationList } from '../shared/reservation-list';

const PAGE_SIZE = 25;

type Period = 'past' | 'upcoming' | 'all';

/** Finds any reservation: what happened before, or the booking a guest is calling about. */
@Component({
  selector: 'app-all-reservations-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadError, ReservationList],
  templateUrl: './all-reservations-page.html',
  styleUrl: './all-reservations-page.scss',
})
export class AllReservationsPage {
  protected readonly restaurants = inject(Restaurants);
  protected readonly statuses = Object.entries(statusLabels) as [Status, string][];

  protected readonly search = signal('');
  private readonly settledSearch = toSignal(toObservable(this.search).pipe(debounceTime(250)), {
    initialValue: '',
  });
  protected readonly restaurantId = signal('');
  protected readonly status = signal('');

  protected readonly periods: { value: Period; label: string }[] = [
    { value: 'past', label: 'Past' },
    { value: 'upcoming', label: 'Upcoming' },
    { value: 'all', label: 'All' },
  ];
  protected readonly period = signal<Period>('past');
  protected readonly from = signal('');
  protected readonly to = signal('');

  private readonly filter = computed(() => ({
    ...(this.settledSearch().trim() && { q: this.settledSearch().trim() }),
    ...(this.restaurantId() && { restaurantId: this.restaurantId() }),
    ...(this.status() && { status: this.status() }),
    ...(this.from() && { from: this.from() }),
    ...(this.to() && { to: this.to() }),
    ...(this.period() !== 'all' && { period: this.period() }),
    // What happens next comes first; everything else is newest first.
    order: this.period() === 'upcoming' ? 'asc' : 'desc',
  }));
  /** Any other filter starts again at the first page. */
  protected readonly page = linkedSignal({ source: this.filter, computation: () => 1 });

  protected readonly resource = httpResource<ReservationPage>(() => ({
    url: '/api/reservations',
    params: { ...this.filter(), page: this.page(), pageSize: PAGE_SIZE },
  }));
  protected readonly result = keepLatest(this.resource);
  protected readonly isStale = computed(() => this.resource.status() === 'loading');

  protected readonly position = computed(() => {
    const result = this.result();
    if (!result?.total) return 'No reservations';
    const first = (result.page - 1) * result.pageSize + 1;
    const last = first + result.items.length - 1;
    return `${first.toLocaleString('en')}–${last.toLocaleString('en')} of ${result.total.toLocaleString('en')}`;
  });
  protected readonly hasNext = computed(() => {
    const result = this.result();
    return !!result && result.page * result.pageSize < result.total;
  });
  protected readonly isFiltered = computed(
    () => !!(this.search() || this.restaurantId() || this.status() || this.from() || this.to()),
  );

  constructor() {
    inject(LiveUpdates).onChange(() => this.resource.reload());
  }

  protected clear(): void {
    for (const filter of [this.search, this.restaurantId, this.status, this.from, this.to]) {
      filter.set('');
    }
  }
}
