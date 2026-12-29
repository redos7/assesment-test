import { httpResource } from '@angular/common/http';
import { Injectable, computed, signal } from '@angular/core';
import { Restaurant } from './models';

const STORAGE_KEY = 'covers.restaurant';

/** The restaurants with their tables and services, and the one this workstation is looking at. */
@Injectable({ providedIn: 'root' })
export class Restaurants {
  readonly resource = httpResource<Restaurant[]>(() => '/api/restaurants');
  readonly all = computed(() => (this.resource.hasValue() ? this.resource.value() : []));

  private readonly selectedId = signal(Number(localStorage.getItem(STORAGE_KEY)));
  readonly selected = computed(
    () => this.all().find((r) => r.id === this.selectedId()) ?? this.all()[0],
  );

  select(id: number): void {
    this.selectedId.set(id);
    localStorage.setItem(STORAGE_KEY, String(id));
  }
}
