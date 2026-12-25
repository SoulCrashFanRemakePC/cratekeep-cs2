import React, { useEffect, useMemo, useState } from 'react';
import type { ContractInput, ContractResult, ContractSkin, FoundContract, HeldSkin, SavedContract } from '../../../shared/workshop.js';
import { PageHeader } from '../../components/PageHeader.js';
import { Button, Empty, IconButton, Notice, SearchInput, Segmented, Select, Spinner, Thumbnail } from '../../components/ui.js';
import { formatRelative, formatUsd, plural } from '../../lib/labels.js';
import { INVENTORY_SURFACES, failureText, useRead, workshop } from '../../lib/workshop.js';

const TIERS = ['Consumer', 'Industrial', 'Mil-Spec', 'Restricted', 'Classified', 'Covert'] as const;
type Source = 'held' | 'any' | 'found' | 'saved';
/** A place in the contract: the input main is sent, and the skin to draw. `slot` tells two planned copies of one skin apart. */
type Slot = { slot: string; input: ContractInput; skin: ContractSkin; casketId: string | null; casketLabel: string | null };

let draft: { slots: Slot[]; fee: string } = { slots: [], fee: '13' };
let serial = 0;

/**
 * A Trade Up Contract laid out as one: ten places on the left, everything they could become on the
 * right, and what it costs, returns and risks between them. Skins come from the inventory and the
 * crates, or are only being thought about.
 */
