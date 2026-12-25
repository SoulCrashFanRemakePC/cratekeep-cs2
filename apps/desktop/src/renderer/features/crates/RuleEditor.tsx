import React, { useEffect, useMemo, useState } from 'react';
import { EMPTY_MATCH, type Crate, type RuleDraft, type RuleMatch, type RulePlan, type StorageRule } from '../../../shared/workshop.js';
import { Button, Field, IconButton, Modal, Notice, Select, Spinner, Switch } from '../../components/ui.js';
import { plural } from '../../lib/labels.js';
import { failureText, workshop } from '../../lib/workshop.js';
import { PlanMoves, PlanNotes } from './CratesView.js';
import { describeMatch, kindWord } from './rule-words.js';

const CATEGORIES = ['Container', 'Sticker', 'Charm', 'Graffiti', 'Patch', 'Agent', 'Music Kit', 'Rifle', 'Pistol', 'SMG', 'Heavy', 'Knife', 'Gloves', 'Key'];
const RARITIES = ['Consumer Grade', 'Industrial Grade', 'Mil-Spec Grade', 'Restricted', 'Classified', 'Covert', 'High Grade', 'Remarkable', 'Exotic', 'Extraordinary', 'Contraband'];

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

type Numbers = { minFloat: string; maxFloat: string; minPrice: string; maxPrice: string; keep: string };

const asText = (value: number | null, scale = 1): string => (value === null ? '' : String(value / scale));
const asNumber = (text: string): number | null | undefined => {
  if (text.trim() === '') return null;
  const number = Number(text.replace(',', '.'));
  return Number.isFinite(number) && number >= 0 ? number : undefined;
};

/**
 * One rule: what to take, where to put it, how much to leave out. What it would do right now is worked
 * out beside the form as it is filled in, so a rule is never saved on trust.
 */
