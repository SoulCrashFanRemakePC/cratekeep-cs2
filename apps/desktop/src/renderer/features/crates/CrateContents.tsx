import React, { useMemo, useState } from 'react';
import type { Crate, CrateItem } from '../../../shared/workshop.js';
import { Button, Check, IconButton, Notice, SearchInput, Select, Spinner, Thumbnail } from '../../components/ui.js';
import { formatFloat } from '../../lib/format.js';
import { plural } from '../../lib/labels.js';
import { formatAmount } from '../../lib/money.js';
import { INVENTORY_SURFACES, failureText, useRead, workshop } from '../../lib/workshop.js';
import { useWorkRefresh } from '../work/WorkIndicator.js';

type Sort = 'value' | 'name' | 'float' | 'count';
const STEP = 40;

/**
 * Everything in an opened crate, and the way out of it: tick what is wanted, say how many of a stack,
 * press once. The bar at the foot says what is picked, what it is worth and whether it fits.
 */
export function CrateContents({ crate, onOpenItem, onMessage }: {
  crate: Crate;
  onOpenItem: (name: string) => void;
  onMessage: (message: { tone: 'success' | 'error'; text: string }) => void;
}): React.JSX.Element {
  const read = useRead(`crate:${crate.accountId}:${crate.casketId}`, () => workshop.crateContents(crate.accountId, crate.casketId), [...INVENTORY_SURFACES, 'market']);
  const refreshWork = useWorkRefresh();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('value');
  const [count, setCount] = useState(STEP);
  const [picks, setPicks] = useState<ReadonlyMap<string, number>>(new Map());
  const [busy, setBusy] = useState(false);

  const answer = read.value;
  const items = answer?.items ?? [];
  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const worth = (item: CrateItem): number => (item.unitCents ?? -1) * Math.max(1, item.quantity + item.moving);
    const order: Record<Sort, (left: CrateItem, right: CrateItem) => number> = {
      value: (left, right) => worth(right) - worth(left), name: () => 0,
      float: (left, right) => (left.float ?? 2) - (right.float ?? 2), count: (left, right) => right.quantity - left.quantity
    };
    return items.filter((item) => words.every((word) => item.name.toLowerCase().includes(word)))
      .sort((left, right) => order[sort](left, right) || left.name.localeCompare(right.name) || (left.float ?? 0) - (right.float ?? 0));
  }, [items, search, sort]);

  // What was picked and has since left is no longer picked, and a stack that shrank takes the pick down with it.
  const byKey = useMemo(() => new Map(items.map((item) => [item.key, item])), [items]);
  const picked = [...picks].flatMap(([key, wanted]) => { const item = byKey.get(key); const quantity = Math.min(wanted, item?.quantity ?? 0); return item && quantity > 0 ? [{ item, quantity }] : []; });
  const quantity = picked.reduce((sum, pick) => sum + pick.quantity, 0);
  const worth = picked.reduce((sum, pick) => sum + (pick.item.unitCents ?? 0) * pick.quantity, 0);
  const room = answer?.room ?? 0;
  const left = room - quantity;

  const pick = (item: CrateItem, next: number): void => setPicks((current) => {
    const out = new Map(current);
    if (next <= 0) out.delete(item.key); else out.set(item.key, Math.min(item.quantity, Math.floor(next)));
    return out;
  });
  const pickShown = (): void => setPicks((current) => {
    const out = new Map(current);
    let space = left;
    // As many as fit, from the top of the list down, and never more: a pick that cannot be sent helps nobody.
    for (const item of shown) {
      const have = Math.min(out.get(item.key) ?? 0, item.quantity);
      const more = Math.min(item.quantity - have, Math.max(0, space));
      if (more > 0) { out.set(item.key, have + more); space -= more; }
    }
    return out;
  });
  const takeOut = async (): Promise<void> => {
    setBusy(true);
    try {
      const outcome = await workshop.takeOut(crate.accountId, crate.casketId, picked.map((entry) => ({ key: entry.item.key, quantity: entry.quantity })));
      setPicks(new Map());
      onMessage({ tone: 'success', text: `Taking ${plural(outcome.quantity, 'item')} out of ${crate.label}.` });
      refreshWork();
      read.reload();
    } catch (failure) {
      onMessage({ tone: 'error', text: failureText(failure) });
    } finally {
      setBusy(false);
    }
  };

  if (read.error) return <Notice tone="error" role="alert">{read.error}</Notice>;
  if (answer === null) return <div className="ck-contents-wait"><Spinner size={16} label="Opening the crate" /></div>;
  if (items.length === 0) return <p className="ck-quiet">{crate.count === 0 ? 'Empty.' : 'Its contents have not been read yet. Press Read again.'}</p>;
  const everything = shown.length > 0 && shown.every((item) => (picks.get(item.key) ?? 0) >= item.quantity);
  return (
    <div className="ck-contents">
      <div className="ck-contents-bar">
        <SearchInput label={`Search ${crate.label}`} placeholder="Search this crate" width={230} value={search} onChange={(next) => { setSearch(next); setCount(STEP); }} />
        <Select label="Order" value={sort} onChange={(next) => setSort(next as Sort)}>
          <option value="value">Most valuable first</option><option value="name">By name</option><option value="count">Most of first</option><option value="float">Lowest float first</option>
        </Select>
        {everything && quantity > 0 ? <Button size="sm" onClick={() => setPicks(new Map())}>Pick none</Button>
          : <Button size="sm" disabled={shown.length === 0 || left <= 0} onClick={pickShown}>{search.trim() === '' ? 'Pick all' : 'Pick all of these'}</Button>}
      </div>
      {shown.length === 0 ? <p className="ck-quiet">Nothing in this crate by that name.</p> : (
        <ul className="ck-contents-list" aria-label={`In ${crate.label}`}>
          {shown.slice(0, count).map((item) => {
            const chosen = Math.min(picks.get(item.key) ?? 0, item.quantity);
            const press = (): void => pick(item, chosen > 0 ? 0 : Math.max(1, Math.min(item.quantity, left)));
            return (
              <li key={item.key} data-picked={chosen > 0 || undefined}>
                <Check label={`Pick ${item.name}`} checked={chosen > 0} disabled={item.quantity === 0} onChange={press} />
                <button type="button" className="ck-contents-item" tabIndex={-1} disabled={item.quantity === 0} onClick={press}>
                  <span className="ck-item-art" style={item.rarity ? { borderColor: item.rarity.colour } : undefined}><Thumbnail url={item.imageUrl} name={item.name} size={36} /></span>
                  <span className="grow">
                    <span className="ck-contents-name ellipsis">{item.name}</span>
                    <span className="ck-quiet num">
                      {[item.float !== null ? formatFloat(item.float) : null, item.unitCents !== null ? `${formatAmount(item.unitCents, answer.base)}${item.float === null ? ' each' : ''}` : 'no price',
                        item.moving > 0 ? `${item.moving.toLocaleString()} on the way out` : null].filter(Boolean).join(', ')}
                    </span>
                  </span>
                </button>
                {item.float === null ? (
                  chosen > 0 ? (
                    <HowMany key={`${item.key}:count`} name={item.name} chosen={chosen} most={item.quantity} onChange={(next) => pick(item, next)} />
                  ) : <span className="ck-contents-count num">{item.quantity.toLocaleString()}</span>
                ) : null}
                {item.marketHashName !== null ? <IconButton icon="arrow-up-right" size="sm" label={`Open ${item.name}`} onClick={() => onOpenItem(item.marketHashName!)} /> : null}
              </li>
            );
          })}
        </ul>
      )}
      {shown.length > count ? <Button size="sm" variant="ghost" onClick={() => setCount(count + STEP * 2)}>Show {Math.min(STEP * 2, shown.length - count)} more of {(shown.length - count).toLocaleString()}</Button> : null}
      <div className="ck-contents-foot" data-active={quantity > 0 || undefined}>
        <span className="grow" role="status">
          {quantity === 0 ? (room > 0 ? `Pick what to take out. The inventory has room for ${room.toLocaleString()} more.` : 'The inventory is full, so nothing can come out until something leaves it.')
            : <><strong className="num">{plural(quantity, 'item')}</strong>{worth > 0 ? <> worth <strong className="num">{formatAmount(worth, answer.base)}</strong></> : null}
              {left < 0 ? <span data-sign="down">, {(-left).toLocaleString()} more than the inventory has room for</span> : left === 0 ? ', which fills the inventory' : `, leaving room for ${left.toLocaleString()}`}</>}
        </span>
        {quantity > 0 ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPicks(new Map())}>Clear</Button> : null}
        <Button size="sm" variant="primary" icon="upload" loading={busy} disabled={quantity === 0 || left < 0} onClick={() => void takeOut()}>{quantity === 0 ? 'Take out' : `Take out ${plural(quantity, 'item')}`}</Button>
      </div>
    </div>
  );
}

/** How many of a stack. What is typed is kept as typed until the box is left, so clearing it to type a new number does not unpick the row. */
function HowMany({ name, chosen, most, onChange }: { name: string; chosen: number; most: number; onChange: (next: number) => void }): React.JSX.Element {
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="ck-contents-count num">
      <input className="input input-sm" type="number" min={1} max={most} value={text ?? chosen} aria-label={`How many ${name}`}
        onFocus={(event) => event.target.select()} onBlur={() => setText(null)}
        onChange={(event) => { const typed = event.target.value; setText(typed); const next = Number(typed); if (Number.isInteger(next) && next >= 1) onChange(next); }} />
      of {most.toLocaleString()}
    </label>
  );
}
