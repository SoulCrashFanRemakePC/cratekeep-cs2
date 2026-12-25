import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MarketRow } from '../../shared/workshop.js';
import { formatUsd } from '../lib/labels.js';
import { workshop } from '../lib/workshop.js';
import { Icon, type IconName } from './Icon.js';
import { Thumbnail } from './ui.js';

export type PaletteAction = { id: string; label: string; hint: string; icon: IconName; run: () => void };
type Row = { kind: 'action'; action: PaletteAction } | { kind: 'item'; item: MarketRow };

/**
 * The one search box, in the title bar: type a page, an account or any item in the game and press
 * Enter. Ctrl+K opens it from anywhere.
 */
export function CommandPalette({ pages, demo, onOpenItem }: { pages: readonly PaletteAction[]; demo: boolean; onOpenItem: (name: string) => void }): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [items, setItems] = useState<MarketRow[]>([]);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const before = useRef<HTMLElement | null>(null);
  const slot = typeof document === 'undefined' ? null : document.getElementById('titlebar-slot');

  const close = useCallback((): void => { setOpen(false); setText(''); setItems([]); before.current?.focus(); }, []);
  const show = useCallback((): void => { before.current = document.activeElement as HTMLElement | null; setOpen(true); setAt(0); }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') { event.preventDefault(); if (open) close(); else show(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close, show]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);

  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  useEffect(() => {
    if (text.trim().length < 2) { setItems([]); return undefined; }
    let live = true;
    const timer = setTimeout(() => {
      workshop.market({ search: text.trim(), category: null, scope: 'all', accountIds: [], minCents: null, maxCents: null, minUnits: 0, sort: 'volume', direction: 'desc', offset: 0, limit: 8 })
        .then((answer) => { if (live) setItems(answer.rows); }).catch(() => undefined);
    }, 120);
    return () => { live = false; clearTimeout(timer); };
  }, [text]);

  const rows = useMemo((): Row[] => [
    ...pages.filter((action) => words.every((word) => `${action.label} ${action.hint}`.toLowerCase().includes(word))).slice(0, words.length === 0 ? 20 : 5).map((action): Row => ({ kind: 'action', action })),
    ...items.map((item): Row => ({ kind: 'item', item }))
  ], [pages, text, items]);
  const chosen = Math.min(at, Math.max(0, rows.length - 1));
  const run = (row: Row | undefined): void => {
    if (!row) return;
    close();
    if (row.kind === 'action') row.action.run(); else onOpenItem(row.item.name);
  };
  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); setAt(Math.min(rows.length - 1, chosen + 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setAt(Math.max(0, chosen - 1)); }
    else if (event.key === 'Enter') { event.preventDefault(); run(rows[chosen]); }
  };

  return (
    <>
      {slot ? createPortal(
        <button type="button" className="ck-seek" onClick={show} aria-haspopup="dialog" aria-label="Search items and pages">
          <Icon name="search" size={14} /><span>Search items and pages</span><kbd>Ctrl K</kbd>
        </button>, slot) : null}
      {demo && slot ? createPortal(<div className="ck-demo-mark">Demo<span>. The accounts are made up; the prices are real.</span></div>, document.body) : null}
      {open ? createPortal(
        <div className="ck-palette-root">
          <div className="ck-palette-scrim" onClick={close} />
          <div className="ck-palette" role="dialog" aria-modal="true" aria-label="Search items and pages">
            <div className="ck-palette-input">
              <Icon name="search" size={16} />
              <input ref={input} value={text} placeholder="An item, a page or an account" spellCheck={false} role="combobox" aria-expanded aria-controls="ck-palette-list"
                aria-activedescendant={rows.length > 0 ? `ck-row-${chosen}` : undefined} onChange={(event) => { setText(event.target.value); setAt(0); }} onKeyDown={onKeyDown} />
            </div>
            <ul id="ck-palette-list" role="listbox">
              {rows.map((row, index) => (
                <li key={row.kind === 'action' ? row.action.id : row.item.name} id={`ck-row-${index}`} role="option" aria-selected={index === chosen} onMouseMove={() => { if (index !== chosen) setAt(index); }} onClick={() => run(row)}>
                  {row.kind === 'action' ? <><span className="ck-palette-icon"><Icon name={row.action.icon} size={16} /></span><span>{row.action.label}</span><span className="ck-quiet ellipsis">{row.action.hint}</span></>
                    : <><Thumbnail url={row.item.imageUrl} name={row.item.name} size={28} /><span className="grow ellipsis">{row.item.name}</span>{row.item.held > 0 ? <span className="ck-quiet num">{row.item.held} held</span> : null}{row.item.lowest ? <span className="num">{formatUsd(row.item.lowest.cents)}</span> : null}</>}
                </li>
              ))}
              {rows.length === 0 ? <li className="ck-palette-none">Nothing by that name</li> : null}
            </ul>
          </div>
        </div>, document.body) : null}
    </>
  );
}
