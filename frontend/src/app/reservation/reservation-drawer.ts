import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { ApiFailure, ReservationsApi, toFailure } from '../core/api';
import { Clock } from '../core/clock';
import { Reservation, Status } from '../core/models';
import { MoneyPipe, currencySymbol } from '../core/money';
import { guests } from '../core/reservations';
import { Restaurants } from '../core/restaurants';
import { formatDate, timeOf } from '../core/time';
import { Icon } from '../shared/icon';
import { StatusBadge } from '../shared/status-badge';
import { Toast } from '../shared/toast';
import { Drawer } from './drawer';
import { ReservationForm } from './reservation-form';

@Component({
  selector: 'app-reservation-drawer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, MoneyPipe, ReservationForm, StatusBadge],
  templateUrl: './reservation-drawer.html',
  styleUrl: './reservation-drawer.scss',
})
export class ReservationDrawer {
  private readonly api = inject(ReservationsApi);
  private readonly clock = inject(Clock);
  private readonly restaurants = inject(Restaurants);
  private readonly toast = inject(Toast);
  protected readonly drawer = inject(Drawer);

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly form = viewChild(ReservationForm);

  protected readonly prefill = computed(() => {
    const state = this.drawer.state();
    return state?.mode === 'create' ? state.prefill : undefined;
  });
  protected readonly reservation = computed(() => {
    const state = this.drawer.state();
    return state?.mode === 'edit' ? state.reservation : undefined;
  });
  protected readonly editable = computed(() => {
    const status = this.reservation()?.status;
    return status === 'booked' || status === 'seated';
  });
  protected readonly dirty = computed(() => this.form()?.dirty() ?? false);

  private readonly restaurant = computed(() =>
    this.restaurants.all().find((r) => r.id === this.reservation()?.restaurantId),
  );
  protected readonly now = computed(() => {
    const restaurant = this.restaurant();
    return restaurant && this.clock.now(restaurant);
  });
  /** Guests of a future day cannot arrive or fail to show up yet. */
  protected readonly isDue = computed(() => {
    const restaurant = this.restaurant();
    const reservation = this.reservation();
    return !!restaurant && !!reservation && reservation.serviceDate <= this.clock.today(restaurant);
  });

  // Everything below resets whenever another reservation is opened.
  protected readonly step = linkedSignal<unknown, 'main' | 'complete' | 'delete'>({
    source: this.drawer.state,
    computation: () => 'main',
  });
  protected readonly failure = linkedSignal<unknown, ApiFailure | null>({
    source: this.drawer.state,
    computation: () => null,
  });
  protected readonly bill = linkedSignal<unknown, string>({
    source: this.drawer.state,
    computation: () => '',
  });
  protected readonly billCents = computed(() => {
    const text = this.bill().trim();
    return /^\d{1,6}([.,]\d{1,2})?$/.test(text)
      ? Math.round(Number(text.replace(',', '.')) * 100)
      : null;
  });
  protected readonly busy = signal(false);
  protected readonly currencySymbol = currencySymbol;

  constructor() {
    effect(() => {
      const dialog = this.dialog().nativeElement;
      const shouldBeOpen = this.drawer.state() !== null;
      if (shouldBeOpen && !dialog.open) dialog.showModal();
      if (!shouldBeOpen && dialog.open) dialog.close();
    });
  }

  protected describe(r: Reservation): string {
    const day = formatDate(r.serviceDate, 'long');
    return `${day}, ${timeOf(r.startsAt)}–${timeOf(r.endsAt)}`;
  }

  protected place(r: Reservation): string {
    return `Table ${r.tableName}, ${r.areaName}, ${r.restaurantName}`;
  }

  protected readonly guests = guests;

  protected requestClose(event?: Event): void {
    event?.preventDefault();
    if (this.dirty() && !confirm('Close without saving your changes?')) return;
    this.drawer.close();
  }

  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.requestClose();
  }

  protected onSaved(reservation: Reservation): void {
    this.finish(
      this.reservation()
        ? `Saved ${reservation.guestName}’s reservation`
        : `Booked table ${reservation.tableName} for ${reservation.guestName}, ${timeOf(reservation.startsAt)}`,
    );
  }

  protected setStatus(status: Status, done: string): Promise<void> {
    const reservation = this.reservation()!;
    return this.run(async () => {
      await this.api.setStatus(
        reservation,
        status,
        status === 'completed' ? this.billCents()! : undefined,
      );
      this.finish(`${reservation.guestName}: ${done}`);
    });
  }

  protected complete(event: Event): void {
    event.preventDefault();
    if (this.billCents() !== null) void this.setStatus('completed', 'completed');
  }

  protected remove(): Promise<void> {
    const reservation = this.reservation()!;
    return this.run(async () => {
      await this.api.delete(reservation);
      this.finish(`Deleted ${reservation.guestName}’s reservation`);
    });
  }

  protected loadLatest(): Promise<void> {
    const { id } = this.reservation()!;
    return this.run(async () => this.drawer.open(await this.api.get(id)));
  }

  private finish(message: string): void {
    this.drawer.close();
    this.toast.show(message);
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.failure.set(null);
    try {
      await action();
    } catch (error) {
      this.failure.set(toFailure(error));
    } finally {
      this.busy.set(false);
    }
  }
}
