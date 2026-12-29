import {
  addDays,
  addMinutes,
  ceilToSlot,
  currentServiceDate,
  localNow,
  serviceWindow,
  type OpeningHours,
} from '../lib/time.js';
import { inTransaction, type Database } from './database.js';

const HISTORY_DAYS = 180;
const UPCOMING_DAYS = 21;

interface SeedRestaurant extends OpeningHours {
  name: string;
  /** Average food and drink spend per guest, in dollars. */
  spend: number;
  /** Chance that a free table gets booked, from quiet to packed. */
  demand: number;
  /** Start times that guests prefer, in minutes after midnight. */
  peaks: number[];
  areas: { name: string; fee: number; tables: [name: string, seats: number][] }[];
  services: { name: string; price: number; max?: number; popularity: number }[];
}

const hm = (hours: number, minutes = 0) => hours * 60 + minutes;

const restaurants: SeedRestaurant[] = [
  {
    name: 'Marlow Street Kitchen',
    opensMin: hm(12),
    closesMin: hm(23),
    spend: 46,
    demand: 0.62,
    peaks: [hm(13), hm(19, 30)],
    areas: [
      {
        name: 'Main room',
        fee: 0,
        tables: [
          ['1', 2],
          ['2', 2],
          ['3', 4],
          ['4', 4],
          ['5', 6],
        ],
      },
      {
        name: 'Window',
        fee: 10,
        tables: [
          ['6', 2],
          ['7', 2],
          ['8', 4],
        ],
      },
      {
        name: 'Terrace',
        fee: 15,
        tables: [
          ['9', 4],
          ['10', 4],
          ['11', 8],
        ],
      },
      { name: 'VIP room', fee: 120, tables: [['V1', 12]] },
    ],
    services: [
      { name: 'Special waiter', price: 45, max: 2, popularity: 0.06 },
      { name: 'Flowers', price: 30, popularity: 0.09 },
      { name: 'Magician', price: 150, max: 1, popularity: 0.03 },
      { name: 'Birthday cake', price: 35, popularity: 0.07 },
    ],
  },
  {
    name: 'Bar Tonnara',
    opensMin: hm(17),
    closesMin: hm(25),
    spend: 58,
    demand: 0.7,
    peaks: [hm(20), hm(22)],
    areas: [
      {
        name: 'Bar',
        fee: 0,
        tables: [
          ['B1', 2],
          ['B2', 2],
          ['B3', 2],
        ],
      },
      {
        name: 'Dining room',
        fee: 0,
        tables: [
          ['1', 4],
          ['2', 4],
          ['3', 4],
          ['4', 6],
        ],
      },
      {
        name: 'Booths',
        fee: 20,
        tables: [
          ['5', 6],
          ['6', 6],
        ],
      },
      { name: 'VIP room', fee: 150, tables: [['V1', 10]] },
    ],
    services: [
      { name: 'Special waiter', price: 55, max: 1, popularity: 0.06 },
      { name: 'Flowers', price: 35, popularity: 0.07 },
      { name: 'Magician', price: 180, max: 1, popularity: 0.04 },
      { name: 'Live violinist', price: 140, max: 1, popularity: 0.03 },
    ],
  },
  {
    name: 'The Glasshouse',
    opensMin: hm(8),
    closesMin: hm(17),
    spend: 27,
    demand: 0.5,
    peaks: [hm(10), hm(13)],
    areas: [
      {
        name: 'Conservatory',
        fee: 0,
        tables: [
          ['1', 2],
          ['2', 2],
          ['3', 4],
          ['4', 4],
        ],
      },
      {
        name: 'Garden',
        fee: 12,
        tables: [
          ['5', 4],
          ['6', 6],
          ['7', 6],
        ],
      },
      { name: 'VIP room', fee: 90, tables: [['V1', 14]] },
    ],
    services: [
      { name: 'Special waiter', price: 40, max: 1, popularity: 0.04 },
      { name: 'Flowers', price: 25, popularity: 0.1 },
      { name: 'Magician', price: 130, max: 1, popularity: 0.04 },
      { name: 'Birthday cake', price: 30, popularity: 0.08 },
    ],
  },
];

const firstNames =
  'Maya Daniel Noa Omar Elena Lucas Priya Jonas Aisha Tom Ruth Mateo Ines Yusuf Clara Adam Mei Felix Tamar Owen Nadia Hugo Leila Ben Sofia Karim Anna Ravi Julia Eitan'.split(
    ' ',
  );
const lastNames =
  'Cohen Rossi Haddad Novak Silva Meyer Okafor Lindqvist Tanaka Levi Moreau Khan Fischer Alvarez Byrne Petrov Mizrahi Santos Dubois Nguyen Kaplan Larsen Amari Whitlock Costa Peretz Banerjee Holm Farouk Quinn'.split(
    ' ',
  );
const guestNotes = [
  'Nut allergy',
  'Anniversary',
  'High chair needed',
  'Vegetarian menu for two',
  'Quiet table if possible',
  'Arriving with a stroller',
  'Regular guest',
  'Gluten free',
];

/** Small deterministic generator (mulberry32), so every reset yields the same shape of data. */
function createRandom(state: number) {
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    chance: (p: number) => next() < p,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
  };
}

export function clearAll(db: Database): void {
  inTransaction(db, () => {
    for (const table of [
      'reservation_services',
      'reservations',
      'services',
      'dining_tables',
      'areas',
      'restaurants',
    ]) {
      db.exec(`DELETE FROM ${table}`);
    }
  });
}

export function seedIfEmpty(db: Database): boolean {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM restaurants').get() as {
    count: number;
  };
  if (count > 0) return false;
  seed(db);
  return true;
}

