import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { ColumnPoint, niceTicks } from './chart-math';

const MAX_AXIS_LABELS = 8;

/** One series over time. Every value is reachable by hover, arrow keys and the table below. */
@Component({
  selector: 'app-column-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="plot">
      <div class="axis" aria-hidden="true">
        @for (tick of ticks(); track tick) {
          <span [style.bottom.%]="(tick / top()) * 100">{{ format()(tick) }}</span>
        }
      </div>
      <div
        class="columns"
        tabindex="0"
        role="img"
        [attr.aria-label]="description()"
        (pointermove)="onPointer($event)"
        (pointerleave)="active.set(null)"
        (blur)="active.set(null)"
        (keydown)="onKey($event)"
      >
        @for (tick of ticks(); track tick) {
          <i class="grid" [style.bottom.%]="(tick / top()) * 100"></i>
        }
        @for (point of points(); track $index) {
          <div class="slot" [class.active]="$index === active()">
            <div class="column" [style.height.%]="(point.value / top()) * 100"></div>
          </div>
        }
        @if (tooltip(); as tip) {
          <div class="tooltip" [class.flip]="tip.left > 50" [style.left.%]="tip.left">
            <strong>{{ format()(tip.point.value) }}</strong>
            {{ tip.point.title }}
          </div>
        }
      </div>
      <div class="labels" aria-hidden="true">
        @for (label of axisLabels(); track label.left) {
          <span [style.left.%]="label.left">{{ label.text }}</span>
        }
      </div>
    </div>
    <p class="visually-hidden" aria-live="polite">
      @if (tooltip(); as tip) {
        {{ tip.point.title }}: {{ format()(tip.point.value) }}
      }
    </p>
    <details>
      <summary>Show as table</summary>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col" class="num">{{ measure() }}</th>
            </tr>
          </thead>
          <tbody>
            @for (point of points(); track $index) {
              <tr>
                <td>{{ point.title }}</td>
                <td class="num">{{ format()(point.value) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </details>
  `,
  styleUrl: './column-chart.scss',
})
export class ColumnChart {
  readonly points = input.required<ColumnPoint[]>();
  /** What the columns measure, for the table heading and assistive technology. */
  readonly measure = input.required<string>();
  readonly format = input.required<(value: number) => string>();

  protected readonly ticks = computed(() =>
    niceTicks(Math.max(0, ...this.points().map((p) => p.value))),
  );
  protected readonly top = computed(() => this.ticks().at(-1)!);
  protected readonly active = linkedSignal<ColumnPoint[], number | null>({
    source: this.points,
    // A live refresh of the same period keeps the tooltip open.
    computation: (points, previous) =>
      previous?.source.length === points.length ? previous.value : null,
  });

  protected readonly tooltip = computed(() => {
    const index = this.active();
    const point = index === null ? undefined : this.points()[index];
    return point && { point, left: this.center(index!) };
  });
  protected readonly axisLabels = computed(() => {
    const points = this.points();
    const every = Math.ceil(points.length / MAX_AXIS_LABELS);
    return points
      .map((p, i) => ({ text: p.label, left: this.center(i) }))
      .filter((_, i) => i % every === 0);
  });
  protected readonly description = computed(() => {
    const points = this.points();
    if (!points.length) return this.measure();
    const peak = points.reduce((best, p) => (p.value > best.value ? p : best));
    return `${this.measure()} from ${points[0].title} to ${points.at(-1)!.title}. Highest: ${this.format()(peak.value)}, ${peak.title}. Use the arrow keys to read each value.`;
  });

  protected onPointer(event: PointerEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const count = this.points().length;
    const index = Math.floor(((event.clientX - box.left) / box.width) * count);
    this.active.set(Math.min(count - 1, Math.max(0, index)));
  }

  protected onKey(event: KeyboardEvent): void {
    const last = this.points().length - 1;
    const current = this.active();
    const next = {
      ArrowRight: current === null ? 0 : Math.min(last, current + 1),
      ArrowLeft: current === null ? last : Math.max(0, current - 1),
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    this.active.set(next);
  }

  private center(index: number): number {
    return ((index + 0.5) / this.points().length) * 100;
  }
}
