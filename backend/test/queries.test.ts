import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { seed } from '../src/db/seed.js';
import { currentServiceDate, localNow, serviceDateFor } from '../src/lib/time.js';
import { FLOWERS, LATE_TABLE, MAGICIAN, T1, T2, T4, TODAY, setup } from './helpers.js';

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

describe('tables by time', () => {
  const availability = (from: string, to: string, extra = {}) =>
    t.http
      .get('/api/restaurants/1/availability')
      .query({ from: `${TODAY}T${from}`, to: `${TODAY}T${to}`, ...extra });

  it('shows who has each table, how long free tables stay free and what is left', async () => {
    const booked = await t.book({ serviceIds: [MAGICIAN] });
    const during = await availability('20:00', '21:00');
    const [one, two] = during.body.tables;
    expect(one).toMatchObject({ id: T1, isFree: false, freeUntil: null });
    expect(one.reservations[0].guestName).toBe('Maya Cohen');
    expect(two).toMatchObject({ id: T2, isFree: true, freeUntil: `${TODAY}T23:00`, seats: 6 });
    expect(during.body.services.map((s: { remaining: number | null }) => s.remaining)).toEqual([
      null,
      0,
      2,
    ]);

    const before = await availability('18:00', '19:00');
    expect(before.body.tables[0]).toMatchObject({ isFree: true, freeUntil: `${TODAY}T19:00` });
    expect(before.body.tables[0].next.id).toBe(booked.id);

    const editing = await availability('20:00', '21:00', { excludeReservationId: booked.id });
    expect(editing.body.tables[0].isFree).toBe(true);
  });

  it('rejects times when the restaurant is closed', async () => {
    expect((await availability('10:00', '11:00')).body.error.message).toBe(
      'Day Place is open 12:00–23:00.',
    );
  });
});

describe('searching reservations', () => {
  it('filters by text, status and date, and pages through results', async () => {
    const first = await t.book();
    await t.book({ tableId: T2, guestName: '100% Tom', guestPhone: '555-0199' });
    await t.book({ startsAt: '2026-06-12T19:00', endsAt: '2026-06-12T20:00', guestName: 'Ines' });
    await t.setStatus(first, 'cancelled');
    const names = async (query: Record<string, string>) =>
      (await t.http.get('/api/reservations').query(query)).body.items.map(
        (r: { guestName: string }) => r.guestName,
      );

    expect(await names({ q: 'maya' })).toEqual(['Maya Cohen']);
    expect(await names({ q: '%' })).toEqual(['100% Tom']);
    expect(await names({ q: '0199' })).toEqual(['100% Tom']);
    expect(await names({ status: 'cancelled,seated' })).toEqual(['Maya Cohen']);
    expect(await names({ from: '2026-06-11', order: 'desc' })).toEqual(['Ines']);

    const page = await t.http.get('/api/reservations').query({ page: 2, pageSize: 2 });
    expect(page.body).toMatchObject({ total: 3, page: 2 });
    expect(page.body.items).toHaveLength(1);
  });
});

describe('past and upcoming', () => {
  const names = async (period: string) => {
    const res = await t.http.get('/api/reservations').query({ period });
    return res.body.items.map((r: { guestName: string }) => r.guestName).sort();
  };
  const at = (from: string, to: string) => ({
    startsAt: `${TODAY}T${from}`,
    endsAt: `${TODAY}T${to}`,
  });

  it('goes by the time of day and what happened, not only by the date', async () => {
    const paid = await t.book({ guestName: 'Paid early', ...at('18:00', '20:30') });
    const seated = await t.setStatus(paid, 'seated');
    await t.setStatus(seated.body, 'completed', 5000);
    const lingering = await t.book({
      guestName: 'Still here',
      tableId: T4,
      ...at('18:00', '19:00'),
    });
    await t.setStatus(lingering, 'seated');
    await t.book({ guestName: 'Never came', tableId: T2, ...at('18:15', '19:15') });
    await t.book({ guestName: 'Tonight', tableId: T2, ...at('21:00', '22:00') });
    const cancelled = await t.book({
      guestName: 'Cancelled',
      tableId: T4,
      ...at('21:00', '22:00'),
    });
    await t.setStatus(cancelled, 'cancelled');

    t.setNow(`${TODAY}T19:30:00Z`);
    expect(await names('past')).toEqual(['Never came', 'Paid early']);
    expect(await names('upcoming')).toEqual(['Cancelled', 'Still here', 'Tonight']);

    t.setNow(`${TODAY}T22:00:00Z`);
    expect(await names('upcoming')).toEqual(['Still here']);
  });

  it('uses the clock of each restaurant', async () => {
    await t.book({ guestName: 'Here', ...at('20:00', '21:00') });
    await t.book({ guestName: 'Tokyo', tableId: LATE_TABLE, ...at('20:00', '21:00') });
    t.db.exec("UPDATE restaurants SET timezone = 'Asia/Tokyo' WHERE id = 2");
    expect(await names('past')).toEqual(['Tokyo']);
    expect(await names('upcoming')).toEqual(['Here']);
  });
});

