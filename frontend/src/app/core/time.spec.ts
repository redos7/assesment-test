import {
  addDays,
  atMinutes,
  currentServiceDate,
  defaultStart,
  formatDuration,
  localNow,
  minutesInto,
} from './time';

const lateBar = { opensMin: 17 * 60, closesMin: 25 * 60 };

describe('time', () => {
  it('moves between dates and minutes, across midnight and year ends', () => {
    expect(atMinutes('2026-12-31', 24 * 60 + 30)).toBe('2027-01-01T00:30');
    expect(minutesInto('2026-12-31', '2027-01-01T00:30')).toBe(24 * 60 + 30);
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('is not affected by daylight saving changes', () => {
    expect(minutesInto('2026-03-29', '2026-03-29T04:00')).toBe(240);
  });

  it('keeps last night’s service open until closing time', () => {
    expect(currentServiceDate('2026-06-11T00:59', lateBar)).toBe('2026-06-10');
    expect(currentServiceDate('2026-06-11T01:00', lateBar)).toBe('2026-06-11');
  });

  it('suggests the next slot today and early evening on other days', () => {
    expect(defaultStart('2026-06-10', '2026-06-10T18:07', lateBar)).toBe(18 * 60 + 15);
    expect(defaultStart('2026-06-10', '2026-06-10T09:00', lateBar)).toBe(17 * 60);
    expect(defaultStart('2026-06-10', '2026-06-11T00:50', lateBar)).toBe(24 * 60 + 30);
    expect(defaultStart('2026-06-12', '2026-06-10T18:07', lateBar)).toBe(19 * 60);
  });

  it('reads the clock where the restaurant is', () => {
    expect(localNow('Asia/Jerusalem', new Date('2026-06-10T22:30:00Z'))).toBe('2026-06-11T01:30');
  });

  it('writes durations the way people say them', () => {
    expect([30, 60, 90].map(formatDuration)).toEqual(['30 min', '1 h', '1 h 30 min']);
  });
});