export function TradeUpsView({ accountIds, accounts, onOpenItem }: {
  accountIds: readonly string[];
  accounts: ReadonlyArray<{ id: string; name: string }>;
  onOpenItem: (name: string) => void;
}): React.JSX.Element {
  const [slots, setSlots] = useState<Slot[]>(draft.slots);
  const [fee, setFee] = useState(draft.fee);
  const [source, setSource] = useState<Source>(accountIds.length === 0 ? 'any' : 'held');
  const [search, setSearch] = useState('');
  const [tier, setTier] = useState<number | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  useEffect(() => { draft = { slots, fee }; }, [slots, fee]);
  const feePercent = Math.min(50, Math.max(0, Number(fee.replace(',', '.')) || 0));
  const key = accountIds.join('\0');

  const held = useRead(`held:${key}`, () => (accountIds.length === 0 ? Promise.resolve([]) : workshop.heldSkins(accountIds)), [...INVENTORY_SURFACES, 'market']);
  const inputs = useMemo(() => slots.map((slot) => slot.input), [slots]);
  const result = useRead<ContractResult>(`contract:${JSON.stringify(inputs)}:${feePercent}`, () => workshop.evaluate(inputs, feePercent), ['market']);
  const found = useRead<FoundContract[]>(`found:${source === 'found' ? key : 'no'}:${tier ?? 'any'}:${feePercent}`, () => (source === 'found' && accountIds.length > 0 ? workshop.findContracts(accountIds, feePercent, tier) : Promise.resolve([])), []);
  const saved = useRead<SavedContract[]>('saved', () => workshop.savedContracts());

  // A skin that moves between a crate and the inventory stays on the contract; where it is follows it.
  useEffect(() => {
    if (held.value === null) return;
    const byId = new Map(held.value.map((skin) => [skin.localId, skin]));
    setSlots((current) => {
      const next = current.map((slot) => {
        const own = slot.input.localId === null ? undefined : byId.get(slot.input.localId);
        return own && own.casketId !== slot.casketId ? { ...slot, casketId: own.casketId, casketLabel: own.casketLabel } : slot;
      });
      return next.some((slot, index) => slot !== current[index]) ? next : current;
    });
  }, [held.value]);

  const first = slots[0]?.skin ?? null;
  const contractTier = result.value?.tier ?? null;
  const size = contractTier === 5 ? 5 : 10;
  const nameOf = (id: string): string => accounts.find((account) => account.id === id)?.name ?? id;
  const used = new Set(slots.flatMap((slot) => (slot.input.localId === null ? [] : [slot.input.localId])));
  const fits = (skin: HeldSkin): boolean => (contractTier === null || skin.tier === contractTier) && (first === null || skin.stattrak === first.stattrak)
    && (slots[0]?.input.accountId == null || skin.accountId === slots[0].input.accountId);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (held.value ?? []).filter((skin) => !used.has(skin.localId) && (tier === null || skin.tier === tier) && (slots.length === 0 || fits(skin))
    && words.every((word) => `${skin.name} ${skin.collection?.name ?? ''}`.toLowerCase().includes(word)));

  const add = (next: Slot[]): void => { setMessage(null); setSlots((current) => [...current, ...next].slice(0, size)); };
  const slotOf = (skin: HeldSkin): Slot => ({
    slot: skin.localId, skin, casketId: skin.casketId, casketLabel: skin.casketLabel,
    input: { localId: skin.localId, accountId: skin.accountId, key: skin.key, float: skin.float, costCents: null }
  });
  const planned = (skin: ContractSkin): Slot => ({ slot: `planned-${serial += 1}`, skin, casketId: null, casketLabel: null, input: { localId: null, accountId: null, key: skin.key, float: skin.float, costCents: null } });
  const load = (raw: readonly ContractInput[], drawn: readonly ContractSkin[]): void => {
    const byId = new Map((held.value ?? []).map((skin) => [skin.localId, skin]));
    setMessage(null);
    setSlots(raw.flatMap((input, index): Slot[] => {
      const own = input.localId === null ? undefined : byId.get(input.localId);
      if (own) return [{ ...slotOf(own), input }];
      const skin = drawn[index];
      // A saved skin that has since been sold is still worth planning around: it stays, as one to buy.
      return skin ? [{ ...planned(skin), input: { ...input, localId: null, accountId: null } }] : [];
    }));
  };
  const openSaved = (contract: SavedContract): void => {
    workshop.evaluate(contract.inputs, contract.feePercent).then((answer) => { setFee(String(contract.feePercent)); load(contract.inputs, answer.inputs); })
      .catch((failure: unknown) => setMessage({ tone: 'error', text: failureText(failure) }));
  };
  const setFloat = (slot: string, float: number): void => setSlots((current) => current.map((entry) => (entry.slot === slot ? { ...entry, input: { ...entry.input, float } } : entry)));

  const crated = slots.filter((slot) => slot.casketId !== null);
  const takeOut = async (): Promise<void> => {
    try {
      await window.trading.invoke({
        type: 'command.submit', commandId: crypto.randomUUID(), kind: 'RETRIEVE',
        members: crated.map((slot) => ({ accountId: slot.input.accountId!, localId: slot.input.localId!, quantity: 1, sourceCasketId: slot.casketId! }))
      });
      setMessage({ tone: 'success', text: `Taking ${plural(crated.length, 'skin')} out of storage. When they are out, finish the contract in the game.` });
    } catch (failure) {
      setMessage({ tone: 'error', text: failureText(failure) });
    }
  };
  const save = async (): Promise<void> => {
    if (saving === null || saving.trim() === '') return;
    try {
      await workshop.saveContract(saving.trim(), inputs, feePercent);
      setSaving(null);
      setMessage({ tone: 'success', text: 'Contract saved.' });
      saved.reload();
    } catch (failure) {
      setMessage({ tone: 'error', text: failureText(failure) });
    }
  };

  return (
    <div className="ck-page ck-tradeups" data-testid="tradeups-page">
      <PageHeader actions={(
        <>
          {saving === null ? <Button icon="pin" disabled={slots.length === 0} onClick={() => setSaving('')}>Save contract</Button> : (
            <form className="inline" onSubmit={(event) => { event.preventDefault(); void save(); }}>
              <input className="input" autoFocus aria-label="Contract name" placeholder="Name this contract" maxLength={60} value={saving} onChange={(event) => setSaving(event.target.value)} />
              <Button type="submit" disabled={saving.trim() === ''}>Save</Button>
              <Button variant="ghost" onClick={() => setSaving(null)}>Cancel</Button>
            </form>
          )}
          <Button icon="x" disabled={slots.length === 0} onClick={() => setSlots([])}>Clear</Button>
        </>
      )} />
      {message ? <Notice tone={message.tone} role="status">{message.text}</Notice> : null}

      <div className="ck-contract">
        <section aria-label="Skins going in">
          <h2 className="ck-h2">Going in <span className="ck-quiet num">{slots.length} of {size}</span></h2>
          <ol className="ck-slots" data-size={size}>
            {Array.from({ length: size }, (_, index) => {
              const slot = slots[index];
              const priced = result.value?.inputs[index];
              return slot ? (
                <li key={slot.slot} className="ck-slot" style={{ borderTopColor: slot.skin.rarity?.colour }}>
                  <Thumbnail url={slot.skin.imageUrl} name={slot.skin.name} size={52} />
                  <span className="ck-slot-name" title={slot.skin.name}>{slot.skin.name.replace(/^StatTrak™ /, '')}</span>
                  {slot.input.localId === null ? (
                    <input className="input input-sm num" aria-label={`Float of ${slot.skin.name}`} type="number" step="0.001" min={slot.skin.minFloat} max={slot.skin.maxFloat} value={slot.input.float}
                      onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) setFloat(slot.slot, Math.min(1, Math.max(0, value))); }} />
                  ) : <span className="ck-quiet num">{slot.input.float.toFixed(4)}</span>}
                  <span className="num ck-slot-price">{formatUsd(priced?.priceCents ?? null)}</span>
                  <span className="ck-slot-where ellipsis">{slot.input.localId === null ? 'To buy' : slot.casketLabel ?? 'Inventory'}</span>
                  <IconButton icon="x" size="sm" label={`Take ${slot.skin.name} off the contract`} onClick={() => setSlots(slots.filter((entry) => entry.slot !== slot.slot))} />
                </li>
              ) : <li key={index} className="ck-slot" data-empty />;
            })}
          </ol>
          <Verdict result={result.value} fee={fee} onFee={setFee} />
          {crated.length > 0 && result.value?.problem === null ? (
            <div className="ck-out"><span className="grow">{plural(crated.length, 'skin')} {crated.length === 1 ? 'is' : 'are'} in storage. The game needs all of them in the inventory.</span><Button icon="upload" onClick={() => void takeOut()}>Take them out</Button></div>
          ) : null}
        </section>
        <section aria-label="What could come out">
          <h2 className="ck-h2">Could come out</h2>
          <Outcomes result={result.value} loading={result.loading} onOpen={onOpenItem} />
        </section>
      </div>

      <section aria-label="Skins to choose from">
        <div className="ck-market-bar">
          <Segmented<Source> label="Where skins come from" value={source} onChange={setSource} options={[
            { id: 'held', label: 'Yours' }, { id: 'any', label: 'Any skin' }, { id: 'found', label: 'Worth making' }, { id: 'saved', label: 'Saved' }]} />
          {source === 'held' || source === 'any' ? <SearchInput label="Search skins" placeholder="Search skins or collections" width={260} value={search} onChange={setSearch} /> : null}
          {source !== 'saved' ? (
            <Select label="Grade" value={tier === null ? '' : String(tier)} onChange={(value) => setTier(value === '' ? null : Number(value))}>
              <option value="">Every grade</option>{TIERS.map((label, index) => <option key={label} value={index}>{label}</option>)}
            </Select>
          ) : null}
          {source === 'held' && shown.length > 0 && slots.length > 0 && slots.length < size ? <Button size="sm" onClick={() => add([...shown].filter((skin) => skin.blocked === null).sort((left, right) => (left.priceCents ?? 1e9) - (right.priceCents ?? 1e9)).slice(0, size - slots.length).map(slotOf))}>Fill with the cheapest</Button> : null}
        </div>
        {source === 'held' ? (
          held.value === null ? <div className="ck-waiting"><Spinner size={18} label="Looking through your skins" /></div>
            : shown.length === 0 ? <Empty icon="layers" title={(held.value ?? []).length === 0 ? 'No skins that trade up' : 'Nothing left that fits'} hint={(held.value ?? []).length === 0 ? 'Skins from collections with a higher grade appear here.' : slots.length > 0 ? 'A contract takes one grade, from one account, and never mixes StatTrak™ with others.' : 'Clear the search or choose another grade.'} />
              : <Choices skins={shown} several={accountIds.length > 1 ? nameOf : null} full={slots.length >= size} onAdd={(skin) => add([slotOf(skin)])} />
        ) : null}
        {source === 'any' ? <AnySkin text={search} tier={contractTier ?? tier} stattrak={first?.stattrak ?? null} full={slots.length >= size} onAdd={(skin) => add([planned(skin)])} /> : null}
        {source === 'found' ? <FoundList found={found.value} loading={found.loading} error={found.error} onOpen={(contract) => load(contract.inputs, contract.result.inputs)} /> : null}
        {source === 'saved' ? <SavedList saved={saved.value} onOpen={openSaved} onForget={(id) => { void workshop.forgetContract(id).then(() => saved.reload()).catch((failure: unknown) => setMessage({ tone: 'error', text: failureText(failure) })); }} /> : null}
      </section>
    </div>
  );
}