describe('analytics', () => {
  it('counts revenue once per completed reservation, per restaurant, table and day', async () => {
    const complete = async (overrides: Record<string, unknown>, bill: number) => {
      const seated = await t.setStatus(await t.book(overrides), 'seated');
      await t.setStatus(seated.body, 'completed', bill);
    };
    await complete({ tableId: T2, partySize: 4, serviceIds: [FLOWERS, MAGICIAN] }, 20000);
    await complete({ tableId: LATE_TABLE, partySize: 3 }, 9000);
    await t.setStatus(await t.book(), 'cancelled');
    await t.setStatus(await t.book(), 'no_show');
    await t.book();

    const { body } = await t.http
      .get('/api/analytics')
      .query({ from: '2026-06-09', to: '2026-06-11' });
    const terrace = 20000 + 1500 + 3000 + 15000;
    expect(body.totals).toEqual({
      reservations: 5,
      completed: 2,
      cancelled: 1,
      noShows: 1,
      guestsServed: 7,
      revenueCents: terrace + 9000,
    });
    expect(body.previous.reservations).toBe(0);
    expect(body.byRestaurant.map((r: any) => [r.name, r.reservations, r.revenueCents])).toEqual([
      ['Day Place', 4, terrace],
      ['Late Place', 1, 9000],
    ]);
    expect(body.byTable[0]).toMatchObject({ id: T2, revenueCents: terrace, reservations: 1 });
    expect(body.byDay.map((d: any) => [d.date, d.reservations])).toEqual([
      ['2026-06-09', 0],
      ['2026-06-10', 5],
      ['2026-06-11', 0],
    ]);
    expect(body.byExtra.map((e: any) => [e.name, e.bookings, e.revenueCents])).toEqual([
      ['Magician', 1, 15000],
      ['Flowers', 1, 3000],
      ['Area: Terrace', 1, 1500],
    ]);

    const scoped = await t.http
      .get('/api/analytics')
      .query({ from: '2026-06-09', to: '2026-06-11', restaurantId: 2 });
    expect(scoped.body.totals.revenueCents).toBe(9000);
    expect(scoped.body.byTable).toHaveLength(1);
    expect(scoped.body.byRestaurant).toHaveLength(2);
  });

  it('refuses reversed and oversized periods', async () => {
    const status = async (from: string, to: string) =>
      (await t.http.get('/api/analytics').query({ from, to })).status;
    expect(await status('2026-06-10', '2026-06-01')).toBe(400);
    expect(await status('2020-01-01', '2026-06-01')).toBe(400);
  });
});

describe('service dates', () => {
  const late = { opensMin: 1020, closesMin: 1500 };

  it('treats the hours after midnight as part of the previous day', () => {
    expect(serviceDateFor('2026-06-11T00:15', '2026-06-11T01:00', late)).toBe('2026-06-10');
    expect(serviceDateFor('2026-06-11T00:15', '2026-06-11T01:15', late)).toBeNull();
    expect(currentServiceDate('2026-06-11T00:59', late)).toBe('2026-06-10');
    expect(currentServiceDate('2026-06-11T01:00', late)).toBe('2026-06-11');
  });

  it('reads the clock in the restaurant’s timezone', () => {
    const instant = new Date('2026-06-10T22:30:00Z');
    expect(localNow('Asia/Jerusalem', instant)).toBe('2026-06-11T01:30');
    expect(localNow('America/New_York', instant)).toBe('2026-06-10T18:30');
  });
});

describe('demo data', () => {
  it('respects every booking rule and covers the past and the future', () => {
    const db = openDatabase(':memory:');
    // The double-booking triggers are active while seeding, so an overlap would throw here.
    seed(db, new Date('2026-06-10T18:00:00Z'), 'UTC');
    const counts = Object.fromEntries(
      (
        db.prepare('SELECT status, COUNT(*) AS n FROM reservations GROUP BY status').all() as {
          status: string;
          n: number;
        }[]
      ).map((r) => [r.status, r.n]),
    );
    expect(counts['completed']).toBeGreaterThan(5000);
    expect(counts['seated']).toBeGreaterThan(0);
    expect(counts['booked']).toBeGreaterThan(50);
    const { tooLarge } = db
      .prepare(
        `SELECT COUNT(*) AS tooLarge FROM reservations r
         JOIN dining_tables t ON t.id = r.table_id WHERE r.party_size > t.seats`,
      )
      .get() as { tooLarge: number };
    expect(tooLarge).toBe(0);
  });
});
