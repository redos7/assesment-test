export type Status = 'booked' | 'seated' | 'completed' | 'cancelled' | 'no_show';

export interface Area {
  id: number;
  name: string;
  feeCents: number;
}

export interface DiningTable {
  id: number;
  name: string;
  seats: number;
  areaId: number;
}

export interface Service {
  id: number;
  name: string;
  priceCents: number;
  maxConcurrent: number | null;
}

export interface Restaurant {
  id: number;
  name: string;
  timezone: string;
  opensMin: number;
  closesMin: number;
  areas: Area[];
  tables: DiningTable[];
  services: Service[];
}

export interface Reservation {
  id: number;
  restaurantId: number;
  restaurantName: string;
  tableId: number;
  tableName: string;
  areaName: string;
  serviceDate: string;
  startsAt: string;
  endsAt: string;
  guestName: string;
  guestPhone: string;
  partySize: number;
  notes: string;
  status: Status;
  services: { id: number; name: string; priceCents: number }[];
  areaFeeCents: number;
  extrasCents: number;
  billCents: number | null;
  revenueCents: number;
  version: number;
}

export interface ReservationInput {
  tableId: number;
  startsAt: string;
  endsAt: string;
  partySize: number;
  guestName: string;
  guestPhone: string;
  notes: string;
  serviceIds: number[];
}

export interface ReservationPage {
  items: Reservation[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TableAvailability extends DiningTable {
  areaName: string;
  areaFeeCents: number;
  isFree: boolean;
  reservations: Reservation[];
  freeUntil: string | null;
  next: Reservation | null;
}

export interface ServiceAvailability extends Service {
  remaining: number | null;
}

export interface Availability {
  serviceDate: string;
  from: string;
  to: string;
  tables: TableAvailability[];
  services: ServiceAvailability[];
}

export interface Totals {
  reservations: number;
  completed: number;
  cancelled: number;
  noShows: number;
  guestsServed: number;
  revenueCents: number;
}

export interface TableTotals extends Totals {
  id: number;
  name: string;
  areaName: string;
  seats: number;
  restaurantId: number;
  restaurantName: string;
}

export interface Analytics {
  from: string;
  to: string;
  totals: Totals;
  previous: Totals;
  byRestaurant: ({ id: number; name: string } & Totals)[];
  byTable: TableTotals[];
  byDay: ({ date: string } & Totals)[];
  byExtra: { name: string; bookings: number; revenueCents: number }[];
}
