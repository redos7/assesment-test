import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db/database.js';
import { LiveEvents, type ReservationEvent } from '../src/live/live-events.js';
import type { Reservation } from '../src/reservations/reservations.repository.js';

/** Wednesday 10 June 2026, 18:00 at the restaurants. */
export const NOW = '2026-06-10T18:00:00Z';
export const TODAY = '2026-06-10';

/** Restaurant 1 is open 12:00–23:00, restaurant 2 is open 17:00–01:00. */
export const T1 = 1; // 2 seats, main room, no fee
export const T2 = 2; // 6 seats, terrace, $15 fee
export const LATE_TABLE = 3; // 4 seats, restaurant 2
export const T4 = 4; // 4 seats, terrace, $15 fee
export const FLOWERS = 1; // $30, unlimited
export const MAGICIAN = 2; // $150, one at a time
export const WAITER = 3; // $45, two at a time

class RecordingEvents extends LiveEvents {
  readonly published: ReservationEvent[] = [];
  override publish(event: ReservationEvent): void {
    this.published.push(event);
    super.publish(event);
  }
}

export function setup() {
  const db = openDatabase(':memory:');
  db.exec(`
    INSERT INTO restaurants VALUES (1, 'Day Place', 'UTC', 720, 1380), (2, 'Late Place', 'UTC', 1020, 1500);
    INSERT INTO areas VALUES (1, 1, 'Main room', 0), (2, 1, 'Terrace', 1500), (3, 2, 'Bar', 0);
    INSERT INTO dining_tables VALUES (1, 1, 1, '1', 2), (2, 1, 2, '2', 6), (3, 2, 3, 'B1', 4), (4, 1, 2, '4', 4);
    INSERT INTO services VALUES
      (1, 1, 'Flowers', 3000, NULL), (2, 1, 'Magician', 15000, 1), (3, 1, 'Special waiter', 4500, 2);
  `);
  const live = new RecordingEvents();
  let now = new Date(NOW);
  const http = request(createApp({ db, live, clock: () => now }));

  const input = (overrides: Record<string, unknown> = {}) => ({
    tableId: T1,
    startsAt: `${TODAY}T19:00`,
    endsAt: `${TODAY}T20:30`,
    partySize: 2,
    guestName: 'Maya Cohen',
    ...overrides,
  });

  const book = async (overrides: Record<string, unknown> = {}): Promise<Reservation> => {
    const res = await http.post('/api/reservations').send(input(overrides));
    if (res.status !== 201) throw new Error(JSON.stringify(res.body));
    return res.body;
  };

  const setStatus = (r: Reservation, status: string, billCents?: number) =>
    http
      .patch(`/api/reservations/${r.id}/status`)
      .send({ status, version: r.version, ...(billCents === undefined ? {} : { billCents }) });

  return {
    db,
    http,
    live,
    input,
    book,
    setStatus,
    setNow: (iso: string) => {
      now = new Date(iso);
    },
  };
}