const signed = (cents: number | null): string => (cents === null ? '—' : `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${formatUsd(Math.abs(cents))}`);
const tone = (cents: number | null | undefined): 'up' | 'down' | undefined => (!cents ? undefined : cents > 0 ? 'up' : 'down');

function Verdict({ result, fee, onFee }: { result: ContractResult | null; fee: string; onFee: (next: string) => void }): React.JSX.Element {
  const ready = result !== null && result.expectedCents !== null;
  return (
    <div className="ck-verdict">
      <dl>
        <div><dt>Costs</dt><dd className="num">{result && result.inputs.length > 0 ? formatUsd(result.costCents) : '—'}</dd></div>
        <div><dt>Returns on average</dt><dd className="num">{ready ? formatUsd(result.expectedCents) : '—'}</dd></div>
        <div><dt>Profit on average</dt><dd className="num" data-sign={tone(result?.profitCents)}>{signed(result?.profitCents ?? null)}</dd></div>
        <div><dt>Chance to gain</dt><dd className="num">{result?.winChance != null ? `${Math.round(result.winChance * 100)}%` : '—'}</dd></div>
      </dl>
      <label className="ck-fee">Selling fee <input className="input input-sm num" inputMode="decimal" value={fee} onChange={(event) => onFee(event.target.value)} aria-label="Selling fee as a percentage" />%</label>
      {result?.problem ? <p className="ck-quiet" role="status">{result.problem}</p> : null}
      {result && result.unpricedInputs > 0 ? <p className="ck-quiet">{plural(result.unpricedInputs, 'skin')} going in {result.unpricedInputs === 1 ? 'has' : 'have'} no price, so the cost is too low.</p> : null}
      {result && !ready && result.outcomes.length > 0 ? <p className="ck-quiet">Too many of the outcomes have no price to say what it returns.</p> : null}
      {result?.estimated ? <p className="ck-quiet">Valve does not publish the odds within a case&apos;s knives and gloves. An even chance of each is assumed.</p> : null}
    </div>
  );
}

