import React, { useState } from 'react';
import { VENUES } from '@cratekeep/market-data';
import type { AlertDraft, PriceAlert } from '../../../shared/workshop.js';
import { ALERT_VENUES } from '../../../shared/workshop.js';
import { Button, Empty, Field, IconButton, Notice, Select, Spinner, Thumbnail } from '../../components/ui.js';
import { formatRelative, formatUsd, parseMoney } from '../../lib/labels.js';
import { failureText, useRead, workshop } from '../../lib/workshop.js';

export const venueWord = (venue: AlertDraft['venue']): string => (venue === 'lowest' ? 'any marketplace' : VENUES[venue].label);

/** Every price alert: the ones that have been met first, then the ones still waiting and how far off they are. */
export function AlertsList({ onOpenItem }: { onOpenItem: (name: string) => void }): React.JSX.Element {
  const alerts = useRead('alerts', () => workshop.alerts(), ['workshop', 'market']);
  const [error, setError] = useState<string | null>(null);
  if (alerts.value === null) return <div className="ck-waiting"><Spinner size={18} label="Reading alerts" /></div>;
  if (alerts.value.length === 0) return <Empty icon="bell" title="No price alerts" hint="Open an item and say what price you are waiting for. You get a desktop notification when a marketplace reaches it." />;
  return (
    <>
      {error ? <Notice tone="error" role="alert">{error}</Notice> : null}
      <ul className="ck-alerts">
        {alerts.value.map((alert) => (
          <li key={alert.id} data-met={alert.firedAt !== null || undefined}>
            <Thumbnail url={alert.imageUrl} name={alert.name} size={40} />
            <div className="grow">
              <button type="button" className="ck-link" onClick={() => onOpenItem(alert.name)}>{alert.name}</button>
              <div className="ck-quiet">{describe(alert)}</div>
            </div>
            <IconButton icon="trash" size="sm" label={`Delete the alert for ${alert.name}`} onClick={() => { void workshop.removeAlert(alert.id).then(() => alerts.reload()).catch((failure: unknown) => setError(failureText(failure))); }} />
          </li>
        ))}
      </ul>
    </>
  );
}

function describe(alert: PriceAlert): string {
  const wanted = `${alert.direction === 'below' ? 'At or under' : 'At or over'} ${formatUsd(alert.cents)} on ${venueWord(alert.venue)}`;
  if (alert.firedAt !== null) return `${wanted}. Met ${formatRelative(alert.firedAt)}, at ${formatUsd(alert.firedCents)}.`;
  return alert.currentCents === null ? `${wanted}. Not listed there now.` : `${wanted}. Now ${formatUsd(alert.currentCents)}.`;
}

/** The form for one: where, which way, and at what price. */
export function AlertForm({ name, suggested, onAdded }: { name: string; suggested: number | null; onAdded: () => void }): React.JSX.Element {
  const [venue, setVenue] = useState<AlertDraft['venue']>('lowest');
  const [direction, setDirection] = useState<AlertDraft['direction']>('below');
  const [price, setPrice] = useState(suggested === null ? '' : (Math.round(suggested * 0.95) / 100).toFixed(2));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const add = async (): Promise<void> => {
    const cents = parseMoney(price);
    if (cents === null || cents < 1) { setError('Type a price in US dollars, like 12.50.'); return; }
    setBusy(true);
    setError(null);
    try {
      await workshop.addAlert({ name, venue, direction, cents });
      onAdded();
    } catch (failure) {
      setError(failureText(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="ck-alert-form" onSubmit={(event) => { event.preventDefault(); void add(); }}>
      <Field label="Tell me when it is"><Select label="Direction" value={direction} onChange={(next) => setDirection(next as AlertDraft['direction'])}><option value="below">at or under</option><option value="above">at or over</option></Select></Field>
      <Field label="Price in US dollars"><input className="input input-money" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} /></Field>
      <Field label="On"><Select label="Marketplace" value={venue} onChange={(next) => setVenue(next as AlertDraft['venue'])}>{ALERT_VENUES.map((id) => <option key={id} value={id}>{id === 'lowest' ? 'Any marketplace' : VENUES[id].label}</option>)}</Select></Field>
      <Button type="submit" icon="bell" loading={busy}>Add alert</Button>
      {error ? <Notice tone="error" role="alert">{error}</Notice> : null}
    </form>
  );
}
