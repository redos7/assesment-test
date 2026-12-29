/**
 * Reservation times are wall-clock times at the restaurant, as `YYYY-MM-DDTHH:mm` text. They are
 * never converted to the browser's timezone, so all arithmetic here treats them as if they were UTC.
 */
import { Restaurant } from './models';

export const SLOT = 15;
export const MIN_DURATION = 30;
export const MAX_DURATION = 6 * 60;

export type OpeningHours = Pick<Restaurant, 'opensMin' | 'closesMin'>;

const toEpochMinutes = (local: string) => Date.parse(`${local}:00Z`) / 60_000;

/** The wall-clock time `minutes` after midnight of `date`; may land on the next day. */
export function atMinutes(date: string, minutes: number): string {
  return new Date((toEpochMinutes(`${date}T00:00`) + minutes) * 60_000).toISOString().slice(0, 16);
}

/** Minutes between midnight of `date` and `local`; above 1440 for times after midnight. */
export function minutesInto(date: string, local: string): number {
  return toEpochMinutes(local) - toEpochMinutes(`${date}T00:00`);
}

export function addDays(date: string, days: number): string {
  return atMinutes(date, days * 1440).slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return (toEpochMinutes(`${to}T00:00`) - toEpochMinutes(`${from}T00:00`)) / 1440;
}

export function timeOf(local: string): string {
  return local.slice(11, 16);
}

export function formatClock(minutes: number): string {
  return timeOf(atMinutes('2000-01-01', minutes));
}

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(' ');
}

const formatters = {
  long: { weekday: 'long', day: 'numeric', month: 'long' },
  medium: { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
  short: { day: 'numeric', month: 'short' },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

export function formatDate(date: string, style: keyof typeof formatters): string {
  return new Intl.DateTimeFormat('en-GB', { ...formatters[style], timeZone: 'UTC' }).format(
    new Date(`${date}T00:00Z`),
  );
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

/** The business day running at `now`: before closing time at 01:00 it is still last night. */
export function currentServiceDate(now: string, hours: OpeningHours): string {
  const yesterday = addDays(now.slice(0, 10), -1);
  return now < atMinutes(yesterday, hours.closesMin) ? yesterday : now.slice(0, 10);
}

/** A sensible start for a new booking: the next free slot today, or early evening on other days. */
export function defaultStart(date: string, now: string, hours: OpeningHours): number {
  const latest = hours.closesMin - MIN_DURATION;
  const wanted =
    date === currentServiceDate(now, hours)
      ? Math.ceil(minutesInto(date, now) / SLOT) * SLOT
      : 19 * 60;
  return Math.min(Math.max(wanted, hours.opensMin), latest);
}
