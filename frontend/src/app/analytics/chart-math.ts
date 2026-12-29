import { Totals } from '../core/models';
import { addDays, formatDate } from '../core/time';

export type DayTotals = { date: string } & Totals;

export interface ColumnPoint {
  /** Short text for the axis. */
  label: string;
  /** Full text for the tooltip and the table. */
  title: string;
  value: number;
}

/** Above this many days, single-day columns get too thin to read and hover. */
const MAX_DAILY_COLUMNS = 92;

export function toColumns(days: DayTotals[], valueOf: (day: Totals) => number): ColumnPoint[] {
  if (days.length <= MAX_DAILY_COLUMNS) {
    return days.map((day) => ({
      label: formatDate(day.date, 'short'),
      title: formatDate(day.date, 'medium'),
      value: valueOf(day),
    }));
  }
  const weeks: ColumnPoint[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const week = days.slice(i, i + 7);
    const from = formatDate(week[0].date, 'short');
    const to = formatDate(week[week.length - 1].date, 'short');
    weeks.push({
      label: from,
      title: from === to ? from : `${from} – ${to}`,
      value: week.reduce((sum, day) => sum + valueOf(day), 0),
    });
  }
  return weeks;
}

/** Round axis steps (1, 2 or 5 times a power of ten) that cover `max`. */
export function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(
    1,
    [1, 2, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rough)!,
  );
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

/** Relative change against the previous period, or null when there is nothing to compare with. */
export function percentChange(current: number, previous: number): number | null {
  return previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
}

export function lastDays(today: string, days: number): { from: string; to: string } {
  return { from: addDays(today, 1 - days), to: today };
}
