import { beforeEach, describe, expect, it } from 'vitest';
import { FLOWERS, LATE_TABLE, MAGICIAN, T1, T2, T4, TODAY, WAITER, setup } from './helpers.js';

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

const at = (time: string, date = TODAY) => `${date}T${time}`;

describe('booking a table', () => {
  it('stores the reservation with its extras priced at booking time', async () => {
    const booked = await t.book({ tableId: T2, partySize: 5, serviceIds: [FLOWERS, MAGICIAN] });
    expect(booked).toMatchObject({
      status: 'booked',
      serviceDate: TODAY,
      areaName: 'Terrace',
      areaFeeCents: 1500,
      extrasCents: 1500 + 3000 + 15000,
      revenueCents: 0,
      version: 1,
    });

    t.db.exec('UPDATE services SET price_cents = 99900');
    const later = await t.http.get(`/api/reservations/${booked.id}`);
    expect(later.body.extrasCents).toBe(19500);
  });

  it.each([
    ['starts during', '20:00', '21:00'],
    ['ends during', '18:15', '19:15'],
    ['sits inside', '19:15', '20:00'],
    ['wraps around', '18:30', '21:30'],
    ['is identical to', '19:00', '20:30'],
  ])('rejects a booking that %s an existing one', async (_name, from, to) => {
    await t.book();
    const res = await t.http
      .post('/api/reservations')
      .send(t.input({ startsAt: at(from), endsAt: at(to) }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TABLE_TAKEN');
    expect(res.body.error.message).toContain('19:00–20:30 by Maya Cohen');
  });

  it('allows back-to-back bookings and other tables at the same time', async () => {
    await t.book();
    await t.book({ startsAt: at('20:30'), endsAt: at('22:00') });
    await t.book({ startsAt: at('18:00'), endsAt: at('19:00') });
    await t.book({ tableId: T2 });
  });

  it('accepts only one of many simultaneous requests for the same table', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => t.http.post('/api/reservations').send(t.input())),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(9);
  });

  it('is protected by the database even when the service layer is bypassed', async () => {
    await t.book();
    expect(() =>
      t.db.exec(`INSERT INTO reservations
        (restaurant_id, table_id, service_date, starts_at, ends_at, guest_name, party_size, created_at, updated_at)
        VALUES (1, 1, '${TODAY}', '${at('20:00')}', '${at('21:00')}', 'X', 1, '', '')`),
    ).toThrow('TABLE_TAKEN');
  });

  it.each([
    ['a party larger than the table', { partySize: 3 }, 422, 'PARTY_TOO_LARGE'],
    [
      'times outside opening hours',
      { startsAt: at('22:30'), endsAt: at('23:30') },
      422,
      'OUTSIDE_OPENING_HOURS',
    ],
    [
      'times that already passed',
      { startsAt: at('13:00'), endsAt: at('14:00') },
      422,
      'IN_THE_PAST',
    ],
    ['a stay that is too short', { endsAt: at('19:15') }, 422, 'VALIDATION'],
    ['an end before the start', { endsAt: at('18:00') }, 422, 'VALIDATION'],
    ['a service of another restaurant', { serviceIds: [99] }, 422, 'VALIDATION'],
    ['a time off the 15-minute grid', { startsAt: at('19:07') }, 400, 'VALIDATION'],
    ['a date that does not exist', { startsAt: at('19:00', '2026-02-30') }, 400, 'VALIDATION'],
    ['a blank name', { guestName: '   ' }, 400, 'VALIDATION'],
    ['an unknown table', { tableId: 77 }, 404, 'NOT_FOUND'],
  ])('rejects %s', async (_name, overrides, status, code) => {
    const res = await t.http.post('/api/reservations').send(t.input(overrides));
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
  });

  it('lets a walk-in be entered shortly after sitting down', async () => {
    await t.book({ startsAt: at('17:45'), endsAt: at('19:00') });
  });

  it('files a booking after midnight under the previous evening', async () => {
    const booked = await t.book({
      tableId: LATE_TABLE,
      startsAt: at('00:00', '2026-06-11'),
      endsAt: at('01:00', '2026-06-11'),
    });
    expect(booked.serviceDate).toBe(TODAY);
    const day = await t.http.get('/api/reservations').query({ restaurantId: 2, date: TODAY });
    expect(day.body.items).toHaveLength(1);
  });

  it('returns a readable error for malformed JSON', async () => {
    const res = await t.http
      .post('/api/reservations')
      .set('Content-Type', 'application/json')
      .send('{"tableId":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION');
  });
});

describe('limited services', () => {
  it('cannot be in two places at once', async () => {
    await t.book({ serviceIds: [MAGICIAN] });
    const res = await t.http.post('/api/reservations').send(
      t.input({
        tableId: T2,
        startsAt: at('20:00'),
        endsAt: at('21:00'),
        serviceIds: [MAGICIAN],
      }),
    );
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    await t.book({
      tableId: T2,
      startsAt: at('20:30'),
      endsAt: at('21:30'),
      serviceIds: [MAGICIAN],
    });
  });

  it('counts simultaneous use, not the number of overlapping parties', async () => {
    // Two waiters. These parties never overlap each other, so only one waiter is ever busy.
    await t.book({ startsAt: at('18:00'), endsAt: at('19:00'), serviceIds: [WAITER] });
    await t.book({ startsAt: at('19:00'), endsAt: at('20:00'), serviceIds: [WAITER] });
    await t.book({ tableId: T2, startsAt: at('18:00'), endsAt: at('20:00'), serviceIds: [WAITER] });

    const res = await t.http
      .post('/api/reservations')
      .send(
        t.input({ tableId: T4, startsAt: at('18:30'), endsAt: at('19:30'), serviceIds: [WAITER] }),
      );
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });
});

