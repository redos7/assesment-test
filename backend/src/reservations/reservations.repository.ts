import type { Database } from '../db/database.js';
import type { ReservationFilter, Status } from './reservations.schema.js';

export interface BookedService {
  id: number;
  name: string;
  priceCents: number;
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
  services: BookedService[];
  areaFeeCents: number;
  /** Area fee plus services. */
  extrasCents: number;
  /** What the party paid for food and drink; set when the reservation is completed. */
  billCents: number | null;
  /** Bill plus extras once completed, otherwise 0. */
  revenueCents: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** The part of a reservation that is written to its row. */
export interface ReservationRecord {
  restaurantId: number;
  tableId: number;
  serviceDate: string;
  startsAt: string;
  endsAt: string;
  guestName: string;
  guestPhone: string;
  partySize: number;
  notes: string;
  areaFeeCents: number;
}

const SELECT = `
  SELECT
    r.id, r.restaurant_id AS restaurantId, rest.name AS restaurantName,
    r.table_id AS tableId, t.name AS tableName, a.name AS areaName,
    r.service_date AS serviceDate, r.starts_at AS startsAt, r.ends_at AS endsAt,
    r.guest_name AS guestName, r.guest_phone AS guestPhone, r.party_size AS partySize,
    r.notes, r.status, r.area_fee_cents AS areaFeeCents, r.bill_cents AS billCents,
    r.version, r.created_at AS createdAt, r.updated_at AS updatedAt,
    (SELECT json_group_array(json_object('id', s.id, 'name', s.name, 'priceCents', rs.price_cents))
       FROM reservation_services rs JOIN services s ON s.id = rs.service_id
      WHERE rs.reservation_id = r.id) AS services
  FROM reservations r
  JOIN restaurants rest ON rest.id = r.restaurant_id
  JOIN dining_tables t ON t.id = r.table_id
  JOIN areas a ON a.id = t.area_id`;

type Row = Omit<Reservation, 'services' | 'extrasCents' | 'revenueCents'> & { services: string };

function toReservation(row: Row): Reservation {
  const services = JSON.parse(row.services) as BookedService[];
  const extrasCents = row.areaFeeCents + services.reduce((sum, s) => sum + s.priceCents, 0);
  return {
    ...row,
    services,
    extrasCents,
    revenueCents: row.billCents === null ? 0 : row.billCents + extrasCents,
  };
}

export class ReservationsRepository {
  constructor(private readonly db: Database) {}

  find(id: number): Reservation | undefined {
    const row = this.db.prepare(`${SELECT} WHERE r.id = ?`).get(id) as Row | undefined;
    return row && toReservation(row);
  }

  /** `nowByRestaurant` is the current time at each restaurant, by restaurant id. */
  search(
    filter: ReservationFilter,
    nowByRestaurant: Record<number, string>,
  ): { items: Reservation[]; total: number } {
    const where: string[] = [];
    const params: (string | number)[] = [];
    const add = (sql: string, ...values: (string | number)[]) => {
      where.push(sql);
      params.push(...values);
    };

    if (filter.restaurantId) add('r.restaurant_id = ?', filter.restaurantId);
    const from = filter.date ?? filter.from;
    const to = filter.date ?? filter.to;
    if (from) add('r.service_date >= ?', from);
    if (to) add('r.service_date <= ?', to);
    if (filter.status) {
      add(`r.status IN (${filter.status.map(() => '?').join(', ')})`, ...filter.status);
    }
    if (filter.q) {
      const like = `%${filter.q.replace(/[\\%_]/g, '\\$&')}%`;
      add(`(r.guest_name LIKE ? ESCAPE '\\' OR r.guest_phone LIKE ? ESCAPE '\\')`, like, like);
    }

    if (filter.period) {
      const isOver = `(r.status IN ('completed', 'no_show') OR (r.status <> 'seated'
        AND r.ends_at <= json_extract(?, '$."' || r.restaurant_id || '"')))`;
      add(filter.period === 'past' ? isOver : `NOT ${isOver}`, JSON.stringify(nowByRestaurant));
    }

    const condition = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { total } = this.db
      .prepare(`SELECT COUNT(*) AS total FROM reservations r ${condition}`)
      .get(...params) as { total: number };
    const direction = filter.order === 'desc' ? 'DESC' : 'ASC';
    const rows = this.db
      .prepare(
        `${SELECT} ${condition}
         ORDER BY r.starts_at ${direction}, r.id ${direction} LIMIT ? OFFSET ?`,
      )
      .all(...params, filter.pageSize, (filter.page - 1) * filter.pageSize) as unknown as Row[];
    return { items: rows.map(toReservation), total };
  }

  /** Reservations holding a table at any point between `from` and `to`. */
  findActiveBetween(
    restaurantId: number,
    from: string,
    to: string,
    excludeId?: number,
  ): Reservation[] {
    const rows = this.db
      .prepare(
        `${SELECT}
         WHERE r.restaurant_id = ? AND r.status NOT IN ('cancelled', 'no_show')
           AND r.starts_at < ? AND r.ends_at > ? AND r.id <> ?
         ORDER BY r.starts_at`,
      )
      .all(restaurantId, to, from, excludeId ?? 0) as unknown as Row[];
    return rows.map(toReservation);
  }

  insert(record: ReservationRecord, now: string): number {
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO reservations
           (restaurant_id, table_id, service_date, starts_at, ends_at, guest_name, guest_phone,
            party_size, notes, area_fee_cents, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.restaurantId,
        record.tableId,
        record.serviceDate,
        record.startsAt,
        record.endsAt,
        record.guestName,
        record.guestPhone,
        record.partySize,
        record.notes,
        record.areaFeeCents,
        now,
        now,
      );
    return Number(lastInsertRowid);
  }

  update(id: number, record: ReservationRecord, now: string): void {
    this.db
      .prepare(
        `UPDATE reservations
         SET table_id = ?, service_date = ?, starts_at = ?, ends_at = ?, guest_name = ?,
             guest_phone = ?, party_size = ?, notes = ?, area_fee_cents = ?,
             updated_at = ?, version = version + 1
         WHERE id = ?`,
      )
      .run(
        record.tableId,
        record.serviceDate,
        record.startsAt,
        record.endsAt,
        record.guestName,
        record.guestPhone,
        record.partySize,
        record.notes,
        record.areaFeeCents,
        now,
        id,
      );
  }

  setServices(id: number, services: { id: number; priceCents: number }[]): void {
    this.db.prepare('DELETE FROM reservation_services WHERE reservation_id = ?').run(id);
    const insert = this.db.prepare(
      'INSERT INTO reservation_services (reservation_id, service_id, price_cents) VALUES (?, ?, ?)',
    );
    for (const service of services) insert.run(id, service.id, service.priceCents);
  }

  setStatus(
    id: number,
    change: { status: Status; endsAt: string; billCents: number | null },
    now: string,
  ): void {
    this.db
      .prepare(
        `UPDATE reservations
         SET status = ?, ends_at = ?, bill_cents = ?, updated_at = ?, version = version + 1
         WHERE id = ?`,
      )
      .run(change.status, change.endsAt, change.billCents, now, id);
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM reservations WHERE id = ?').run(id);
  }
}
