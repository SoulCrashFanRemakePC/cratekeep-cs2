import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { VENUES, type VenueQuoteId } from '@cratekeep/market-data';
import type { MarketAnswer, MarketQuery, MarketRow, MarketSort } from '../../../shared/workshop.js';
import { Icon } from '../../components/Icon.js';
import { PageHeader } from '../../components/PageHeader.js';
import { Button, Empty, IconButton, Notice, SearchInput, Segmented, Select, Spinner, Thumbnail } from '../../components/ui.js';
import { formatRelative, plural } from '../../lib/labels.js';
import { formatAmount } from '../../lib/money.js';
import { failureText, useRead, workshop } from '../../lib/workshop.js';
import { AlertsList } from './Alerts.js';

const PAGE = 80;
const SHOWN: readonly VenueQuoteId[] = ['steam', 'skinport', 'csfloat', 'marketcsgo', 'waxpeer', 'lisskins'];
type Tab = 'all' | 'held' | 'watched' | 'alerts';

/** Remembered between visits in this window: coming back from an item finds the table as it was left. */
let kept: { tab: Tab; query: MarketQuery; count: number } = {
  tab: 'all', count: PAGE,
  query: { search: '', category: null, scope: 'all', accountIds: [], minCents: null, maxCents: null, minUnits: 20, sort: 'volume', direction: 'desc', offset: 0, limit: PAGE }
};

/**
 * Every item on every marketplace that publishes its prices: one row a name, one column a marketplace,
 * the cheapest marked, and how it has been selling. All of it is on this computer already, so it
 * filters as it is typed.
 */
export function MarketView({ accountIds, onOpenItem }: { accountIds: readonly string[]; onOpenItem: (name: string) => void }): React.JSX.Element {
  const [tab, setTab] = useState<Tab>(kept.tab);
  const [query, setQuery] = useState<MarketQuery>(kept.query);
  const [count, setCount] = useState(kept.count);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => { kept = { tab, query, count }; }, [tab, query, count]);

  const asked: MarketQuery = useMemo(() => ({ ...query, scope: tab === 'alerts' ? 'all' : tab, accountIds: [...accountIds], offset: 0, limit: Math.min(200, count),
    // A person looking at their own items wants all of them, however few are for sale.
    minUnits: tab === 'all' ? query.minUnits : 0 }), [query, tab, count, accountIds.join('\0')]);
  const table = useRead<MarketAnswer>(`market:${JSON.stringify(asked)}`, () => workshop.market(asked), ['market', 'workshop', 'catalogue']);
  const change = (patch: Partial<MarketQuery>): void => { setCount(PAGE); setQuery((current) => ({ ...current, ...patch })); };
  const sortBy = (sort: MarketSort): void => change(query.sort === sort ? { direction: query.direction === 'asc' ? 'desc' : 'asc' } : { sort, direction: sort === 'name' || sort === 'lowest' ? 'asc' : 'desc' });

  const refresh = (): void => {
    setRefreshing(true);
    setMessage(null);
    workshop.refreshLists().then(() => table.reload()).catch((failure: unknown) => setMessage({ tone: 'error', text: failureText(failure) })).finally(() => setRefreshing(false));
  };
  const watch = (row: MarketRow): void => { void workshop.watch(row.name, !row.watched).catch((failure: unknown) => setMessage({ tone: 'error', text: failureText(failure) })); };
  const save = (): void => {
    void workshop.export('market', accountIds, { ...asked, limit: 200 })
      .then((outcome) => { if (outcome.path) setMessage({ tone: 'success', text: `Saved ${plural(outcome.rows, 'row')} to ${outcome.path}` }); })
      .catch((failure: unknown) => setMessage({ tone: 'error', text: failureText(failure) }));
  };

  const answer = table.value;
  const money = useCallback((cents: number | null | undefined): string => {
    if (cents === null || cents === undefined) return '';
    const base = answer?.base ?? 'USD';
    const rate = answer?.rate ?? null;
    return rate === null ? formatAmount(cents, 'USD') : formatAmount(Math.round(cents * rate), base).replace(/ [A-Z]{3}$/, '');
  }, [answer?.base, answer?.rate]);

  return (
    <div className="ck-page ck-market" data-testid="market-page">
      <PageHeader actions={(
        <>
          <Button icon="download" onClick={save} disabled={!answer || answer.total === 0}>Save as CSV</Button>
          <Button icon="refresh" loading={refreshing || (answer?.busy ?? false)} onClick={refresh}>Refresh prices</Button>
        </>
      )} />
      <div className="ck-market-bar">
        <Segmented<Tab> label="Which items" value={tab} onChange={(next) => { setCount(PAGE); setTab(next); }}
          options={[{ id: 'all', label: 'Everything' }, { id: 'held', label: 'Mine' }, { id: 'watched', label: 'Watching' }, { id: 'alerts', label: 'Alerts' }]} />
        {tab === 'alerts' ? null : (
          <>
            <SearchInput label="Search the market" placeholder="Search by name" width={260} value={query.search} onChange={(search) => change({ search })} />
            <Select label="Category" value={query.category ?? ''} onChange={(category) => change({ category: category || null })}>
              <option value="">Every kind</option>
              {(answer?.categories ?? []).map((category) => <option key={category} value={category}>{category}</option>)}
            </Select>
            <PriceBand query={query} onChange={change} />
          </>
        )}
      </div>
      {message ? <Notice tone={message.tone} role="status">{message.text}</Notice> : null}
      {tab === 'alerts' ? <AlertsList onOpenItem={onOpenItem} /> : (
        <>
          <Lists answer={answer} />
          {table.error ? <Notice tone="error" role="alert">{table.error}</Notice> : null}
          {answer === null ? (table.loading ? <div className="ck-waiting"><Spinner size={18} label="Reading prices" /></div> : null)
            : answer.total === 0 ? <Nothing tab={tab} busy={answer.busy} unread={answer.lists.every((list) => list.fetchedAt === null)} onRetry={refresh} />
              : <Table answer={answer} query={query} money={money} onSort={sortBy} onOpen={onOpenItem} onWatch={watch} onMore={() => setCount((held) => held + PAGE)} />}
        </>
      )}
    </div>
  );
}

