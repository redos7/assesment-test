import type { Database } from '../db/database.js';
import { addDays, daysInRange } from '../lib/time.js';

export interface Totals {
  /** Every reservation made for the period, whatever happened to it. */
  reservations: number;
  completed: number;
  cancelled: number;
  noShows: number;
  /** Guests of completed reservations. */
  guestsServed: number;
  /** Bills plus extras of completed reservations. */
  revenueCents: number;
}

export interface Analytics {
  from: string;
  to: string;
  totals: Totals;
  /** The same number of days immediately before `from`, for comparison. */
  previous: Totals;
  /** Always every restaurant, so a single one can be compared with the others. */
  byRestaurant: ({ id: number; name: string } & Totals)[];
  byTable: ({
    id: number;
    name: string;
    areaName: string;
    seats: number;
    restaurantId: number;
    restaurantName: string;
  } & Totals)[];
  byDay: ({ date: string } & Totals)[];
  byExtra: { name: string; bookings: number; revenueCents: number }[];
}

const TOTALS = `
  COUNT(r.id) AS reservations,
  COUNT(r.id) FILTER (WHERE r.status = 'completed') AS completed,
  COUNT(r.id) FILTER (WHERE r.status = 'cancelled') AS cancelled,
  COUNT(r.id) FILTER (WHERE r.status = 'no_show') AS noShows,
  COALESCE(SUM(r.party_size) FILTER (WHERE r.status = 'completed'), 0) AS guestsServed,
  COALESCE(SUM(rt.revenue_cents), 0) AS revenueCents`;

const emptyTotals: Totals = {
  reservations: 0,
  completed: 0,
  cancelled: 0,
  noShows: 0,
  guestsServed: 0,
  revenueCents: 0,
};

export function getAnalytics(
  db: Database,
  { from, to, restaurantId }: { from: string; to: string; restaurantId?: number | undefined },
): Analytics {
  const restaurant = restaurantId ?? null;
  const days = daysInRange(from, to);
  const query = <T>(sql: string, params: Record<string, string | number | null>) =>
    db.prepare(sql).all(params) as unknown as T[];

  // Joining the per-day rows with a NULL-able restaurant keeps one query shape for both scopes.
  const inScope = `r.service_date BETWEEN $from AND $to
    AND ($restaurant IS NULL OR r.restaurant_id = $restaurant)`;

  const totals = (range: { from: string; to: string }) =>
    query<Totals>(
      `SELECT ${TOTALS} FROM reservations r JOIN reservation_totals rt ON rt.id = r.id
       WHERE ${inScope}`,
      { $from: range.from, $to: range.to, $restaurant: restaurant },
    )[0]!;

  const scope = { $from: from, $to: to, $restaurant: restaurant };

  const dailyRows = new Map(
    query<{ date: string } & Totals>(
      `SELECT r.service_date AS date, ${TOTALS}
       FROM reservations r JOIN reservation_totals rt ON rt.id = r.id
       WHERE ${inScope} GROUP BY r.service_date`,
      scope,
    ).map((row) => [row.date, row]),
  );

  return {
    from,
    to,
    totals: totals({ from, to }),
    previous: totals({ from: addDays(from, -days), to: addDays(from, -1) }),
    byRestaurant: query(
      `SELECT rest.id, rest.name, ${TOTALS}
       FROM restaurants rest
       LEFT JOIN reservations r
         ON r.restaurant_id = rest.id AND r.service_date BETWEEN $from AND $to
       LEFT JOIN reservation_totals rt ON rt.id = r.id
       GROUP BY rest.id ORDER BY rest.id`,
      { $from: from, $to: to },
    ),
    byTable: query(
      `SELECT t.id, t.name, a.name AS areaName, t.seats,
              rest.id AS restaurantId, rest.name AS restaurantName, ${TOTALS}
       FROM dining_tables t
       JOIN areas a ON a.id = t.area_id
       JOIN restaurants rest ON rest.id = t.restaurant_id
       LEFT JOIN reservations r ON r.table_id = t.id AND r.service_date BETWEEN $from AND $to
       LEFT JOIN reservation_totals rt ON rt.id = r.id
       WHERE $restaurant IS NULL OR t.restaurant_id = $restaurant
       GROUP BY t.id ORDER BY revenueCents DESC, t.id`,
      scope,
    ),
    // Days without reservations are real zeros and must not disappear from the trend.
    byDay: Array.from({ length: days }, (_, i) => {
      const date = addDays(from, i);
      return dailyRows.get(date) ?? { date, ...emptyTotals };
    }),
    byExtra: query(
      `SELECT name, COUNT(*) AS bookings, SUM(cents) AS revenueCents FROM (
         SELECT s.name, rs.price_cents AS cents
         FROM reservations r
         JOIN reservation_services rs ON rs.reservation_id = r.id
         JOIN services s ON s.id = rs.service_id
         WHERE ${inScope} AND r.status = 'completed'
         UNION ALL
         SELECT 'Area: ' || a.name, r.area_fee_cents
         FROM reservations r
         JOIN dining_tables t ON t.id = r.table_id
         JOIN areas a ON a.id = t.area_id
         WHERE ${inScope} AND r.status = 'completed' AND r.area_fee_cents > 0
       ) GROUP BY name ORDER BY revenueCents DESC, name`,
      scope,
    ),
  };
}