export function RuleEditor({ rule, crates, accounts, onClose, onSaved }: {
  rule: StorageRule | null;
  crates: readonly Crate[];
  accounts: ReadonlyArray<{ id: string; name: string }>;
  onClose: () => void;
  onSaved: () => void;
}): React.JSX.Element {
  const [name, setName] = useState(rule?.name ?? '');
  const [accountId, setAccountId] = useState(rule?.accountId ?? crates[0]?.accountId ?? accounts[0]?.id ?? '');
  const own = crates.filter((crate) => crate.accountId === accountId);
  const [caskets, setCaskets] = useState<string[]>(rule?.casketIds ?? []);
  const [match, setMatch] = useState<RuleMatch>(rule?.match ?? EMPTY_MATCH);
  const [words, setWords] = useState((rule?.match.words ?? []).join(', '));
  const [numbers, setNumbers] = useState<Numbers>({
    minFloat: asText(rule?.match.minFloat ?? null), maxFloat: asText(rule?.match.maxFloat ?? null),
    minPrice: asText(rule?.match.minCents ?? null, 100), maxPrice: asText(rule?.match.maxCents ?? null, 100), keep: String(rule?.keep ?? 0)
  });
  const [auto, setAuto] = useState(rule?.auto ?? false);
  const [plan, setPlan] = useState<{ state: 'idle' | 'reading' | 'ready' | 'failed'; plan: RulePlan | null; error: string | null }>({ state: 'idle', plan: null, error: null });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const read = useMemo((): { draft: RuleDraft | null; problem: string | null } => {
    const minFloat = asNumber(numbers.minFloat); const maxFloat = asNumber(numbers.maxFloat);
    const minPrice = asNumber(numbers.minPrice); const maxPrice = asNumber(numbers.maxPrice); const keep = asNumber(numbers.keep);
    if (minFloat === undefined || maxFloat === undefined || (minFloat ?? 0) > 1 || (maxFloat ?? 0) > 1) return { draft: null, problem: 'A float is a number from 0 to 1.' };
    if (minPrice === undefined || maxPrice === undefined) return { draft: null, problem: 'A price is a number, like 2.50.' };
    if (keep === undefined || keep === null || !Number.isInteger(keep) || keep > 1_000) return { draft: null, problem: 'How many to leave out is a whole number.' };
    const full: RuleMatch = {
      ...match, words: words.split(',').map((word) => word.trim()).filter(Boolean).slice(0, 24), minFloat, maxFloat,
      minCents: minPrice === null ? null : Math.round(minPrice * 100), maxCents: maxPrice === null ? null : Math.round(maxPrice * 100)
    };
    const empty = full.words.length + full.categories.length + full.rarities.length + full.collections.length === 0 && full.quality === 'any'
      && [full.minFloat, full.maxFloat, full.minCents, full.maxCents].every((value) => value === null);
    if (empty) return { draft: null, problem: 'Say which items to take.' };
    if (caskets.length === 0) return { draft: null, problem: 'Choose a crate to put them in.' };
    return { draft: { id: rule?.id ?? null, name: name.trim() || describeMatch(full).slice(0, 60), accountId, casketIds: caskets, match: full, keep, auto }, problem: null };
  }, [accountId, auto, caskets, match, name, numbers, rule, words]);

  // The plan follows the form a moment behind, so a typed word is one question and not one a letter.
  const planKey = read.draft === null ? null : JSON.stringify({ ...read.draft, name: 'x', auto: false });
  useEffect(() => {
    if (planKey === null || read.draft === null) { setPlan({ state: 'idle', plan: null, error: null }); return undefined; }
    let live = true;
    const draft = read.draft;
    setPlan((current) => ({ ...current, state: 'reading' }));
    const timer = setTimeout(() => {
      workshop.planDraft(draft)
        .then((next) => { if (live) setPlan({ state: 'ready', plan: next, error: null }); })
        .catch((failure: unknown) => { if (live) setPlan({ state: 'failed', plan: null, error: failureText(failure) }); });
    }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [planKey]);

  const toggle = (part: 'categories' | 'rarities', value: string): void =>
    setMatch((current) => ({ ...current, [part]: current[part].includes(value) ? current[part].filter((entry) => entry !== value) : [...current[part], value] }));
  const number = (key: keyof Numbers, label: string, placeholder: string): React.JSX.Element => (
    <input className="input" inputMode="decimal" aria-label={label} placeholder={placeholder} value={numbers[key]} onChange={(event) => setNumbers({ ...numbers, [key]: event.target.value })} />
  );
  const save = async (): Promise<void> => {
    if (read.draft === null) return;
    setSaving(true);
    setError(null);
    try {
      await workshop.saveRule(read.draft);
      onSaved();
    } catch (failure) {
      setError(failureText(failure));
      setSaving(false);
    }
  };

  return (
    <Modal open title={rule ? `Edit ${rule.name}` : 'New rule'} onClose={onClose} dismissable={!saving} footer={(
      <>
        <span className="ck-quiet grow">{read.problem}</span>
        <Button disabled={saving} onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={saving} disabled={read.draft === null} onClick={() => void save()}>Save rule</Button>
      </>
    )}>
      <div className="ck-editor">
        <div className="ck-editor-form">
          <Field label="Name" hint="Left empty, it is named for what it takes.">
            <input className="input" value={name} maxLength={60} autoFocus onChange={(event) => setName(event.target.value)} />
          </Field>
          {accounts.length > 1 ? (
            <Field label="Account">
              <Select label="Account" value={accountId} onChange={(next) => { setAccountId(next); setCaskets([]); }}>
                {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
              </Select>
            </Field>
          ) : null}
          <fieldset className="ck-fieldset">
            <legend>Take</legend>
            <div className="ck-picks">{CATEGORIES.map((category) => (
              <button key={category} type="button" className="pill" data-selected={match.categories.includes(category)} aria-pressed={match.categories.includes(category)} onClick={() => toggle('categories', category)}>{capital(kindWord(category))}</button>
            ))}</div>
          </fieldset>
          <Field label="With a name containing" hint="Separate several with commas; any one of them will do.">
            <input className="input" value={words} placeholder="Copenhagen 2024, Holo" onChange={(event) => setWords(event.target.value)} />
          </Field>
          <details className="ck-more" open={match.rarities.length > 0 || match.quality !== 'any' || numbers.minFloat !== '' || numbers.maxFloat !== '' || numbers.minPrice !== '' || numbers.maxPrice !== ''}>
            <summary>Rarity, wear and price</summary>
            <div className="ck-picks">{RARITIES.map((rarity) => (
              <button key={rarity} type="button" className="pill" data-selected={match.rarities.includes(rarity)} aria-pressed={match.rarities.includes(rarity)} onClick={() => toggle('rarities', rarity)}>{rarity}</button>
            ))}</div>
            <div className="ck-pair">
              <Field label="Kind">
                <Select label="Kind" value={match.quality} onChange={(quality) => setMatch({ ...match, quality: quality as RuleMatch['quality'] })}>
                  <option value="any">Any</option><option value="normal">Plain only</option><option value="stattrak">StatTrak™ only</option><option value="souvenir">Souvenir only</option>
                </Select>
              </Field>
              <Field label="Float"><span className="ck-range">{number('minFloat', 'Lowest float', '0')}<span>to</span>{number('maxFloat', 'Highest float', '1')}</span></Field>
              <Field label="Price in US dollars"><span className="ck-range">{number('minPrice', 'Lowest price', 'any')}<span>to</span>{number('maxPrice', 'Highest price', 'any')}</span></Field>
            </div>
          </details>
          <fieldset className="ck-fieldset">
            <legend>Put them in</legend>
            <ol className="ck-into">
              {caskets.map((id, index) => (
                <li key={id}><span className="grow">{own.find((crate) => crate.casketId === id)?.label ?? 'A crate that is gone'}{index > 0 ? <span className="ck-quiet"> when the one before is full</span> : null}</span>
                  <IconButton icon="x" size="sm" label="Take this crate off the rule" onClick={() => setCaskets(caskets.filter((entry) => entry !== id))} /></li>
              ))}
            </ol>
            {own.some((crate) => !caskets.includes(crate.casketId)) ? (
              <Select label="Add a crate" value="" onChange={(id) => { if (id) setCaskets([...caskets, id]); }}>
                <option value="">{caskets.length === 0 ? 'Choose a crate' : 'Add another for when it is full'}</option>
                {own.filter((crate) => !caskets.includes(crate.casketId)).map((crate) => <option key={crate.casketId} value={crate.casketId}>{crate.label} ({(crate.capacity - crate.count).toLocaleString()} free)</option>)}
              </Select>
            ) : null}
          </fieldset>
          <Field label="Leave out" hint="How many of each item stay in the inventory.">{number('keep', 'How many of each to leave out', '0')}</Field>
          <Switch checked={auto} onChange={setAuto} label="Run by itself" hint="When new items arrive, once the inventory has been still for a moment. The app has to be open or in the tray." />
          {error ? <Notice tone="error" role="alert">{error}</Notice> : null}
        </div>
        <aside className="ck-editor-plan" aria-live="polite">
          <h3 className="ck-h3">Right now it would move {plan.plan ? <span className="num">{plural(plan.plan.quantity, 'item')}</span> : '…'} {plan.state === 'reading' ? <Spinner size={12} /> : null}</h3>
          {plan.state === 'idle' ? <p className="ck-quiet">{read.problem}</p> : null}
          {plan.error ? <Notice tone="error">{plan.error}</Notice> : null}
          {plan.plan ? <><PlanMoves moves={plan.plan.moves} /><PlanNotes plan={plan.plan} /></> : null}
        </aside>
      </div>
    </Modal>
  );
}
