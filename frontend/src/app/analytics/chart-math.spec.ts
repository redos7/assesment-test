import { addDays } from '../core/time';
import { DayTotals, lastDays, niceTicks, percentChange, toColumns } from './chart-math';

const days = (count: number): DayTotals[] =>
  Array.from({ length: count }, (_, i) => ({
    date: addDays('2026-01-01', i),
    reservations: 2,
    completed: 1,
    cancelled: 0,
    noShows: 0,
    guestsServed: 2,
    revenueCents: 100,
  }));

describe('chart maths', () => {
  it('picks round axis steps that cover the highest value', () => {
    expect(niceTicks(15_700)).toEqual([0, 5000, 10000, 15000, 20000]);
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(0)).toEqual([0, 1]);
  });

  it('shows days up to three months and whole weeks beyond, without losing any day', () => {
    expect(toColumns(days(30), (d) => d.reservations)).toHaveLength(30);
    const weeks = toColumns(days(100), (d) => d.reservations);
    expect(weeks).toHaveLength(15);
    expect(weeks.reduce((sum, week) => sum + week.value, 0)).toBe(200);
    expect(weeks[0].title).toBe('1 Jan – 7 Jan');
  });

  it('compares with the previous period only when there is one', () => {
    expect(percentChange(110, 100)).toBe(10);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(5, 0)).toBeNull();
  });

  it('counts today as one of the last days', () => {
    expect(lastDays('2026-03-01', 7)).toEqual({ from: '2026-02-23', to: '2026-03-01' });
  });
});
