import { Pipe, PipeTransform } from '@angular/core';

/** The one place that decides the currency. Amounts are integer cents everywhere else. */
const CURRENCY = 'USD';

const whole = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: CURRENCY,
  maximumFractionDigits: 0,
});
const exact = new Intl.NumberFormat('en-US', { style: 'currency', currency: CURRENCY });

export const currencySymbol = whole.formatToParts(0).find((p) => p.type === 'currency')!.value;

/** Shows cents only when there are any. */
export function formatMoney(cents: number): string {
  return (cents % 100 === 0 ? whole : exact).format(cents / 100);
}

/** For totals and axes, where cents are noise. */
export function formatMoneyRounded(cents: number): string {
  return whole.format(Math.round(cents / 100));
}

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(cents: number, style?: 'rounded'): string {
    return style === 'rounded' ? formatMoneyRounded(cents) : formatMoney(cents);
  }
}
