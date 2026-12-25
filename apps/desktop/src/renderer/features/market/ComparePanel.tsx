import React, { useState } from 'react';
import { VENUES } from '@cratekeep/market-data';
import { Button, IconButton, Panel, PanelHeader } from '../../components/ui.js';
import { formatRelative, formatUsd, plural } from '../../lib/labels.js';
import { formatConverted } from '../../lib/money.js';
import { failureText, useRead, workshop } from '../../lib/workshop.js';
import { AlertForm, venueWord } from './Alerts.js';

/** One item on every marketplace, cheapest first, beside its watch and its alerts. */
export function ComparePanel({ name }: { name: string }): React.JSX.Element | null {
  const read = useRead(`compare:${name}`, () => workshop.compare(name), ['market', 'workshop']);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = read.value;
  if (answer === null) return null;
  const top = Math.max(0, ...answer.rows.map((row) => row.askCents ?? 0));
  const lowest = answer.rows.find((row) => row.askCents !== null && row.venue !== 'steam')?.askCents ?? answer.rows[0]?.askCents ?? null;
  const act = (work: Promise<unknown>): void => { setError(null); work.then(() => read.reload()).catch((failure: unknown) => setError(failureText(failure))); };
  return (
    <Panel>
      <PanelHeader title="Across marketplaces" icon="globe" actions={(
        <span className="inline">
          <Button size="sm" icon="star" aria-pressed={answer.watched} onClick={() => act(workshop.watch(name, !answer.watched))}>{answer.watched ? 'Watching' : 'Watch'}</Button>
          <Button size="sm" icon="bell" onClick={() => setAdding(!adding)} aria-expanded={adding}>Price alert</Button>
        </span>
      )} />
      <div className="panel-body stack">
        {adding ? <AlertForm name={name} suggested={lowest} onAdded={() => { setAdding(false); read.reload(); }} /> : null}
        {answer.rows.length === 0 ? <p className="ck-quiet">No marketplace lists this now.</p> : (
          <ul className="ck-compare">
            {answer.rows.map((row) => (
              <li key={row.venue}>
                <span className="ck-compare-name">{VENUES[row.venue].label}</span>
                <span className="ck-compare-bar" aria-hidden="true"><span style={{ width: `${top === 0 ? 0 : ((row.askCents ?? 0) / top) * 100}%` }} data-lowest={row.askCents === lowest || undefined} /></span>
                <span className="num ck-compare-price">{row.converted ? formatConverted(row.converted) : formatUsd(row.askCents)}</span>
                <span className="ck-quiet num">{row.venue === 'steam' ? 'published price' : `${plural(row.askUnits, 'listing')}${row.bidCents !== null ? `, bid ${formatUsd(row.bidCents)}` : ''}`}</span>
              </li>
            ))}
          </ul>
        )}
        {answer.trend && answer.trend.volume30d > 0 ? (
          <p className="ck-quiet">
            On Skinport it sold {plural(answer.trend.volume7d, 'time')} in the last week{answer.trend.avg7dCents !== null ? `, at ${formatUsd(answer.trend.avg7dCents)} on average` : ''}
            {answer.trend.avg30dCents !== null ? `, against ${formatUsd(answer.trend.avg30dCents)} over the month` : ''}.
          </p>
        ) : null}
        {answer.alerts.length > 0 ? (
          <ul className="ck-alerts" data-small>
            {answer.alerts.map((alert) => (
              <li key={alert.id} data-met={alert.firedAt !== null || undefined}>
                <span className="grow">{alert.direction === 'below' ? 'At or under' : 'At or over'} {formatUsd(alert.cents)} on {venueWord(alert.venue)}{alert.firedAt ? `, met ${formatRelative(alert.firedAt)}` : ''}</span>
                <IconButton icon="trash" size="sm" label="Delete this alert" onClick={() => act(workshop.removeAlert(alert.id))} />
              </li>
            ))}
          </ul>
        ) : null}
        {error ? <p className="ck-quiet" role="alert">{error}</p> : null}
      </div>
    </Panel>
  );
}