function PriceBand({ query, onChange }: { query: MarketQuery; onChange: (patch: Partial<MarketQuery>) => void }): React.JSX.Element {
  const [low, setLow] = useState(query.minCents === null ? '' : String(query.minCents / 100));
  const [high, setHigh] = useState(query.maxCents === null ? '' : String(query.maxCents / 100));
  const read = (text: string): number | null => { const value = Number(text.replace(',', '.')); return text.trim() === '' || !Number.isFinite(value) || value < 0 ? null : Math.round(value * 100); };
  return (
    <span className="ck-range ck-range-inline">
      <span>$</span>
      <input className="input" inputMode="decimal" aria-label="Lowest price in US dollars" placeholder="0" value={low} onChange={(event) => { setLow(event.target.value); onChange({ minCents: read(event.target.value) }); }} />
      <span>to</span>
      <input className="input" inputMode="decimal" aria-label="Highest price in US dollars" placeholder="any" value={high} onChange={(event) => { setHigh(event.target.value); onChange({ maxCents: read(event.target.value) }); }} />
    </span>
  );
}

/** Which lists these figures are from and how old each is; a marketplace that did not answer says so. */
function Lists({ answer }: { answer: MarketAnswer | null }): React.JSX.Element | null {
  // With nothing read from anywhere, the page itself says so.
  if (answer === null || answer.lists.length === 0 || answer.lists.every((list) => list.fetchedAt === null)) return null;
  const failed = answer.lists.filter((list) => list.error !== null);
  const newest = answer.lists.map((list) => list.fetchedAt).filter((at): at is string => at !== null).sort();
  return (
    <p className="ck-lede">
      {plural(answer.total, 'item')}{newest.length > 0 ? `, priced ${formatRelative(newest[newest.length - 1]!)}` : ''}.
      {failed.length > 0 ? ` ${new Intl.ListFormat('en', { type: 'conjunction' }).format(failed.map((list) => VENUES[list.venue].label))} did not answer${failed.some((list) => list.fetchedAt !== null) ? ', so older prices stand' : ''}; asked again in a few minutes.` : ''}
      {answer.base !== 'USD' && answer.rate !== null ? ` Shown in ${answer.base} at the day's rate.` : ''}
    </p>
  );
}

function Nothing({ tab, busy, unread, onRetry }: { tab: Tab; busy: boolean; unread: boolean; onRetry: () => void }): React.JSX.Element {
  if (busy) return <div className="ck-waiting"><Spinner size={18} label="Reading prices" /></div>;
  if (unread) return <Empty icon="wifi-off" title="No marketplace could be reached" hint="Check the connection. Prices are asked for again every few minutes." action={<Button icon="refresh" onClick={onRetry}>Try again</Button>} />;
  if (tab === 'watched') return <Empty icon="star" title="You are not watching anything" hint="Press the star beside an item to keep it here." />;
  if (tab === 'held') return <Empty icon="package" title="Nothing you hold matches" hint="Clear the search or widen the price band." />;
  return <Empty icon="search" title="Nothing matches" hint="Clear the search or widen the price band." />;
}

