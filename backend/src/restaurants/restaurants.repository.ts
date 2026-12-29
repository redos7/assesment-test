import type { Database } from '../db/database.js';
import { notFound } from '../lib/errors.js';
import type { OpeningHours } from '../lib/time.js';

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
  /** How many parties can have it at the same moment; null means no limit. */
  maxConcurrent: number | null;
}

export interface Restaurant extends OpeningHours {
  id: number;
  name: string;
  timezone: string;
  areas: Area[];
  tables: DiningTable[];
  services: Service[];
}

type RestaurantRow = Omit<Restaurant, 'areas' | 'tables' | 'services'>;

export class RestaurantsRepository {
  constructor(private readonly db: Database) {}

  list(): Restaurant[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, timezone, opens_min AS opensMin, closes_min AS closesMin
         FROM restaurants ORDER BY id`,
      )
      .all() as unknown as RestaurantRow[];
    return rows.map((row) => this.withDetails(row));
  }

  get(id: number): Restaurant {
    const row = this.db
      .prepare(
        `SELECT id, name, timezone, opens_min AS opensMin, closes_min AS closesMin
         FROM restaurants WHERE id = ?`,
      )
      .get(id) as RestaurantRow | undefined;
    if (!row) throw notFound('Restaurant');
    return this.withDetails(row);
  }

  getByTable(tableId: number): Restaurant {
    const row = this.db
      .prepare('SELECT restaurant_id AS id FROM dining_tables WHERE id = ?')
      .get(tableId) as { id: number } | undefined;
    if (!row) throw notFound('Table');
    return this.get(row.id);
  }

  private withDetails(row: RestaurantRow): Restaurant {
    return {
      ...row,
      areas: this.db
        .prepare(
          `SELECT id, name, fee_cents AS feeCents FROM areas WHERE restaurant_id = ? ORDER BY id`,
        )
        .all(row.id) as unknown as Area[],
      tables: this.db
        .prepare(
          `SELECT id, name, seats, area_id AS areaId
           FROM dining_tables WHERE restaurant_id = ? ORDER BY id`,
        )
        .all(row.id) as unknown as DiningTable[],
      services: this.db
        .prepare(
          `SELECT id, name, price_cents AS priceCents, max_concurrent AS maxConcurrent
           FROM services WHERE restaurant_id = ? ORDER BY id`,
        )
        .all(row.id) as unknown as Service[],
    };
  }
}
