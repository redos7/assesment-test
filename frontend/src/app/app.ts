import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { LiveUpdates } from './core/live-updates';
import { Restaurants } from './core/restaurants';
import { ReservationDrawer } from './reservation/reservation-drawer';
import { Drawer } from './reservation/drawer';
import { Icon } from './shared/icon';
import { LoadError } from './shared/load-error';
import { ToastOutlet } from './shared/toast';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Icon,
    LoadError,
    ReservationDrawer,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    ToastOutlet,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly restaurants = inject(Restaurants);
  protected readonly live = inject(LiveUpdates);
  protected readonly drawer = inject(Drawer);
}