const COLUMNS: ReadonlyArray<{ id: string; label: string; sort?: MarketSort; title?: string }> = [
  { id: 'name', label: 'Item', sort: 'name' },
  ...SHOWN.map((venue) => ({ id: venue, label: VENUES[venue].short, title: VENUES[venue].note, ...(venue === 'steam' ? { sort: 'steam' as const } : {}) })),
  { id: 'gap', label: 'Under Steam', sort: 'gap', title: 'How far the cheapest marketplace is under the Steam price. Marketplaces charge fees of their own on top or on sale.' },
  { id: 'trend', label: 'Week', sort: 'trend', title: 'The average sale of the last 7 days against the last 30, on Skinport' },
  { id: 'volume', label: 'Sales', sort: 'volume', title: 'Sales on Skinport in the last 30 days' }
];

function Table({ answer, query, money, onSort, onOpen, onWatch, onMore }: {
  answer: MarketAnswer; query: MarketQuery; money: (cents: number | null | undefined) => string; onSort: (sort: MarketSort) => void;
  onOpen: (name: string) => void; onWatch: (row: MarketRow) => void; onMore: () => void;
}): React.JSX.Element {
  const end = useRef<HTMLDivElement>(null);
  const more = answer.rows.length < Math.min(200, answer.total);
  const latest = useRef(onMore);
  latest.current = onMore;
  useEffect(() => {
    if (!more || !end.current) return undefined;
    const watcher = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) latest.current(); }, { rootMargin: '400px' });
    watcher.observe(end.current);
    return () => watcher.disconnect();
  }, [more, answer.rows.length]);
  return (
    <div className="ck-table-frame">
      <table className="ck-table">
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <th key={column.id} data-column={column.id} title={column.title} aria-sort={column.sort === query.sort ? (query.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
                {column.sort ? (
                  <button type="button" onClick={() => onSort(column.sort!)}>{column.label}{column.sort === query.sort ? <Icon name={query.direction === 'asc' ? 'arrow-up' : 'arrow-down'} size={11} /> : null}</button>
                ) : column.label}
              </th>
            ))}
            <th aria-label="Watch" />
          </tr>
        </thead>
        <tbody>
          {answer.rows.map((row) => (
            <tr key={row.name}>
              <td data-column="name">
                <button type="button" className="ck-item" onClick={() => onOpen(row.name)}>
                  <span className="ck-item-art" style={row.rarity ? { borderColor: row.rarity.colour } : undefined}><Thumbnail url={row.imageUrl} name={row.name} size={34} /></span>
                  <span className="ellipsis">{row.name}</span>
                  {row.held > 0 ? <span className="ck-held num" title={`You hold ${row.held}`}>{row.held.toLocaleString()}</span> : null}
                </button>
              </td>
              {SHOWN.map((venue) => (
                <td key={venue} className="num" data-lowest={row.lowest?.venue === venue || undefined}>{money(row.asks[venue])}</td>
              ))}
              <td className="num" data-sign={row.gapPercent === null ? undefined : row.gapPercent > 0 ? 'up' : 'down'}>{row.gapPercent === null ? '' : `${row.gapPercent > 0 ? '' : '−'}${Math.abs(row.gapPercent).toFixed(0)}%`}</td>
              <td className="num" data-sign={!row.trendPercent ? undefined : row.trendPercent > 0 ? 'up' : 'down'}>{row.trendPercent === null ? '' : `${row.trendPercent > 0 ? '+' : row.trendPercent < 0 ? '−' : ''}${Math.abs(row.trendPercent).toFixed(1)}%`}</td>
              <td className="num">{row.volume30d > 0 ? row.volume30d.toLocaleString() : ''}</td>
              <td><IconButton icon="star" size="sm" label={row.watched ? `Stop watching ${row.name}` : `Watch ${row.name}`} aria-pressed={row.watched} onClick={() => onWatch(row)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div ref={end} />
      {!more && answer.total > answer.rows.length ? <p className="ck-quiet ck-table-foot">The first {answer.rows.length} of {answer.total.toLocaleString()}. Search or narrow the price to see the rest.</p> : null}
    </div>
  );
}

