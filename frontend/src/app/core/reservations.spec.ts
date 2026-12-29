import { reservation, restaurant } from '../testing';
import { priceExtras } from './pricing';
import { attention, guestsOverTime, summarizeDay } from './reservations';

describe('attention', () => {
  it('flags guests who are 15 minutes late', () => {
    expect(attention(reservation(), '2026-06-10T19:14')).toBeNull();
    expect(attention(reservation(), '2026-06-10T19:15')).toBe('late');
  });

  it('flags seated guests who stay past their slot', () => {
    const seated = reservation({ status: 'seated' });
    expect(attention(seated, '2026-06-10T20:29')).toBeNull();
    expect(attention(seated, '2026-06-10T20:30')).toBe('overtime');
  });

  it('leaves finished reservations alone', () => {
    expect(attention(reservation({ status: 'completed' }), '2026-06-11T12:00')).toBeNull();
  });
});

describe('day figures', () => {
  const day = [
    reservation(),
    reservation({
      id: 2,
      tableId: 2,
      partySize: 5,
      status: 'seated',
      startsAt: '2026-06-10T18:00',
    }),
    reservation({ id: 3, partySize: 2, status: 'cancelled' }),
    reservation({ id: 4, partySize: 2, status: 'no_show' }),
  ];

  it('counts only parties that hold a table', () => {
    expect(summarizeDay(day)).toEqual({
      reservations: 2,
      guests: 7,
      seated: 1,
      toCome: 1,
      lost: 2,
    });
  });

  it('adds up the guests in the room at each moment', () => {
    const load = guestsOverTime(day, '2026-06-10', 17 * 60 + 30, 21 * 60, 30);
    expect(load.map((point) => point.guests)).toEqual([0, 5, 5, 7, 7, 7, 0]);
  });
});

describe('priceExtras', () => {
  it('adds the area fee and the chosen services', () => {
    expect(priceExtras(restaurant, { tableId: 2, serviceIds: [1, 2] })).toEqual([
      { label: 'Terrace', cents: 1500 },
      { label: 'Flowers', cents: 3000 },
      { label: 'Magician', cents: 15000 },
    ]);
    expect(priceExtras(restaurant, { tableId: null, serviceIds: [] })).toEqual([]);
  });

  it('keeps agreed prices when editing, unless the party moves to another area', () => {
    const before = reservation({
      tableId: 2,
      areaFeeCents: 1000,
      services: [{ id: 1, name: 'Flowers', priceCents: 2000 }],
    });
    const cents = (tableId: number) =>
      priceExtras(restaurant, { tableId, serviceIds: [1, 2] }, before).map((line) => line.cents);
    expect(cents(2)).toEqual([1000, 2000, 15000]);
    expect(cents(1)).toEqual([2000, 15000]);
  });
});
