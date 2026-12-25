import type { RuleMatch, StorageRule } from '../../../shared/workshop.js';

const KINDS: Readonly<Record<string, string>> = {
  Container: 'cases', Sticker: 'stickers', Graffiti: 'graffiti', Patch: 'patches', Charm: 'charms', Agent: 'agents', 'Music Kit': 'music kits', Key: 'keys', Tool: 'tools', Collectible: 'collectibles',
  Pistol: 'pistols', Rifle: 'rifles', SMG: 'SMGs', Heavy: 'heavy weapons', Knife: 'knives', Gloves: 'gloves', Equipment: 'equipment'
};
export const kindWord = (category: string): string => KINDS[category] ?? category.toLowerCase();

export function listed(words: readonly string[], joiner: 'and' | 'or' = 'and'): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} ${joiner} ${words[words.length - 1]!}`;
}

const usd = (cents: number): string => `$${(cents / 100).toFixed(2).replace(/\.00$/, '')}`;

/** What a rule takes, as a person would say it: "Mil-Spec Grade rifles under $3". */
export function describeMatch(match: RuleMatch): string {
  const parts: string[] = [];
  if (match.quality !== 'any') parts.push(match.quality === 'stattrak' ? 'StatTrak™' : match.quality === 'souvenir' ? 'Souvenir' : 'plain');
  if (match.rarities.length > 0) parts.push(listed(match.rarities, 'or'));
  parts.push(match.categories.length > 0 ? listed(match.categories.map(kindWord)) : 'items');
  if (match.words.length > 0) parts.push(`named ${listed(match.words.map((word) => `“${word}”`), 'or')}`);
  if (match.collections.length > 0) parts.push(`from ${match.collections.length === 1 ? 'one collection' : `${match.collections.length} collections`}`);
  if (match.minFloat !== null && match.maxFloat !== null) parts.push(`with a float of ${match.minFloat} to ${match.maxFloat}`);
  else if (match.minFloat !== null) parts.push(`with a float of ${match.minFloat} or more`);
  else if (match.maxFloat !== null) parts.push(`with a float of ${match.maxFloat} or less`);
  if (match.minCents !== null && match.maxCents !== null) parts.push(`worth ${usd(match.minCents)} to ${usd(match.maxCents)}`);
  else if (match.minCents !== null) parts.push(`worth ${usd(match.minCents)} or more`);
  else if (match.maxCents !== null) parts.push(`worth ${usd(match.maxCents)} or less`);
  const text = parts.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function describeRule(rule: Pick<StorageRule, 'match' | 'casketIds' | 'keep'>, labelOf: (casketId: string) => string): string {
  const into = rule.casketIds.map(labelOf);
  const where = into.length === 1 ? into[0]! : `${into[0]!}, then ${listed(into.slice(1))}`;
  return `${describeMatch(rule.match)} into ${where}${rule.keep > 0 ? `, keeping ${rule.keep} of each out` : ''}.`;
}