function Outcomes({ result, loading, onOpen }: { result: ContractResult | null; loading: boolean; onOpen: (name: string) => void }): React.JSX.Element {
  if (result === null || result.outcomes.length === 0) return <p className="ck-quiet">{loading && result === null ? 'Working it out…' : 'Add a skin and its outcomes appear here, with the float each would have.'}</p>;
  return (
    <ul className="ck-outcomes">
      {result.outcomes.map((outcome) => (
        <li key={outcome.key} style={{ '--chance': `${outcome.chance * 100}%` } as React.CSSProperties}>
          <button type="button" onClick={() => onOpen(outcome.marketHashName)}>
            <span className="ck-item-art" style={{ borderColor: outcome.rarity?.colour }}><Thumbnail url={outcome.imageUrl} name={outcome.name} size={40} /></span>
            <span className="grow">
              <span className="ck-outcome-name">{outcome.name}</span>
              <span className="ck-quiet num">{outcome.marketHashName.match(/\(([^)]+)\)$/)?.[1] ?? ''} {outcome.float.toFixed(4)}</span>
            </span>
            <span className="num">{(outcome.chance * 100).toFixed(outcome.chance < 0.1 ? 1 : 0)}%</span>
            <span className="num ck-outcome-price">{formatUsd(outcome.priceCents)}</span>
            <span className="num ck-outcome-gain" data-sign={tone(outcome.profitCents)}>{outcome.profitCents === null ? '' : signed(outcome.profitCents)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const STEP = 60;
function Choices({ skins, several, full, onAdd }: { skins: readonly HeldSkin[]; several: ((id: string) => string) | null; full: boolean; onAdd: (skin: HeldSkin) => void }): React.JSX.Element {
  const [count, setCount] = useState(STEP);
  return (
    <>
      <ul className="ck-choices">
        {skins.slice(0, count).map((skin) => (
          <li key={skin.localId}>
            <button type="button" disabled={full || skin.blocked !== null} onClick={() => onAdd(skin)} title={skin.blocked ? `Cannot be used: ${skin.blocked}` : `Add ${skin.name}`}>
              <span className="ck-item-art" style={{ borderColor: skin.rarity?.colour }}><Thumbnail url={skin.imageUrl} name={skin.name} size={40} /></span>
              <span className="grow">
                <span className="ck-choice-name ellipsis">{skin.name}</span>
                <span className="ck-quiet ellipsis">{skin.blocked ?? [skin.collection?.name.replace(/^The /, ''), skin.casketLabel ? `in ${skin.casketLabel}` : null, several ? several(skin.accountId) : null].filter(Boolean).join(', ')}</span>
              </span>
              <span className="ck-choice-figures num"><span>{formatUsd(skin.priceCents)}</span><span className="ck-quiet">{skin.float.toFixed(4)}</span></span>
            </button>
          </li>
        ))}
      </ul>
      {skins.length > count ? <Button variant="ghost" onClick={() => setCount(count + STEP)}>Show {Math.min(STEP, skins.length - count)} more of {skins.length - count}</Button> : null}
    </>
  );
}

function AnySkin({ text, tier, stattrak, full, onAdd }: { text: string; tier: number | null; stattrak: boolean | null; full: boolean; onAdd: (skin: ContractSkin) => void }): React.JSX.Element {
  const asked = text.trim();
  const read = useRead(`any:${asked}:${tier}:${stattrak}`, () => (asked.length < 2 && tier === null ? Promise.resolve([]) : workshop.searchSkins(asked, tier, stattrak)), []);
  if (asked.length < 2 && tier === null) return <p className="ck-quiet">Search for a skin you might buy, by name or collection. It goes in at a float you can change.</p>;
  if (read.value === null || (read.loading && read.value.length === 0)) return <div className="ck-waiting"><Spinner size={18} label="Searching" /></div>;
  if (read.value.length === 0) return <Empty icon="search" title="No skin like that trades up" hint="It has to be a weapon skin with a higher grade in its collection." />;
  return (
    <ul className="ck-choices">
      {read.value.map((skin) => (
        <li key={skin.key}>
          <button type="button" disabled={full} onClick={() => onAdd(skin)}>
            <span className="ck-item-art" style={{ borderColor: skin.rarity?.colour }}><Thumbnail url={skin.imageUrl} name={skin.name} size={40} /></span>
            <span className="grow"><span className="ck-choice-name ellipsis">{skin.name}</span><span className="ck-quiet ellipsis">{skin.collection?.name.replace(/^The /, '')}</span></span>
            <span className="ck-choice-figures num"><span>{formatUsd(skin.priceCents)}</span><span className="ck-quiet">at {skin.float.toFixed(3)}</span></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function FoundList({ found, loading, error, onOpen }: { found: readonly FoundContract[] | null; loading: boolean; error: string | null; onOpen: (contract: FoundContract) => void }): React.JSX.Element {
  if (error) return <Notice tone="error" role="alert">{error}</Notice>;
  if (loading || found === null) return <div className="ck-waiting"><Spinner size={18} label="Trying contracts from what you hold" /></div>;
  if (found.length === 0) return <Empty icon="search" title="Nothing you hold makes a contract that gains on average" hint="That is the usual answer. Prices move, so it is worth another look after a refresh." />;
  return (
    <ul className="ck-found">
      {found.map((contract, index) => (
        <li key={index}>
          <div className="grow">
            <div>{contract.title}</div>
            <div className="ck-quiet num">Costs {formatUsd(contract.result.costCents)}, returns {formatUsd(contract.result.expectedCents)} on average, gains {Math.round((contract.result.winChance ?? 0) * 100)}% of the time</div>
          </div>
          <span className="num" data-sign="up">{signed(contract.result.profitCents)}</span>
          <Button size="sm" onClick={() => onOpen(contract)}>Open</Button>
        </li>
      ))}
    </ul>
  );
}

function SavedList({ saved, onOpen, onForget }: { saved: readonly SavedContract[] | null; onOpen: (contract: SavedContract) => void; onForget: (id: string) => void }): React.JSX.Element {
  if (saved === null) return <div className="ck-waiting"><Spinner size={18} /></div>;
  if (saved.length === 0) return <Empty icon="pin" title="No saved contracts" hint="Lay one out above and save it to come back to." />;
  return (
    <ul className="ck-found">
      {saved.map((contract) => (
        <li key={contract.id}>
          <div className="grow"><div>{contract.name}</div><div className="ck-quiet">{plural(contract.inputs.length, 'skin')}, saved {formatRelative(contract.savedAt)}</div></div>
          <Button size="sm" onClick={() => onOpen(contract)}>Open</Button>
          <IconButton icon="trash" size="sm" label={`Delete ${contract.name}`} onClick={() => onForget(contract.id)} />
        </li>
      ))}
    </ul>
  );
}

