import type { HeldPrices } from '../../../shared/workshop.js';
import { formatAmount } from '../../lib/money.js';

/** One copy's price as a row or a tile prints it: empty until prices are read, and for what nobody prices. */
export function priceOfRow(row: { marketHashName: string | null }, prices: HeldPrices | null): string {
  const cents = row.marketHashName === null ? undefined : prices?.names[row.marketHashName];
  return cents === undefined ? '' : formatAmount(cents, prices!.base);
}
