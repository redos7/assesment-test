import { Reservation, Status } from './models';
import { atMinutes } from './time';

export const statusLabels: Record<Status, string> = {
  booked: 'Booked',
  seated: 'Seated',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};

/** Cancelled and no-show reservations give their table back. */
export function holdsTable({ status }: Pick<Reservation, 'status'>): boolean {
  return status !== 'cancelled' && status !== 'no_show';
}

const LATE_AFTER_MIN = 15;

/** Parties the host should do something about right now. */
export function attention(
  r: Pick<Reservation, 'status' | 'startsAt' | 'endsAt'>,
  now: string,
): 'late' | 'overtime' | null {
  if (r.status === 'seated' && r.endsAt <= now) return 'overtime';
  if (r.status === 'booked') {
    const lateFrom = atMinutes(
      r.startsAt.slice(0, 10),
      Number(r.startsAt.slice(11, 13)) * 60 + Number(r.startsAt.slice(14, 16)) + LATE_AFTER_MIN,
    );
    if (lateFrom <= now) return 'late';
  }
  return null;
}

/** Parties that are at their table, or should be by now. */
export function isCurrent(
  r: Pick<Reservation, 'status' | 'startsAt' | 'endsAt'>,
  now: string,
): boolean {
  return r.status === 'seated' || (r.status === 'booked' && r.startsAt <= now && r.endsAt > now);
}

export function guests(count: number): string {
  return count === 1 ? '1 guest' : `${count} guests`;
}

export interface DaySummary {
  reservations: number;
  guests: number;
  seated: number;
  toCome: number;
  lost: number;
}

export function summarizeDay(reservations: Reservation[]): DaySummary {
  const active = reservations.filter(holdsTable);
  return {
    reservations: active.length,
    guests: active.reduce((sum, r) => sum + r.partySize, 0),
    seated: active.filter((r) => r.status === 'seated').length,
    toCome: active.filter((r) => r.status === 'booked').length,
    lost: reservations.length - active.length,
  };
}

/** How many guests are in the room at the start of each step between opening and closing. */
export function guestsOverTime(
  reservations: Reservation[],
  date: string,
  opensMin: number,
  closesMin: number,
  step: number,
): { minutes: number; guests: number }[] {
  const active = reservations.filter(holdsTable);
  const result: { minutes: number; guests: number }[] = [];
  for (let minutes = opensMin; minutes < closesMin; minutes += step) {
    const at = atMinutes(date, minutes);
    result.push({
      minutes,
      guests: active
        .filter((r) => r.startsAt <= at && r.endsAt > at)
        .reduce((sum, r) => sum + r.partySize, 0),
    });
  }
  return result;
}
