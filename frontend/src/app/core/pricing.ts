import { Reservation, Restaurant } from './models';

export interface PriceLine {
  label: string;
  cents: number;
}

/**
 * Prices the extras of a booking that is being edited. Mirrors the server: whatever was already
 * agreed keeps its price, and only new choices use the current price list.
 */
export function priceExtras(
  restaurant: Restaurant,
  choice: { tableId: number | null; serviceIds: number[] },
  before?: Reservation,
): PriceLine[] {
  const areaOf = (tableId: number | null | undefined) =>
    restaurant.areas.find((a) => a.id === restaurant.tables.find((t) => t.id === tableId)?.areaId);
  const area = areaOf(choice.tableId);
  const areaFee =
    before && areaOf(before.tableId) === area ? before.areaFeeCents : (area?.feeCents ?? 0);

  return [
    ...(area && areaFee > 0 ? [{ label: area.name, cents: areaFee }] : []),
    ...restaurant.services
      .filter((s) => choice.serviceIds.includes(s.id))
      .map((s) => ({
        label: s.name,
        cents: before?.services.find((b) => b.id === s.id)?.priceCents ?? s.priceCents,
      })),
  ];
}
