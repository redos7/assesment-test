import { ChangeDetectionStrategy, Component, Injectable, inject, signal } from '@angular/core';

const VISIBLE_MS = 4_000;

@Injectable({ providedIn: 'root' })
export class Toast {
  readonly message = signal('');
  private timer?: ReturnType<typeof setTimeout>;

  show(message: string): void {
    this.message.set(message);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.message.set(''), VISIBLE_MS);
  }
}

@Component({
  selector: 'app-toast',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div role="status" [class.visible]="toast.message()">{{ toast.message() }}</div>`,
  styles: `
    div {
      position: fixed;
      left: 50%;
      bottom: 24px;
      z-index: 20;
      max-width: calc(100vw - 32px);
      padding: 10px 16px;
      border-radius: 8px;
      background: var(--ink);
      color: #fff;
      font-weight: 500;
      transform: translateX(-50%);
      visibility: hidden;
    }
    .visible {
      visibility: visible;
    }
  `,
})
export class ToastOutlet {
  protected readonly toast = inject(Toast);
}
