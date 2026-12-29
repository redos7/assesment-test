import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { Clock } from '../core/clock';
import { LiveUpdates } from '../core/live-updates';
import { Reservation, ReservationPage, Restaurant } from '../core/models';
import { summarizeDay } from '../core/reservations';
import { Restaurants } from '../core/restaurants';
import { addDays, formatDate } from '../core/time';
import { Drawer } from '../reservation/drawer';
import { Icon } from '../shared/icon';
import { LoadError } from '../shared/load-error';
import { ReservationList } from '../shared/reservation-list';
import { RestaurantSelect } from '../shared/restaurant-select';
import { Timeline } from './timeline';

interface DayView {
  restaurant: Restaurant;
  date: string;
  reservations: Reservation[];
}

@Component({
  selector: 'app-day-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, LoadError, ReservationList, RestaurantSelect, Timeline],
  templateUrl: './day-page.html',
  styleUrl: './day-page.scss',
})
export class DayPage {
  private readonly router = inject(Router);
  private readonly clock = inject(Clock);
  private readonly restaurants = inject(Restaurants);
  /** The app shell only shows pages once the restaurants are loaded. */
  private readonly restaurant = computed(() => this.restaurants.selected()!);

  /** From the URL, so a day can be bookmarked and the back button works. */
  readonly date = input<string>();

  protected readonly today = computed(() => this.clock.today(this.restaurant()));
  protected readonly day = computed(() => {
    const date = this.date();
    return date && !Number.isNaN(Date.parse(`${date}T00:00Z`)) ? date : this.today();
  });

  protected readonly resource = httpResource<ReservationPage>(() => ({
    url: '/api/reservations',
    params: { restaurantId: this.restaurant().id, date: this.day(), pageSize: 500 },
  }));

  /** The last complete day stays on screen, dimmed, until the next one has loaded. */
  protected readonly view = linkedSignal<DayView | undefined, DayView | undefined>({
    source: () =>
      this.resource.hasValue()
        ? {
            restaurant: this.restaurant(),
            date: this.day(),
            reservations: this.resource.value().items,
          }
        : undefined,
    computation: (current, previous) => current ?? previous?.value,
  });
  protected readonly isStale = computed(
    () => this.view()?.date !== this.day() || this.view()?.restaurant.id !== this.restaurant().id,
  );
  protected readonly now = computed(() => this.clock.now(this.restaurant()));
  protected readonly summary = computed(() => summarizeDay(this.view()?.reservations ?? []));
  protected readonly heading = computed(() => formatDate(this.day(), 'long'));
  protected readonly layout = signal<'timeline' | 'list'>(
    matchMedia('(max-width: 640px)').matches ? 'list' : 'timeline',
  );

  constructor() {
    const drawer = inject(Drawer);
    effect(() => drawer.suggestedDate.set(this.day() > this.today() ? this.day() : undefined));
    inject(DestroyRef).onDestroy(() => drawer.suggestedDate.set(undefined));

    inject(LiveUpdates).onChange(
      () => this.resource.reload(),
      (change) =>
        change.restaurantId === this.restaurant().id && !!change.serviceDates?.includes(this.day()),
    );
  }

  protected step(days: number): void {
    this.goTo(addDays(this.day(), days));
  }

  protected goTo(date: string): void {
    if (!date) return;
    void this.router.navigate([], {
      queryParams: { date: date === this.today() ? null : date },
      queryParamsHandling: 'merge',
    });
  }
}
