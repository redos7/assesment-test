/**
 * Reservation times are wall-clock times at the restaurant, stored as `YYYY-MM-DDTHH:mm`.
 * A table booked for 19:00 is booked for 19:00 on the restaurant's clock, whatever timezone the
 * server or the employee's browser is in. The format sorts and compares correctly as plain text.
 */

const DAY = 24 * 60;

export const SLOT_MINUTES = 15;
export const MIN_DURATION_MINUTES = 30;
export const MAX_DURATION_MINUTES = 6 * 60;

export interface OpeningHours {
  /** Minutes after midnight of the service date. */
  opensMin: number;
  /** Minutes after midnight of the service date; above 1440 when closing after midnight. */
  closesMin: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Minutes since the epoch, reading the wall-clock value as if it were UTC. */
export function toMinutes(local: string): number {
  return Date.parse(`${local}:00Z`) / 60_000;
}

export function fromMinutes(minutes: number): string {
  return new Date(minutes * 60_000).toISOString().slice(0, 16);
}

export function addMinutes(local: string, minutes: number): string {
  return fromMinutes(toMinutes(local) + minutes);
}

export function addDays(date: string, days: number): string {
  return addMinutes(`${date}T00:00`, days * DAY).slice(0, 10);
}

/** Inclusive number of days between two dates. */
export function daysInRange(from: string, to: string): number {
  return (toMinutes(`${to}T00:00`) - toMinutes(`${from}T00:00`)) / DAY + 1;
}

export function ceilToSlot(local: string): string {
  return fromMinutes(Math.ceil(toMinutes(local) / SLOT_MINUTES) * SLOT_MINUTES);
}

/** The wall-clock time in `timeZone` at the given instant. */
export function localNow(timeZone: string, instant: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  return `${parts['year']}-${parts['month']}-${parts['day']}T${parts['hour']}:${parts['minute']}`;
}

export function serviceWindow(date: string, hours: OpeningHours): { from: string; to: string } {
  const midnight = `${date}T00:00`;
  return {
    from: addMinutes(midnight, hours.opensMin),
    to: addMinutes(midnight, hours.closesMin),
  };
}

/**
 * The business day a booking belongs to, or null when it does not fit inside opening hours.
 * A 00:15 booking at a restaurant that closes at 01:00 belongs to the previous day's service.
 */
export function serviceDateFor(
  startsAt: string,
  endsAt: string,
  hours: OpeningHours,
): string | null {
  const calendarDate = startsAt.slice(0, 10);
  for (const date of [calendarDate, addDays(calendarDate, -1)]) {
    const window = serviceWindow(date, hours);
    if (startsAt >= window.from && endsAt <= window.to) return date;
  }
  return null;
}

/** The business day that is running (or about to run) at `now`. */
export function currentServiceDate(now: string, hours: OpeningHours): string {
  const yesterday = addDays(now.slice(0, 10), -1);
  return now < serviceWindow(yesterday, hours).to ? yesterday : now.slice(0, 10);
}

export function formatMinutes(minutes: number): string {
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
}
