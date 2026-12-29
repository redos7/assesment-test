import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export interface Bar {
  label: string;
  detail?: string;
  value: number;
  /** The value as text, printed at the end of the bar. */
  text: string;
  /** Kept for comparison, but not what the reader selected. */
  muted?: boolean;
}

/** Horizontal bars with every value printed, so no tooltip or legend is needed. */
@Component({
  selector: 'app-bar-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul>
      @for (bar of bars(); track bar.label) {
        <li [class.muted-bar]="bar.muted">
          <span class="name">
            {{ bar.label }}
            @if (bar.detail) {
              <span class="muted">{{ bar.detail }}</span>
            }
          </span>
          <span class="track">
            <span class="bar" [style.width.%]="(bar.value / max()) * 100"></span>
            <span class="value">{{ bar.text }}</span>
          </span>
        </li>
      }
    </ul>
  `,
  styles: `
    ul {
      display: grid;
      gap: 12px;
    }
    li {
      display: grid;
      grid-template-columns: minmax(120px, 36%) minmax(0, 1fr);
      gap: 12px;
      align-items: center;
    }
    .name {
      line-height: 1.3;
    }
    .name .muted {
      display: block;
      font-size: 0.8125rem;
    }
    /* Leaves room for the value at the end of the longest bar. */
    .track {
      display: flex;
      align-items: center;
      gap: 8px;
      padding-right: 76px;
    }
    .bar {
      flex: none;
      min-width: 2px;
      height: 18px;
      border-radius: 0 4px 4px 0;
      background: var(--chart);
    }
    .value {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .muted-bar .bar {
      background: var(--line-strong);
    }
    .muted-bar .value,
    .muted-bar .name {
      color: var(--ink-2);
      font-weight: 400;
    }
  `,
})
export class BarList {
  readonly bars = input.required<Bar[]>();
  protected readonly max = computed(() => Math.max(1, ...this.bars().map((b) => b.value)));
}
