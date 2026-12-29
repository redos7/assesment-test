import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { toFailure } from '../core/api';

@Component({
  selector: 'app-load-error',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="notice error" role="alert">
      <p>{{ message() }}</p>
      <button type="button" class="button" (click)="retry.emit()">Try again</button>
    </div>
  `,
})
export class LoadError {
  readonly error = input.required<unknown>();
  readonly retry = output();
  protected readonly message = computed(() => toFailure(this.error()).message);
}
