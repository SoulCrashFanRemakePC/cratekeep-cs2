import { VENUES } from '@cratekeep/market-data';
import type { PriceSource } from '../../../shared/api.js';
import type { PortfolioValuation } from '../../../shared/market.js';
import { formatClock } from '../../lib/time.js';

/**
 * The Prices evidence line: where the prices came from and what the fill is doing, with the rate
 * when the governor has lowered it. The rate is said because a slow fill with no reason given reads
 * as a broken one. A snapshot in use is said first, because then the fill is only the remainder.
 */
export function fillLabel(answer: Pick<PortfolioValuation, 'fill' | 'status' | 'prices'>): string {
  return booksLabel(answer);
}

function booksLabel(answer: Pick<PortfolioValuation, 'fill' | 'status' | 'prices'>): string {
  const { status } = answer;
  const slowed = status.offeredRps < status.fillRps ? ` · slowed to ${status.offeredRps} rps by latency` : '';
  const snapshot = answer.prices ? `${sourceName(answer.prices.source)} list of ${time(answer.prices.fetchedAt)}, ${plural(answer.prices.coveredKinds, 'kind')}` : null;
  const rest = (() => {
    switch (answer.fill) {
      case 'filling': return (status.fillTotal > 0 ? `reading ${status.fillDone.toLocaleString()} of ${status.fillTotal.toLocaleString()} kinds` : 'reading') + slowed;
      case 'complete': return `read · ${status.reads.toLocaleString()} reads this session${slowed}`;
      case 'stopped': return `paused by Steam until ${status.stoppedUntil ? time(status.stoppedUntil) : 'later'}`;
      case 'slowed': return `paused a minute for latency${status.slowedUntil ? `, until ${time(status.slowedUntil)}` : ''}`;
      case 'paused': return 'paused while the window was hidden';
      default: return 'idle';
    }
  })();
  if (snapshot === null) return rest;
  if (answer.prices!.bookKinds === 0 && status.fillTotal === 0) return snapshot;
  return `${snapshot}; ${answer.prices!.bookKinds > 0 ? `${plural(answer.prices!.bookKinds, 'kind')} from Steam, ` : ''}${rest}`;
}

/** The Prices chip's few characters: the snapshot's hour when one is in use, else the fill's state. */
export function shortFill(answer: Pick<PortfolioValuation, 'fill' | 'status' | 'prices'>): string {
  if (answer.prices && answer.prices.source !== 'steam') return `${sourceName(answer.prices.source)} ${time(answer.prices.fetchedAt)}`;
  const { status } = answer;
  switch (answer.fill) {
    case 'filling': return status.fillTotal > 0 ? `${status.fillDone.toLocaleString()} / ${status.fillTotal.toLocaleString()}` : 'reading';
    case 'stopped': return 'paused by Steam';
    case 'slowed': return 'slowed';
    case 'paused': return 'paused';
    case 'complete': return 'read';
    default: return 'idle';
  }
}

/**
 * What the fill has left to do, said in place of a figure that is not shown yet. Only the books: the 
 */
export function pricingProgress(answer: Pick<PortfolioValuation, 'fill' | 'status'>): string {
  const { status } = answer;
  if (answer.fill === 'stopped') return 'Pricing paused by Steam';
  if (status.fillTotal > 0) return `Pricing ${status.fillDone.toLocaleString()} of ${status.fillTotal.toLocaleString()} kinds`;
  return 'Pricing…';
}

function time(iso: string): string {
  return formatClock(iso);
}

function plural(count: number, noun: string): string {
  return `${count.toLocaleString()} ${noun}${count === 1 ? '' : 's'}`;
}

function sourceName(source: PriceSource): string {
  return source === 'lowest' ? 'Lowest' : VENUES[source].short;
}
