import React, { useMemo, useState } from 'react';
import type { ProfitAnswer, ProfitItem, ProfitMonth } from '../../../shared/workshop.js';
import { PageHeader } from '../../components/PageHeader.js';
import { Button, Empty, Field, IconButton, Modal, Notice, SearchInput, Spinner, Thumbnail } from '../../components/ui.js';
import { parseMoney, plural } from '../../lib/labels.js';
import { formatAmount } from '../../lib/money.js';
import { formatDate } from '../../lib/time.js';
import { INVENTORY_SURFACES, failureText, useRead, workshop } from '../../lib/workshop.js';

type Sort = 'name' | 'realised' | 'unrealised' | 'held' | 'spent';

/**
 * What was made and what was lost. Purchases and sales come from Steam's market history and CSFloat,
 * and what was paid anywhere else is typed in; the two are matched first bought, first sold. Anything
 * whose cost nobody knows is left out of the profit and said to be.
 */
export function ProfitView({ accountIds, onOpenItem }: { accountIds: readonly string[]; onOpenItem: (name: string) => void }): React.JSX.Element {
  const key = accountIds.join('\0');
  const read = useRead<ProfitAnswer>(`profit:${key}`, () => workshop.profit(accountIds), [...INVENTORY_SURFACES, 'steam-market-history', 'csfloat-trades', 'market']);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const answer = read.value;
  const save = (): void => {
    void workshop.export('profit', accountIds)
      .then((outcome) => { if (outcome.path) setMessage({ tone: 'success', text: `Saved ${plural(outcome.rows, 'row')} to ${outcome.path}` }); })
      .catch((failure: unknown) => setMessage({ tone: 'error', text: failureText(failure) }));
  };
  return (
    <div className="ck-page" data-testid="profit-page">
      <PageHeader actions={(
        <>
          <Button icon="download" disabled={!answer || answer.items.length === 0} onClick={save}>Save as CSV</Button>
          <Button icon="plus" onClick={() => setAdding(true)}>Add a purchase</Button>
        </>
      )} />
      {message ? <Notice tone={message.tone} role="status">{message.text}</Notice> : null}
      {read.error ? <Notice tone="error" role="alert">{read.error}</Notice> : null}
      {answer === null ? (read.loading ? <div className="ck-waiting"><Spinner size={18} label="Going through your history" /></div> : null)
        : answer.items.length === 0 ? (
          <Empty icon="receipt" title="No purchases or sales yet" hint="Steam's market history fills this in once an account is connected. What you paid elsewhere can be added by hand."
            action={<Button variant="primary" icon="plus" onClick={() => setAdding(true)}>Add a purchase</Button>} />
        ) : (
          <>
            <Totals answer={answer} />
            {answer.months.length > 1 ? <Months months={answer.months} base={answer.base} /> : null}
            <Items items={answer.items} base={answer.base} onOpen={onOpenItem} />
            {answer.lots.length > 0 ? (
              <section aria-labelledby="lots-title">
                <h2 className="ck-h2" id="lots-title">Purchases you added</h2>
                <ul className="ck-alerts" data-small>
                  {answer.lots.map((lot) => (
                    <li key={lot.id}>
                      <span className="grow">{lot.quantity.toLocaleString()} × {lot.name} at {formatAmount(lot.unitCents, lot.currency)}, {formatDate(lot.boughtAt)}{lot.note ? `. ${lot.note}` : ''}</span>
                      <IconButton icon="trash" size="sm" label={`Delete this purchase of ${lot.name}`} onClick={() => { void workshop.removeLot(lot.id).then(() => read.reload()).catch((failure: unknown) => setMessage({ tone: 'error', text: failureText(failure) })); }} />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
      {adding ? <AddPurchase base={answer?.base ?? 'USD'} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); read.reload(); }} /> : null}
    </div>
  );
}

const tone = (cents: number | null): 'up' | 'down' | undefined => (cents === null || cents === 0 ? undefined : cents > 0 ? 'up' : 'down');
const signed = (cents: number | null, base: string): string => (cents === null ? '' : `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${formatAmount(Math.abs(cents), base).replace(/ [A-Z]{3}$/, '')}`);

function Totals({ answer }: { answer: ProfitAnswer }): React.JSX.Element {
  const { totals, base } = answer;
  return (
    <section className="ck-profit" aria-label="In all">
      <p className="ck-profit-figure" data-sign={tone(totals.realisedCents)}>
        <span className="num">{signed(totals.realisedCents, base) || formatAmount(0, base)}</span>
        <span className="ck-profit-words">{totals.realisedCents < 0 ? 'lost' : 'made'} on what you have sold{answer.from ? `, since ${formatDate(answer.from)}` : ''}</span>
      </p>
      <p className="ck-lede">
        You spent {formatAmount(totals.spentCents, base)} and received {formatAmount(totals.receivedCents, base)} after fees.
        {totals.costedUnits > 0 ? <> The {plural(totals.costedUnits, 'item')} you still hold and paid for cost {formatAmount(totals.costBasisCents, base)} and {totals.costedUnits === 1 ? 'is' : 'are'} now <strong data-sign={tone(totals.unrealisedCents)}>{formatAmount(Math.abs(totals.unrealisedCents), base)} {totals.unrealisedCents < 0 ? 'down' : 'up'}</strong>.</> : null}
      </p>
      {!answer.history.whole ? (
        <p className="ck-quiet" role="status">
          {answer.history.read.toLocaleString()} market entries read so far{answer.history.remaining ? `, about ${answer.history.remaining.toLocaleString()} to go` : ''}. Older ones arrive a page every couple of minutes while the app is open, and these figures move as they do.
        </p>
      ) : null}
      {totals.unmatchedSold > 0 || totals.unpricedEvents > 0 ? (
        <p className="ck-quiet">
          {totals.unmatchedSold > 0 ? `${plural(totals.unmatchedSold, 'sale')} had no purchase on record, such as a drop or a trade, so ${totals.unmatchedSold === 1 ? 'it is' : 'they are'} counted as received and not as profit. Add what you paid to include ${totals.unmatchedSold === 1 ? 'it' : 'them'}. ` : ''}
          {totals.unpricedEvents > 0 ? `${plural(totals.unpricedEvents, 'entry', 'entries')} came without an amount and ${totals.unpricedEvents === 1 ? 'is' : 'are'} left out.` : ''}
        </p>
      ) : null}
    </section>
  );
}

const MONTH = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' });
const MONTH_LONG = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateOf = (month: string): Date => new Date(`${month}-01T00:00:00Z`);

/** Profit by month, up or down from one line. One measure and one axis; what was spent and received is a hover away and in the table. */
function Months({ months, base }: { months: readonly ProfitMonth[]; base: string }): React.JSX.Element {
  const [at, setAt] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const shown = months.slice(-24);
  const high = Math.max(0, ...shown.map((month) => month.realisedCents));
  const low = Math.min(0, ...shown.map((month) => month.realisedCents));
  const span = Math.max(1, high - low);
  const height = 150;
  const zero = (high / span) * height;
  const width = 100 / shown.length;
  const hovered = at === null ? null : shown[at] ?? null;
  return (
    <section aria-labelledby="months-title">
      <div className="ck-h2-row"><h2 className="ck-h2" id="months-title">Profit by month</h2><Button size="sm" variant="ghost" onClick={() => setAsTable(!asTable)}>{asTable ? 'Show as a chart' : 'Show as a table'}</Button></div>
      {asTable ? (
        <div className="ck-table-frame"><table className="ck-table" data-small>
          <thead><tr><th>Month</th><th>Spent</th><th>Received</th><th>Profit</th></tr></thead>
          <tbody>{[...shown].reverse().map((month) => (
            <tr key={month.month}><td>{MONTH_LONG.format(dateOf(month.month))}</td><td className="num">{formatAmount(month.spentCents, base)}</td><td className="num">{formatAmount(month.receivedCents, base)}</td><td className="num" data-sign={tone(month.realisedCents)}>{signed(month.realisedCents, base)}</td></tr>
          ))}</tbody>
        </table></div>
      ) : (
        <div className="ck-months" onMouseLeave={() => setAt(null)}>
          <div className="ck-months-plot" style={{ height }}>
            <span className="ck-months-zero" style={{ top: zero }} />
            {shown.map((month, index) => {
              const size = Math.max(month.realisedCents === 0 ? 0 : 2, (Math.abs(month.realisedCents) / span) * height);
              return (
                <button key={month.month} type="button" className="ck-months-hit" style={{ left: `${index * width}%`, width: `${width}%` }} onMouseEnter={() => setAt(index)} onFocus={() => setAt(index)} onBlur={() => setAt(null)}
                  aria-label={`${MONTH_LONG.format(dateOf(month.month))}: ${signed(month.realisedCents, base) || 'nothing'}`} data-on={at === index || undefined}>
                  <span className="ck-months-bar" data-sign={month.realisedCents < 0 ? 'down' : 'up'} style={{ height: size, top: month.realisedCents < 0 ? zero : zero - size }} />
                </button>
              );
            })}
            {hovered ? (
              <div className="ck-months-tip" style={{ left: `${Math.min(84, Math.max(16, (at! + 0.5) * width))}%` }} role="status">
                <strong>{MONTH_LONG.format(dateOf(hovered.month))}</strong>
                <span>Profit <b className="num">{signed(hovered.realisedCents, base) || formatAmount(0, base)}</b></span>
                <span>Received <b className="num">{formatAmount(hovered.receivedCents, base)}</b></span>
                <span>Spent <b className="num">{formatAmount(hovered.spentCents, base)}</b></span>
              </div>
            ) : null}
          </div>
          <div className="ck-months-axis" aria-hidden="true">{shown.map((month, index) => (
            <span key={month.month} style={{ width: `${width}%` }}>{shown.length <= 14 || index % 2 === 0 ? MONTH.format(dateOf(month.month)) : ''}{month.month.endsWith('-01') || index === 0 ? <i>{month.month.slice(0, 4)}</i> : null}</span>
          ))}</div>
        </div>
      )}
    </section>
  );
}

function Items({ items, base, onOpen }: { items: readonly ProfitItem[]; base: string; onOpen: (name: string) => void }): React.JSX.Element {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ by: Sort; up: boolean }>({ by: 'realised', up: false });
  const [count, setCount] = useState(50);
  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const figure: Record<Exclude<Sort, 'name'>, (item: ProfitItem) => number | null> = { realised: (item) => item.realisedCents, unrealised: (item) => item.unrealisedCents, held: (item) => item.held, spent: (item) => item.spentCents };
    return items.filter((item) => words.every((word) => item.name.toLowerCase().includes(word))).sort((left, right) => {
      if (sort.by === 'name') return left.name.localeCompare(right.name) * (sort.up ? 1 : -1);
      const a = figure[sort.by](left); const b = figure[sort.by](right);
      if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
      return (a - b) * (sort.up ? 1 : -1);
    });
  }, [items, search, sort]);
  const head = (by: Sort, label: string): React.JSX.Element => (
    <th aria-sort={sort.by === by ? (sort.up ? 'ascending' : 'descending') : undefined} data-column={by === 'name' ? 'name' : undefined}>
      <button type="button" onClick={() => setSort({ by, up: sort.by === by ? !sort.up : by === 'name' })}>{label}</button>
    </th>
  );
  return (
    <section aria-labelledby="items-title">
      <div className="ck-h2-row"><h2 className="ck-h2" id="items-title">By item</h2><SearchInput label="Search these items" width={220} value={search} onChange={setSearch} /></div>
      <div className="ck-table-frame">
        <table className="ck-table">
          <thead><tr>{head('name', 'Item')}<th>Bought</th><th>Sold</th>{head('spent', 'Spent')}<th>Received</th>{head('realised', 'Profit on sales')}{head('held', 'Held')}{head('unrealised', 'Held, up or down')}</tr></thead>
          <tbody>
            {shown.slice(0, count).map((item) => (
              <tr key={item.name}>
                <td data-column="name"><button type="button" className="ck-item" onClick={() => onOpen(item.name)}>
                  <span className="ck-item-art" style={item.rarity ? { borderColor: item.rarity.colour } : undefined}><Thumbnail url={item.imageUrl} name={item.name} size={34} /></span><span className="ellipsis">{item.name}</span></button></td>
                <td className="num">{item.bought || ''}</td><td className="num">{item.sold || ''}</td>
                <td className="num">{item.spentCents ? formatAmount(item.spentCents, base).replace(/ [A-Z]{3}$/, '') : ''}</td><td className="num">{item.receivedCents ? formatAmount(item.receivedCents, base).replace(/ [A-Z]{3}$/, '') : ''}</td>
                <td className="num" data-sign={tone(item.realisedCents)}>{signed(item.realisedCents, base)}</td><td className="num">{item.held || ''}</td><td className="num" data-sign={tone(item.unrealisedCents)}>{signed(item.unrealisedCents, base)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length > count ? <Button variant="ghost" onClick={() => setCount(count + 50)}>Show {Math.min(50, shown.length - count)} more</Button> : null}
      </div>
    </section>
  );
}

function AddPurchase({ base, onClose, onAdded }: { base: string; onClose: () => void; onAdded: () => void }): React.JSX.Element {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState('');
  const [boughtAt, setBoughtAt] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const names = useRead<string[]>(`names:${name}`, async () => (name.trim().length < 3 ? [] : (await workshop.market({
    search: name.trim(), category: null, scope: 'all', accountIds: [], minCents: null, maxCents: null, minUnits: 0, sort: 'volume', direction: 'desc', offset: 0, limit: 8 })).rows.map((row) => row.name)), []);
  const add = async (): Promise<void> => {
    const cents = parseMoney(price);
    const units = Number(quantity);
    if (name.trim() === '') { setError('Name the item as the Steam Market does, wear included.'); return; }
    if (!Number.isInteger(units) || units < 1) { setError('How many is a whole number.'); return; }
    if (cents === null || cents < 0) { setError('Type the price of one, like 12.50.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(boughtAt)) { setError('Choose the day you bought it.'); return; }
    setBusy(true);
    setError(null);
    try {
      await workshop.addLot({ name: name.trim(), quantity: units, unitCents: cents, currency: base, boughtAt, note: note.trim() });
      onAdded();
    } catch (failure) {
      setError(failureText(failure));
      setBusy(false);
    }
  };
  return (
    <Modal open title="Add a purchase" onClose={onClose} dismissable={!busy} footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void add()}>Add purchase</Button></>}>
      <p className="ck-quiet">For what you bought somewhere this app cannot see: another marketplace, a trade, a friend.</p>
      <Field label="Item">
        <input className="input" autoFocus list="purchase-names" value={name} placeholder="AK-47 | Redline (Field-Tested)" onChange={(event) => setName(event.target.value)} />
        <datalist id="purchase-names">{(names.value ?? []).map((entry) => <option key={entry} value={entry} />)}</datalist>
      </Field>
      <div className="ck-pair">
        <Field label="How many"><input className="input num" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></Field>
        <Field label={`Price of one, in ${base}`}><input className="input num" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} /></Field>
        <Field label="Bought on"><input className="input" type="date" value={boughtAt} onChange={(event) => setBoughtAt(event.target.value)} /></Field>
      </div>
      <Field label="Note"><input className="input" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
      {error ? <Notice tone="error" role="alert">{error}</Notice> : null}
    </Modal>
  );
}
