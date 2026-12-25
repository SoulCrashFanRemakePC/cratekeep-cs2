import React, { useEffect, useMemo, useState } from 'react';
import type { Crate, PlannedMove, RulePlan, StorageRule } from '../../../shared/workshop.js';
import { Icon } from '../../components/Icon.js';
import { PageHeader } from '../../components/PageHeader.js';
import { Button, Empty, IconButton, Modal, Notice, Spinner, Thumbnail } from '../../components/ui.js';
import { formatRelative, plural } from '../../lib/labels.js';
import { formatAmount } from '../../lib/money.js';
import { INVENTORY_SURFACES, contentParts, failureText, useRead, workshop } from '../../lib/workshop.js';
import { engine } from '../../lib/engine.js';
import { RuleEditor } from './RuleEditor.js';
import { describeRule } from './rule-words.js';

type Account = { id: string; name: string };

/**
 * Storage units as crates, and the rules that fill them.
 *
 * A crate is drawn as what it is: a thousand places, some of them taken, coloured by what kind of
 * thing is in them. The rules underneath read as sentences, run top to bottom, and never move
 * anything before showing what they would move.
 */
export function CratesView({ accountIds, accounts, onOpenItem }: {
  accountIds: readonly string[];
  accounts: readonly Account[];
  onOpenItem: (name: string) => void;
}): React.JSX.Element {
  const key = accountIds.join('\0');
  const crates = useRead(`crates:${key}`, () => workshop.crates(accountIds), [...INVENTORY_SURFACES, 'market']);
  const rules = useRead('rules', () => workshop.rules());
  const runs = useRead('runs', () => workshop.ruleRuns());
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<StorageRule | 'new' | null>(null);
  const [plan, setPlan] = useState<{ plan: RulePlan; ruleId: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  // Good news has a use for a few seconds; an error stays until something else is done.
  useEffect(() => {
    if (message?.tone !== 'success') return undefined;
    const timer = setTimeout(() => setMessage(null), 10_000);
    return () => clearTimeout(timer);
  }, [message]);

  const nameOf = (id: string): string => accounts.find((account) => account.id === id)?.name ?? id;
  const several = accountIds.length > 1;
  const shownRules = useMemo(() => (rules.value ?? []).filter((rule) => accountIds.includes(rule.accountId)), [rules.value, key]);
  const labels = useMemo(() => new Map((crates.value?.crates ?? []).map((crate) => [crate.casketId, crate.label])), [crates.value]);
  const list = crates.value?.crates ?? [];
  const stored = list.reduce((sum, crate) => sum + crate.count, 0);
  const worth = list.reduce((sum, crate) => sum + (crate.value.cents ?? 0), 0);

  const preview = async (ruleId: string | null): Promise<void> => {
    setBusy(ruleId ?? 'all');
    setMessage(null);
    try {
      setPlan({ plan: await workshop.planRules(accountIds, ruleId ?? undefined), ruleId });
    } catch (failure) {
      setMessage({ tone: 'error', text: failureText(failure) });
    } finally {
      setBusy(null);
    }
  };
  const run = async (): Promise<void> => {
    if (!plan) return;
    setBusy('run');
    try {
      const outcome = await workshop.runRules(accountIds, plan.ruleId ?? undefined);
      setMessage(outcome.error ? { tone: 'error', text: outcome.error } : { tone: 'success', text: `Putting away ${plural(outcome.quantity, 'item')}. Follow or stop it from the work button at the top right.` });
      setPlan(null);
    } catch (failure) {
      setMessage({ tone: 'error', text: failureText(failure) });
    } finally {
      setBusy(null);
    }
  };
  const act = (work: () => Promise<unknown>): void => {
    setMessage(null);
    work().then(() => rules.reload()).catch((failure: unknown) => setMessage({ tone: 'error', text: failureText(failure) }));
  };
  const reorder = (index: number, by: -1 | 1): void => {
    const ids = shownRules.map((rule) => rule.id);
    const other = index + by;
    if (other < 0 || other >= ids.length) return;
    [ids[index], ids[other]] = [ids[other]!, ids[index]!];
    act(() => workshop.orderRules([...ids, ...(rules.value ?? []).filter((rule) => !accountIds.includes(rule.accountId)).map((rule) => rule.id)]));
  };

  return (
    <div className="ck-page" data-testid="crates-page">
      <PageHeader actions={(
        <>
          <Button icon="plus" onClick={() => setEditing('new')} disabled={list.length === 0}>New rule</Button>
          <Button variant="primary" icon="archive" loading={busy === 'all'} disabled={shownRules.length === 0} onClick={() => void preview(null)}>Put away</Button>
        </>
      )} />
      {message ? <Notice tone={message.tone} role="status">{message.text}</Notice> : null}
      {crates.error ? <Notice tone="error" role="alert">{crates.error}</Notice> : null}

      {crates.value === null ? (crates.loading ? <div className="ck-waiting"><Spinner size={18} label="Opening the crates" /></div> : null) : list.length === 0 ? (
        <Empty icon="archive" title="No storage units yet" hint="Buy one in the game's store, give it a name, and it appears here." />
      ) : (
        <section aria-label="Storage units">
          <p className="ck-lede">
            <strong className="num">{stored.toLocaleString()}</strong> items in {plural(list.length, 'crate')}
            {crates.value.base ? <>, worth about <strong className="num">{formatAmount(worth, crates.value.base)}</strong></> : null}.{' '}
            <strong className="num">{crates.value.loose.toLocaleString()}</strong> more are loose in the inventory.
          </p>
          <ul className="ck-crates">
            {list.map((crate) => {
              const id = `${crate.accountId}:${crate.casketId}`;
              return (
                <CrateRow key={id} crate={crate} base={crates.value!.base} account={several ? nameOf(crate.accountId) : null} open={open === id}
                  onToggle={() => setOpen(open === id ? null : id)} onOpenItem={onOpenItem} onError={(text) => setMessage({ tone: 'error', text })} />
              );
            })}
          </ul>
          <Key crates={list} />
        </section>
      )}

      <section aria-labelledby="rules-title">
        <h2 className="ck-h2" id="rules-title">Rules</h2>
        {shownRules.length === 0 ? (
          <p className="ck-quiet">A rule puts things away for you: every case into one crate, cheap stickers into another. Make one and it shows what it would move before it moves anything.</p>
        ) : (
          <ol className="ck-rules">
            {shownRules.map((rule, index) => (
              <li key={rule.id} className="ck-rule">
                <div className="ck-rule-order">
                  <IconButton icon="chevron-up" size="sm" label={`Move ${rule.name} up`} disabled={index === 0} onClick={() => reorder(index, -1)} />
                  <IconButton icon="chevron-down" size="sm" label={`Move ${rule.name} down`} disabled={index === shownRules.length - 1} onClick={() => reorder(index, 1)} />
                </div>
                <div className="grow">
                  <div className="ck-rule-name">{rule.name}{rule.auto ? <span className="ck-tag"><Icon name="refresh" size={11} /> Runs by itself</span> : null}</div>
                  <div className="ck-rule-words">{describeRule(rule, (casket) => labels.get(casket) ?? 'a crate that is gone')}{several ? ` On ${nameOf(rule.accountId)}.` : ''}</div>
                </div>
                <Button size="sm" loading={busy === rule.id} onClick={() => void preview(rule.id)}>See what moves</Button>
                <IconButton icon="pencil" size="sm" label={`Edit ${rule.name}`} onClick={() => setEditing(rule)} />
                <IconButton icon="trash" size="sm" label={`Delete ${rule.name}`} onClick={() => act(() => workshop.deleteRule(rule.id))} />
              </li>
            ))}
          </ol>
        )}
      </section>

      {(runs.value ?? []).some((entry) => accountIds.includes(entry.accountId)) ? (
        <section aria-labelledby="runs-title">
          <h2 className="ck-h2" id="runs-title">Lately</h2>
          <ul className="ck-runs">
            {(runs.value ?? []).filter((entry) => accountIds.includes(entry.accountId)).slice(0, 8).map((entry) => (
              <li key={entry.id} data-error={entry.error !== null || undefined}>
                <span className="ck-runs-when">{formatRelative(entry.at)}</span>
                <span>{entry.error ?? `${entry.summary}${several ? `, on ${nameOf(entry.accountId)}` : ''}`}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <PlanDialog plan={plan?.plan ?? null} running={busy === 'run'} onRun={() => void run()} onClose={() => setPlan(null)} />
      {editing !== null ? (
        <RuleEditor rule={editing === 'new' ? null : editing} crates={list} accounts={accounts.filter((account) => accountIds.includes(account.id))}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); rules.reload(); crates.reload(); }} />
      ) : null}
    </div>
  );
}

/** Fifty cells of twenty places each, filled from the left in the colours of what is inside. */
function CrateBar({ crate }: { crate: Crate }): React.JSX.Element {
  let at = 0;
  const known = crate.contents.reduce((sum, part) => sum + part.quantity, 0);
  const parts = [...contentParts(crate.contents).map((part) => ({ name: part.label, quantity: part.quantity, hue: part.hue })),
    // What the unit says it holds and has not been read yet is drawn as taken, by nothing named.
    ...(crate.count > known ? [{ name: 'Not read yet', quantity: crate.count - known, hue: 'var(--cs-border-strong)' }] : [])];
  const stops = parts.flatMap((part) => {
    const from = (at / crate.capacity) * 100;
    at += part.quantity;
    const to = (at / crate.capacity) * 100;
    return [`${part.hue} ${from}%`, `${part.hue} ${to}%`];
  });
  const end = (at / crate.capacity) * 100;
  return (
    <span className="ck-bar" role="img" aria-label={`${crate.count} of ${crate.capacity} places taken: ${parts.map((part) => `${part.quantity} ${part.name.toLowerCase()}`).join(', ') || 'empty'}`}>
      <span className="ck-bar-fill" style={{ background: `linear-gradient(to right, ${[...stops, `var(--ck-slot) ${end}%`, 'var(--ck-slot) 100%'].join(', ')})` }} />
    </span>
  );
}

function Key({ crates }: { crates: readonly Crate[] }): React.JSX.Element | null {
  const parts = contentParts(crates.flatMap((crate) => crate.contents));
  if (parts.length === 0) return null;
  return <ul className="ck-key" aria-label="Colours">{parts.map((part) => <li key={part.label}><span style={{ background: part.hue }} />{part.label} <b className="num">{part.quantity.toLocaleString()}</b></li>)}</ul>;
}

function CrateRow({ crate, base, account, open, onToggle, onOpenItem, onError }: {
  crate: Crate; base: string; account: string | null; open: boolean; onToggle: () => void; onOpenItem: (name: string) => void; onError: (text: string) => void;
}): React.JSX.Element {
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const rename = async (): Promise<void> => {
    if (name === null || name.trim() === '' || name.trim() === crate.label) { setName(null); return; }
    setSaving(true);
    try {
      await window.trading.invoke({ type: 'storage.rename', accountId: crate.accountId, casketId: crate.casketId, name: name.trim() });
      setName(null);
    } catch (failure) {
      onError(failureText(failure));
    } finally {
      setSaving(false);
    }
  };
  const full = crate.count >= crate.capacity;
  return (
    <li className="ck-crate" data-open={open || undefined}>
      <button type="button" className="ck-crate-face" aria-expanded={open} onClick={onToggle}>
        <span className="ck-crate-name">
          <span className="ellipsis">{crate.label}</span>
          {account ? <span className="ck-crate-account ellipsis">{account}</span> : null}
        </span>
        <CrateBar crate={crate} />
        <span className="ck-crate-count num" data-full={full || undefined}>{crate.count.toLocaleString()}<span> of {crate.capacity.toLocaleString()}</span></span>
        <span className="ck-crate-worth num">{crate.count === 0 ? '' : formatAmount(crate.value.cents, base)}</span>
        <Icon name="chevron-down" size={14} className="ck-crate-turn" />
      </button>
      {open ? (
        <div className="ck-crate-body">
          {crate.top.length === 0 ? <p className="ck-quiet">{crate.count === 0 ? 'Empty.' : 'Its contents have not been read yet. Refresh the account to read them.'}</p> : (
            <ul className="ck-top">
              {crate.top.map((item) => (
                <li key={item.name}>
                  <button type="button" onClick={() => onOpenItem(item.name)} title={`Open ${item.name}`}>
                    <Thumbnail url={item.imageUrl} name={item.name} size={44} />
                    <span className="grow ellipsis">{item.name}</span>
                    <span className="num ck-quiet">{item.quantity.toLocaleString()}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="ck-crate-actions">
            {name === null ? (
              <Button size="sm" icon="pencil" onClick={() => setName(crate.label)}>Rename</Button>
            ) : (
              <form className="inline" onSubmit={(event) => { event.preventDefault(); void rename(); }}>
                <input className="input input-sm" autoFocus aria-label="Crate name" maxLength={20} value={name} disabled={saving} onChange={(event) => setName(event.target.value)} />
                <Button size="sm" type="submit" loading={saving}>Save name</Button>
                <Button size="sm" variant="ghost" disabled={saving} onClick={() => setName(null)}>Cancel</Button>
              </form>
            )}
            <Button size="sm" icon="refresh" onClick={() => { void engine.syncStorage(crate.accountId).catch((failure: unknown) => onError(failureText(failure))); }}>Read again</Button>
            {crate.rules.length > 0 ? <span className="ck-quiet">Filled by {crate.rules.map((rule) => rule.name).join(', ')}</span> : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}

function PlanDialog({ plan, running, onRun, onClose }: { plan: RulePlan | null; running: boolean; onRun: () => void; onClose: () => void }): React.JSX.Element | null {
  if (plan === null) return null;
  return (
    <Modal open title={plan.quantity === 0 ? 'Nothing to put away' : `Put away ${plural(plan.quantity, 'item')}?`} onClose={onClose} dismissable={!running}
      footer={plan.quantity === 0 ? <Button onClick={onClose}>Close</Button> : (
        <>
          <Button disabled={running} onClick={onClose}>Not now</Button>
          <Button variant="primary" loading={running} onClick={onRun}>Put away {plural(plan.quantity, 'item')}</Button>
        </>
      )}>
      <PlanMoves moves={plan.moves} />
      <PlanNotes plan={plan} />
    </Modal>
  );
}

export function PlanMoves({ moves }: { moves: readonly PlannedMove[] }): React.JSX.Element {
  return (
    <div className="ck-plan">
      {moves.map((move) => (
        <div key={`${move.ruleId}:${move.casketId}`} className="ck-plan-move">
          <div className="ck-plan-head"><strong>{move.label}</strong><span className="ck-quiet num">{plural(move.quantity, 'item')}, by {move.ruleName}</span></div>
          <ul>
            {move.items.slice(0, 8).map((item) => (
              <li key={item.name}><Thumbnail url={item.imageUrl} name={item.name} size={28} /><span className="grow ellipsis">{item.name}</span><span className="num">{item.quantity.toLocaleString()}</span></li>
            ))}
          </ul>
          {move.items.length > 8 ? <p className="ck-quiet">and {plural(move.items.length - 8, 'more kind')}</p> : null}
        </div>
      ))}
    </div>
  );
}

export function PlanNotes({ plan }: { plan: RulePlan }): React.JSX.Element {
  return (
    <>
      {plan.quantity === 0 && plan.problems.length === 0 && plan.held === 0 ? <p className="ck-quiet">Everything these rules look for is already in a crate.</p> : null}
      {plan.held > 0 ? <p className="ck-quiet">{plural(plan.held, 'matching item')} {plan.held === 1 ? 'stays' : 'stay'} where {plan.held === 1 ? 'it is' : 'they are'}: listed for sale, or still trade-protected.</p> : null}
      {plan.overflow > 0 ? <Notice tone="warn">{plural(plan.overflow, 'item')} will not fit. Add another crate to the rule, or make room.</Notice> : null}
      {plan.problems.map((problem) => <Notice key={problem.ruleId} tone="warn" title={problem.ruleName}>{problem.reason}</Notice>)}
    </>
  );
}