export function seed(
  db: Database,
  instant = new Date(),
  // The demo restaurants live wherever the reviewer is, so "today" and "now" look right.
  timezone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): void {
  const random = createRandom(20_260);
  const insert = {
    restaurant: db.prepare(
      'INSERT INTO restaurants (name, timezone, opens_min, closes_min) VALUES (?, ?, ?, ?)',
    ),
    area: db.prepare('INSERT INTO areas (restaurant_id, name, fee_cents) VALUES (?, ?, ?)'),
    table: db.prepare(
      'INSERT INTO dining_tables (restaurant_id, area_id, name, seats) VALUES (?, ?, ?, ?)',
    ),
    service: db.prepare(
      'INSERT INTO services (restaurant_id, name, price_cents, max_concurrent) VALUES (?, ?, ?, ?)',
    ),
    reservation: db.prepare(
      `INSERT INTO reservations
         (restaurant_id, table_id, service_date, starts_at, ends_at, guest_name, guest_phone,
          party_size, notes, status, area_fee_cents, bill_cents, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    reservationService: db.prepare(
      'INSERT INTO reservation_services (reservation_id, service_id, price_cents) VALUES (?, ?, ?)',
    ),
  };

  inTransaction(db, () => {
    const now = localNow(timezone, instant);
    const timestamp = instant.toISOString();

    for (const config of restaurants) {
      const restaurantId = Number(
        insert.restaurant.run(config.name, timezone, config.opensMin, config.closesMin)
          .lastInsertRowid,
      );
      const services = config.services.map((s) => ({
        ...s,
        id: Number(
          insert.service.run(restaurantId, s.name, s.price * 100, s.max ?? null).lastInsertRowid,
        ),
      }));
      const tables = config.areas.flatMap((area) => {
        const areaId = Number(
          insert.area.run(restaurantId, area.name, area.fee * 100).lastInsertRowid,
        );
        return area.tables.map(([name, seats]) => ({
          id: Number(insert.table.run(restaurantId, areaId, name, seats).lastInsertRowid),
          seats,
          isVip: area.name === 'VIP room',
          feeCents: area.fee * 100,
        }));
      });

      const today = currentServiceDate(now, config);

      for (let offset = -HISTORY_DAYS; offset <= UPCOMING_DAYS; offset++) {
        const date = addDays(today, offset);
        const window = serviceWindow(date, config);
        const weekday = new Date(`${date}T00:00Z`).getUTCDay();
        const weekdayFactor = [0.95, 0.65, 0.7, 0.8, 0.95, 1.25, 1.3][weekday]!;
        // Business grew slowly over the history, and the further ahead, the emptier the book.
        const growth = 1 + (0.18 * Math.min(offset, 0)) / HISTORY_DAYS;
        const lead = offset <= 1 ? 1 : Math.max(0.12, 0.85 - offset * 0.06);
        const limited: { serviceId: number; from: string; to: string }[] = [];

        for (const table of tables) {
          let startsAt = addMinutes(window.from, random.int(0, 5) * 15);
          while (true) {
            const duration = table.isVip ? random.int(8, 14) * 15 : random.int(4, 9) * 15;
            const endsAt = addMinutes(startsAt, duration);
            if (endsAt > window.to) break;

            const minutes = (Date.parse(`${startsAt}Z`) - Date.parse(`${date}T00:00Z`)) / 60_000;
            const fromPeak = Math.min(...config.peaks.map((peak) => Math.abs(minutes - peak)));
            const peakFactor = Math.max(0.3, 1.25 - fromPeak / 170);
            const likelihood =
              config.demand * weekdayFactor * peakFactor * growth * lead * (table.isVip ? 0.4 : 1);

            if (!random.chance(likelihood)) {
              startsAt = addMinutes(startsAt, random.int(2, 4) * 15);
              continue;
            }

            const partySize =
              table.seats === 2
                ? random.chance(0.12)
                  ? 1
                  : 2
                : table.seats - random.int(0, Math.floor(table.seats * 0.5));
            const isPast = endsAt <= now;
            const lost = random.next();
            const status =
              lost < 0.06
                ? 'cancelled'
                : lost < 0.1 && startsAt < now
                  ? 'no_show'
                  : isPast
                    ? 'completed'
                    : startsAt <= now
                      ? 'seated'
                      : 'booked';
            const billCents =
              status === 'completed'
                ? Math.round(partySize * config.spend * (0.65 + random.next() * 0.8)) * 100
                : null;

            const reservationId = Number(
              insert.reservation.run(
                restaurantId,
                table.id,
                date,
                startsAt,
                endsAt,
                `${random.pick(firstNames)} ${random.pick(lastNames)}`,
                `555-01${String(random.int(0, 99)).padStart(2, '0')}`,
                partySize,
                random.chance(0.14) ? random.pick(guestNotes) : '',
                status,
                table.feeCents,
                billCents,
                timestamp,
                timestamp,
              ).lastInsertRowid,
            );

            for (const service of services) {
              if (!random.chance(service.popularity * (table.isVip ? 5 : 1))) continue;
              if (service.max && status !== 'cancelled' && status !== 'no_show') {
                const busy = limited.filter(
                  (u) => u.serviceId === service.id && u.from < endsAt && u.to > startsAt,
                );
                if (busy.length >= service.max) continue;
                limited.push({ serviceId: service.id, from: startsAt, to: endsAt });
              }
              insert.reservationService.run(reservationId, service.id, service.price * 100);
            }

            startsAt = ceilToSlot(addMinutes(endsAt, random.int(0, 3) * 15));
          }
        }
      }
    }
  });
}
