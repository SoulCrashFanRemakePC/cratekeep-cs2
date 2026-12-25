import { net } from 'electron';
import { CSFLOAT_SCHEMA_URL, isCatalogueUrl } from '@cratekeep/catalogue';
import { desktopUserAgent } from '../release/fetch.js';

/** The open item dataset, through Chromium's stack, and nothing else on that host. No cookie, no account. */
export function catalogueFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (!isCatalogueUrl(url)) return Promise.reject(new Error(`catalogue: refused ${url.hostname}${url.pathname}`));
  const headers = new Headers(init?.headers);
  headers.set('User-Agent', desktopUserAgent());
  return net.fetch(url.toString(), { ...init, headers }) as Promise<Response>;
}

/**
 * CSFloat's public item catalogue (`csfloat-kinds.ts`), by the same network stack, and that one
 * URL only: nothing else on CSFloat is main's to read — the account's own routes are the engine
 * runtime's, through the adapter and the account's key, and this request carries no key at all.
 */
export function csfloatSchemaFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.toString() !== CSFLOAT_SCHEMA_URL) return Promise.reject(new Error(`csfloat schema: refused ${url.toString()}`));
  return net.fetch(url.toString(), init) as Promise<Response>;
}