describe('editing', () => {
  it('moves a reservation, frees the old slot and does not conflict with itself', async () => {
    const booked = await t.book();
    const res = await t.http.put(`/api/reservations/${booked.id}`).send({
      ...t.input({ startsAt: at('19:30'), endsAt: at('21:00'), notes: 'Late' }),
      version: booked.version,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ startsAt: at('19:30'), notes: 'Late', version: 2 });
    await t.book({ startsAt: at('18:00'), endsAt: at('19:30') });
  });

  it('refuses to overwrite a change made by a colleague', async () => {
    const booked = await t.book();
    const edit = { ...t.input(), version: booked.version };
    await t.http.put(`/api/reservations/${booked.id}`).send({ ...edit, notes: 'First' });
    const second = await t.http
      .put(`/api/reservations/${booked.id}`)
      .send({ ...edit, notes: 'Second' });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('STALE_VERSION');
  });

  it('keeps the agreed price of existing services and charges the current one for new', async () => {
    const booked = await t.book({ serviceIds: [FLOWERS] });
    t.db.exec('UPDATE services SET price_cents = price_cents * 2');
    const res = await t.http
      .put(`/api/reservations/${booked.id}`)
      .send({ ...t.input({ serviceIds: [FLOWERS, WAITER] }), version: 1 });
    expect(res.body.services.map((s: { priceCents: number }) => s.priceCents)).toEqual([
      3000, 9000,
    ]);
  });

  it('cannot move a reservation to another restaurant', async () => {
    const booked = await t.book();
    const res = await t.http
      .put(`/api/reservations/${booked.id}`)
      .send({ ...t.input({ tableId: LATE_TABLE }), version: 1 });
    expect(res.status).toBe(422);
  });

  it('announces both days when a reservation changes date', async () => {
    const booked = await t.book();
    await t.http.put(`/api/reservations/${booked.id}`).send({
      ...t.input({ startsAt: at('19:00', '2026-06-12'), endsAt: at('20:30', '2026-06-12') }),
      version: 1,
    });
    expect(t.live.published.map((e) => [e.type, e.serviceDates])).toEqual([
      ['created', [TODAY]],
      ['updated', [TODAY, '2026-06-12']],
    ]);
  });
});

describe('status', () => {
  it('records revenue on completion and returns the table early', async () => {
    const booked = await t.book({ tableId: T2, serviceIds: [FLOWERS] });
    const seated = await t.setStatus(booked, 'seated');
    expect(seated.body.status).toBe('seated');

    t.setNow('2026-06-10T19:50:00Z');
    const done = await t.setStatus(seated.body, 'completed', 12000);
    expect(done.body).toMatchObject({
      status: 'completed',
      endsAt: at('20:00'),
      billCents: 12000,
      revenueCents: 12000 + 1500 + 3000,
    });
    await t.book({ tableId: T2, startsAt: at('20:00'), endsAt: at('21:00') });
  });

  it('needs a bill to complete', async () => {
    const seated = await t.setStatus(await t.book(), 'seated');
    const res = await t.setStatus(seated.body, 'completed');
    expect(res.status).toBe(400);
  });

  it.each(['cancelled', 'no_show'])(
    'frees the table when %s, and checks again on restore',
    async (status) => {
      const booked = await t.book();
      const released = await t.setStatus(booked, status);
      const replacement = await t.book({ guestName: 'Tom Levi' });

      const refused = await t.setStatus(released.body, 'booked');
      expect(refused.status).toBe(409);
      expect(refused.body.error.message).toContain('Tom Levi');

      await t.setStatus(replacement, 'cancelled');
      const restored = await t.setStatus(released.body, 'booked');
      expect(restored.body.status).toBe('booked');
    },
  );

  it('rejects impossible steps and seating a future day', async () => {
    const booked = await t.book();
    expect((await t.setStatus(booked, 'completed', 100)).status).toBe(409);
    const tomorrow = await t.book({
      startsAt: at('19:00', '2026-06-11'),
      endsAt: at('20:00', '2026-06-11'),
    });
    expect((await t.setStatus(tomorrow, 'seated')).status).toBe(409);
    expect((await t.setStatus(tomorrow, 'no_show')).status).toBe(409);
  });

  it('locks completed reservations until they are reopened', async () => {
    const seated = await t.setStatus(await t.book(), 'seated');
    const done = (await t.setStatus(seated.body, 'completed', 5000)).body;
    const edit = await t.http
      .put(`/api/reservations/${done.id}`)
      .send({ ...t.input(), version: done.version });
    expect(edit.status).toBe(409);
    expect(
      (await t.http.delete(`/api/reservations/${done.id}`).query({ version: done.version })).status,
    ).toBe(409);

    const reopened = await t.setStatus(done, 'seated');
    expect(reopened.body).toMatchObject({ status: 'seated', billCents: null, revenueCents: 0 });
  });
});

describe('deleting', () => {
  it('removes the reservation and frees the table', async () => {
    const booked = await t.book({ serviceIds: [FLOWERS] });
    const res = await t.http.delete(`/api/reservations/${booked.id}`).query({ version: 1 });
    expect(res.status).toBe(204);
    expect((await t.http.get(`/api/reservations/${booked.id}`)).status).toBe(404);
    await t.book({ tableId: T1 });
  });
});
