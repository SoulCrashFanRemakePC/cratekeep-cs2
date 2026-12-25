import React, { useEffect, useState } from 'react';
import { VENUES } from '@cratekeep/market-data';
import { DEFAULT_PRICES, PRICE_SOURCES, type PriceSource } from '../../../shared/api.js';
import { engine } from '../../lib/engine.js';
import { Field, Notice, Panel, PanelHeader, Select } from '../../components/ui.js';

const HINT: Readonly<Record<PriceSource, string>> = {
  steam: 'The middle of the lowest listing and the highest buy order, read from Steam item by item.',
  skinport: VENUES.skinport.note, csfloat: VENUES.csfloat.note, marketcsgo: VENUES.marketcsgo.note, waxpeer: VENUES.waxpeer.note, lisskins: VENUES.lisskins.note,
  lowest: 'Whichever marketplace lists the item for least.'
};

/** Which marketplace every value in the app is worked out from: one choice, in one place. */
export function PricesPanel(): React.JSX.Element {
  const [source, setSource] = useState<PriceSource>(DEFAULT_PRICES.source);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { void engine.settings().then((settings) => setSource(settings.prices.source)).catch(() => undefined); }, []);
  const choose = (next: PriceSource): void => {
    const before = source;
    setSource(next);
    setError(null);
    void engine.setPrices({ source: next }).catch((failure: unknown) => { setSource(before); setError(failure instanceof Error ? failure.message : String(failure)); });
  };
  return (
    <Panel>
      <PanelHeader title="Prices" icon="tag" />
      <div className="panel-body stack">
        <Field label="Value my items at" hint={HINT[source]}>
          <Select label="Value my items at" value={source} onChange={(next) => choose(next as PriceSource)}>
            {PRICE_SOURCES.map((id) => <option key={id} value={id}>{id === 'lowest' ? 'Cheapest marketplace' : VENUES[id].label}</option>)}
          </Select>
        </Field>
        {error ? <Notice tone="error" role="status">{error}</Notice> : null}
      </div>
    </Panel>
  );
}
