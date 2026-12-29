import { Reservation, Restaurant } from './core/models';

/** Test fixtures: one restaurant that is open 12:00–23:00 and a party of two at 19:00. */
export const restaurant: Restaurant = {
  id: 1,
  name: 'Day Place',
  timezone: 'UTC',
  opensMin: 12 * 60,
  closesMin: 23 * 60,
  areas: [
    { id: 1, name: 'Main room', feeCents: 0 },
    { id: 2, name: 'Terrace', feeCents: 1500 },
  ],
  tables: [
    { id: 1, name: '1', seats: 2, areaId: 1 },
    { id: 2, name: '2', seats: 6, areaId: 2 },
  ],
  services: [
    { id: 1, name: 'Flowers', priceCents: 3000, maxConcurrent: null },
    { id: 2, name: 'Magician', priceCents: 15000, maxConcurrent: 1 },
  ],
};

export function reservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: 1,
    restaurantId: 1,
    restaurantName: 'Day Place',
    tableId: 1,
    tableName: '1',
    areaName: 'Main room',
    serviceDate: '2026-06-10',
    startsAt: '2026-06-10T19:00',
    endsAt: '2026-06-10T20:30',
    guestName: 'Maya Cohen',
    guestPhone: '',
    partySize: 2,
    notes: '',
    status: 'booked',
    services: [],
    areaFeeCents: 0,
    extrasCents: 0,
    billCents: null,
    revenueCents: 0,
    version: 1,
    ...overrides,
  };
}
