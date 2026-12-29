import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, auditTime, filter } from 'rxjs';

export interface ReservationChange {
  type: 'created' | 'updated' | 'deleted' | 'resync';
  reservationId?: number;
  restaurantId?: number;
  serviceDates?: string[];
}

/** Receives reservation changes made by anyone, on any device, through Server-Sent Events. */
@Injectable({ providedIn: 'root' })
export class LiveUpdates {
  private readonly changes = new Subject<ReservationChange>();
  readonly connected = signal(true);

  constructor() {
    const source = new EventSource('/api/events');
    let wasDisconnected = false;
    source.onopen = () => {
      this.connected.set(true);
      // Changes made while offline were missed, so everything on screen has to be fetched again.
      if (wasDisconnected) this.changes.next({ type: 'resync' });
      wasDisconnected = false;
    };
    source.onerror = () => {
      wasDisconnected = true;
      this.connected.set(false);
    };
    source.onmessage = (message) => this.changes.next(JSON.parse(message.data));
  }

  /** Lets the screen that made a change refresh even while the live connection is down. */
  announce(change: ReservationChange): void {
    if (!this.connected()) this.changes.next(change);
  }

  /** Runs `reload` when a relevant change arrives, for as long as the calling component lives. */
  onChange(reload: () => void, isRelevant: (change: ReservationChange) => boolean = () => true) {
    this.changes
      .pipe(
        filter((change) => change.type === 'resync' || isRelevant(change)),
        auditTime(80),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe(reload);
  }
}
