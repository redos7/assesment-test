import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Reservation } from '../core/models';
import { attention, statusLabels } from '../core/reservations';

@Component({
  selector: 'app-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="badge" [attr.data-state]="state()">{{ label() }}</span>`,
  styles: `
    .badge {
      display: inline-block;
      padding: 1px 8px;
      border: 1px solid transparent;
      border-radius: 6px;
      font-size: 0.8125rem;
      font-weight: 600;
      line-height: 1.375rem;
      white-space: nowrap;
    }
    [data-state='booked'] {
      background: var(--accent-tint);
      border-color: var(--accent-line);
      color: var(--accent-strong);
    }
    [data-state='seated'] {
      background: var(--accent);
      color: #fff;
    }
    [data-state='completed'] {
      background: var(--done);
      color: var(--ink-2);
    }
    [data-state='late'],
    [data-state='overtime'] {
      background: var(--warn-tint);
      border-color: var(--warn-line);
      color: var(--warn);
    }
    [data-state='cancelled'],
    [data-state='no_show'] {
      border-color: var(--line-strong);
      color: var(--ink-2);
    }
  `,
})
export class StatusBadge {
  readonly reservation = input.required<Pick<Reservation, 'status' | 'startsAt' | 'endsAt'>>();
  /** Pass the restaurant's current time to also flag late and over-time parties. */
  readonly now = input<string>();

  private readonly attention = computed(() => {
    const now = this.now();
    return now ? attention(this.reservation(), now) : null;
  });
  protected readonly state = computed(() => this.attention() ?? this.reservation().status);
  protected readonly label = computed(() => {
    const attention = this.attention();
    if (attention === 'late') return 'Late';
    if (attention === 'overtime') return 'Over time';
    return statusLabels[this.reservation().status];
  });
}
