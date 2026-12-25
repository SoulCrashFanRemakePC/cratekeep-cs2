import { session } from 'electron';
import { MARKET_DATA_HOSTS, STEAM_MARKET_HOST, type FetchLike } from '@cratekeep/market-data';

/**
 * How market data leaves this machine, and with nothing about the person on it.
 *
 * Steam is asked through Node's own `fetch`, which holds no cookies at all, so the answer is what
 * anybody would be given. The marketplaces are asked through Chromium's stack, because Skinport answers
 * only a client that speaks Brotli to it the way a browser does; that goes through a partition of its
 * own, in memory, with credentials omitted. The hosts are the ones compiled into the package, over
 * HTTPS, and a redirect is refused: following one would let the answer choose the host.
 */
const PARTITION = 'cratekeep-prices';

export const marketFetch: FetchLike = async (url, init) => {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !MARKET_DATA_HOSTS.has(parsed.hostname)) throw new Error(`market-data: refused ${parsed.protocol}//${parsed.hostname}`);
  const signal = init.signal ? { signal: init.signal } : {};
  if (parsed.hostname === STEAM_MARKET_HOST) {
    const response = await fetch(url, { headers: init.headers, redirect: 'error', ...signal });
    return { status: response.status, headers: response.headers, text: () => response.text() };
  }
  const response = await session.fromPartition(PARTITION, { cache: false }).fetch(url, { headers: init.headers, credentials: 'omit', redirect: 'error', ...signal });
  return { status: response.status, headers: response.headers, text: () => response.text() };
};
