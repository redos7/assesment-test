import { Injectable, inject, signal } from '@angular/core';
import { Reservation } from '../core/models';
import { Restaurants } from '../core/restaurants';

/** What is already known when a booking starts from a free slot or a table card. */
export interface Prefill {
  restaurantId: number;
  date?: string;
  startMin?: number;
  duration?: number;
  tableId?: number;
  partySize?: number;
}

export type DrawerState =
  { mode: 'create'; prefill: Prefill } | { mode: 'edit'; reservation: Reservation };

/** Opens the reservation panel from anywhere in the app. */
@Injectable({ providedIn: 'root' })
export class Drawer {
  private readonly restaurants = inject(Restaurants);
  readonly state = signal<DrawerState | null>(null);
  /** The day on screen, so a new reservation starts there; undefined means today. */
  readonly suggestedDate = signal<string | undefined>(undefined);

  create(prefill: Partial<Prefill> = {}): void {
    const restaurantId = this.restaurants.selected()?.id;
    if (!restaurantId) return;
    this.state.set({
      mode: 'create',
      prefill: { restaurantId, date: this.suggestedDate(), ...prefill },
    });
  }

  open(reservation: Reservation): void {
    this.state.set({ mode: 'edit', reservation });
  }

  close(): void {
    this.state.set(null);
  }
}
