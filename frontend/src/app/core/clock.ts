import { Injectable, computed, signal } from '@angular/core';
import { Restaurant } from './models';
import { currentServiceDate, localNow } from './time';

const TICK_MS = 20_000;

/** A ticking clock, so "now" lines, late parties and over-time tables update by themselves. */
@Injectable({ providedIn: 'root' })
export class Clock {
  private readonly instant = signal(new Date());

  constructor() {
    setInterval(() => this.instant.set(new Date()), TICK_MS);
  }

  now(restaurant: Restaurant): string {
    return localNow(restaurant.timezone, this.instant());
  }

  today(restaurant: Restaurant): string {
    return currentServiceDate(this.now(restaurant), restaurant);
  }

  /** The browser's own date, for views that span restaurants. */
  readonly browserToday = computed(() =>
    localNow(Intl.DateTimeFormat().resolvedOptions().timeZone, this.instant()).slice(0, 10),
  );
}
