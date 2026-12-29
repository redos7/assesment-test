import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Restaurants } from '../core/restaurants';

/** Switches the restaurant for the day and table views. */
@Component({
  selector: 'app-restaurant-select',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <select aria-label="Restaurant" #select (change)="restaurants.select(+select.value)">
      @for (r of restaurants.all(); track r.id) {
        <option [value]="r.id" [selected]="r.id === restaurants.selected()?.id">
          {{ r.name }}
        </option>
      }
    </select>
  `,
})
export class RestaurantSelect {
  protected readonly restaurants = inject(Restaurants);
}
