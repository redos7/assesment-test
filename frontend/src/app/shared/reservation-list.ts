import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Reservation } from '../core/models';
import { MoneyPipe } from '../core/money';
import { formatDate, timeOf } from '../core/time';
import { Drawer } from '../reservation/drawer';
import { StatusBadge } from './status-badge';

/** Reservations as rows. The projected content is shown when there are none. */
@Component({
  selector: 'app-reservation-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MoneyPipe, StatusBadge],
  template: `
    @if (reservations().length) {
      <div class="panel table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              @if (acrossDays()) {
                <th scope="col">Date</th>
              }
              <th scope="col">Time</th>
              <th scope="col">Guest</th>
              <th scope="col" class="num">Party</th>
              <th scope="col">Table</th>
              <th scope="col">Status</th>
              <th scope="col">Extras and notes</th>
              <th scope="col" class="num">Revenue</th>
            </tr>
          </thead>
          <tbody>
            @for (r of reservations(); track r.id) {
              <tr (click)="drawer.open(r)">
                @if (acrossDays()) {
                  <td class="nowrap">{{ date(r) }}</td>
                }
                <td class="nowrap time">{{ time(r) }}</td>
                <td class="guest">
                  <button type="button" class="link">{{ r.guestName }}</button>
                  @if (r.guestPhone) {
                    <span class="muted">{{ r.guestPhone }}</span>
                  }
                </td>
                <td class="num">{{ r.partySize }}</td>
                <td>
                  <span class="nowrap">{{ r.tableName }}, {{ r.areaName }}</span>
                  @if (acrossDays()) {
                    <span class="muted nowrap">{{ r.restaurantName }}</span>
                  }
                </td>
                <td><app-status-badge [reservation]="r" [now]="now()" /></td>
                <td class="extras">
                  {{ extras(r) }}
                  @if (r.notes) {
                    <span class="muted">{{ r.notes }}</span>
                  }
                </td>
                <td class="num">
                  {{ r.status === 'completed' ? (r.revenueCents | money) : '' }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <div class="notice">
        <p><ng-content /></p>
      </div>
    }
  `,
  styles: `
    tbody tr {
      cursor: pointer;
    }
    tbody tr:hover {
      background: var(--bg);
    }
    td > .muted {
      display: block;
      font-size: 0.8125rem;
    }
    .nowrap {
      white-space: nowrap;
    }
    .time {
      font-variant-numeric: tabular-nums;
    }
    .guest {
      min-width: 140px;
      overflow-wrap: anywhere;
    }
    .extras {
      min-width: 160px;
      max-width: 320px;
      overflow-wrap: anywhere;
    }
  `,
})
export class ReservationList {
  protected readonly drawer = inject(Drawer);

  readonly reservations = input.required<Reservation[]>();
  /** Adds the date and restaurant columns. */
  readonly acrossDays = input(false);
  readonly now = input<string>();

  protected date = (r: Reservation) => formatDate(r.serviceDate, 'medium');
  protected time = (r: Reservation) => `${timeOf(r.startsAt)}–${timeOf(r.endsAt)}`;
  protected extras = (r: Reservation) => r.services.map((s) => s.name).join(', ');
}
