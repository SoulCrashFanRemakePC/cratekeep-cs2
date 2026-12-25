import React, { useMemo } from 'react';
import { Button } from './ui.js';
import { OrderBookLine } from './OrderBookLine.js';
import { FloatPriceLine } from './FloatPriceLine.js';
import { bookKey, useOrderBooks } from '../lib/order-books.js';

/**
 * The market one item is priced against, in an inspector: Steam's book for its market name, its
 * float price on CSFloat's curve when it has a float, and the way to its Items page.
 *
 * Shared by the item inspector and the listing inspector, because a listing is the same item seen
 * from the market's side and the two should read the same. The book is read live while it is on
 * screen — one `item.watch` with the account, so a wallet the anonymous book is not priced for sees
 * its own (plan D17) — and for no other item. To read, not to press: a price is typed in the listing
 * workspace, from the book on its row.
 */
export function InspectorMarket({ accountId, marketHashName, paintWear, onOpenItem }: {
  accountId: string;
  /** The Steam market name. A listing on CSFloat is sold under it too. */
  marketHashName: string;
  paintWear: number | null | undefined;
  /** Opens the Items page for the name. Absent for an item no market sells, which has no page. */
  onOpenItem?: ((name: string) => void) | undefined;
}): React.JSX.Element {
  const keys = useMemo(() => [{ accountId, name: marketHashName }], [accountId, marketHashName]);
  const books = useOrderBooks(keys, true);
  return (
    <div className="inspector-book" data-testid="inspector-book">
      <OrderBookLine quote={books.get(bookKey(accountId, marketHashName))} />
      {paintWear !== null && paintWear !== undefined ? <FloatPriceLine name={marketHashName} float={paintWear} /> : null}
      {onOpenItem ? (
        <Button size="sm" variant="ghost" icon="trending-up" data-testid="open-item-page" onClick={() => onOpenItem(marketHashName)}>
          Item page
        </Button>
      ) : null}
    </div>
  );
}
