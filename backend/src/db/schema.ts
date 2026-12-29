/**
 * Amounts are integer cents. Times are restaurant wall-clock text (see lib/time.ts).
 *
 * The two triggers are the last line of defence against double booking: the service layer checks
 * first so it can return a helpful message, and the database refuses the write if that check is
 * ever bypassed.
 */
const overlaps = `
  SELECT 1 FROM reservations r
  WHERE r.table_id = NEW.table_id
    AND r.id IS NOT NEW.id
    AND r.status NOT IN ('cancelled', 'no_show')
    AND r.starts_at < NEW.ends_at
    AND r.ends_at > NEW.starts_at`;

export const schema = `
CREATE TABLE IF NOT EXISTS restaurants (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  timezone    TEXT NOT NULL,
  opens_min   INTEGER NOT NULL CHECK (opens_min BETWEEN 0 AND 1439),
  closes_min  INTEGER NOT NULL CHECK (closes_min > opens_min AND closes_min - opens_min <= 1440)
) STRICT;

CREATE TABLE IF NOT EXISTS areas (
  id             INTEGER PRIMARY KEY,
  restaurant_id  INTEGER NOT NULL REFERENCES restaurants(id),
  name           TEXT NOT NULL,
  fee_cents      INTEGER NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  UNIQUE (restaurant_id, name)
) STRICT;

CREATE TABLE IF NOT EXISTS dining_tables (
  id             INTEGER PRIMARY KEY,
  restaurant_id  INTEGER NOT NULL REFERENCES restaurants(id),
  area_id        INTEGER NOT NULL REFERENCES areas(id),
  name           TEXT NOT NULL,
  seats          INTEGER NOT NULL CHECK (seats > 0),
  UNIQUE (restaurant_id, name)
) STRICT;

CREATE TABLE IF NOT EXISTS services (
  id              INTEGER PRIMARY KEY,
  restaurant_id   INTEGER NOT NULL REFERENCES restaurants(id),
  name            TEXT NOT NULL,
  price_cents     INTEGER NOT NULL CHECK (price_cents >= 0),
  max_concurrent  INTEGER CHECK (max_concurrent > 0),
  UNIQUE (restaurant_id, name)
) STRICT;

CREATE TABLE IF NOT EXISTS reservations (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  restaurant_id   INTEGER NOT NULL REFERENCES restaurants(id),
  table_id        INTEGER NOT NULL REFERENCES dining_tables(id),
  service_date    TEXT NOT NULL,
  starts_at       TEXT NOT NULL,
  ends_at         TEXT NOT NULL CHECK (ends_at > starts_at),
  guest_name      TEXT NOT NULL,
  guest_phone     TEXT NOT NULL DEFAULT '',
  party_size      INTEGER NOT NULL CHECK (party_size > 0),
  notes           TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'booked'
                  CHECK (status IN ('booked', 'seated', 'completed', 'cancelled', 'no_show')),
  area_fee_cents  INTEGER NOT NULL DEFAULT 0 CHECK (area_fee_cents >= 0),
  bill_cents      INTEGER CHECK (bill_cents >= 0),
  version         INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  CHECK ((status = 'completed') = (bill_cents IS NOT NULL))
) STRICT;

CREATE INDEX IF NOT EXISTS reservations_by_day   ON reservations (restaurant_id, service_date);
CREATE INDEX IF NOT EXISTS reservations_by_date  ON reservations (service_date);
CREATE INDEX IF NOT EXISTS reservations_by_table ON reservations (table_id, starts_at);

-- price_cents is a snapshot, so later price changes never rewrite past revenue.
CREATE TABLE IF NOT EXISTS reservation_services (
  reservation_id  INTEGER NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  service_id      INTEGER NOT NULL REFERENCES services(id),
  price_cents     INTEGER NOT NULL CHECK (price_cents >= 0),
  PRIMARY KEY (reservation_id, service_id)
) STRICT, WITHOUT ROWID;

CREATE TRIGGER IF NOT EXISTS no_double_booking_insert
BEFORE INSERT ON reservations
WHEN NEW.status NOT IN ('cancelled', 'no_show')
BEGIN
  SELECT RAISE(ABORT, 'TABLE_TAKEN') WHERE EXISTS (${overlaps});
END;

CREATE TRIGGER IF NOT EXISTS no_double_booking_update
BEFORE UPDATE OF table_id, starts_at, ends_at, status ON reservations
WHEN NEW.status NOT IN ('cancelled', 'no_show')
BEGIN
  SELECT RAISE(ABORT, 'TABLE_TAKEN') WHERE EXISTS (${overlaps});
END;

-- What a reservation is worth: extras are known when booking, revenue only once it is completed.
CREATE VIEW IF NOT EXISTS reservation_totals AS
SELECT
  r.id,
  r.area_fee_cents + COALESCE(SUM(rs.price_cents), 0) AS extras_cents,
  CASE WHEN r.status = 'completed'
       THEN r.bill_cents + r.area_fee_cents + COALESCE(SUM(rs.price_cents), 0)
       ELSE 0 END AS revenue_cents
FROM reservations r
LEFT JOIN reservation_services rs ON rs.reservation_id = r.id
GROUP BY r.id;
`;
