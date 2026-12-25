import { cachedImageUrl, marketHashName, type Catalogue, type CatalogueEntry } from '@cratekeep/catalogue';
import type { ContractInput, ContractSkin } from '../../shared/workshop.js';
import { COVERT_TIER, tierOf, type ContractRules, type MathInput, type OutcomeSkin } from './tradeup-math.js';
import { qualityOf } from './rules.js';

/**
 * The catalogue as a contract reads it: which skins each collection has at each grade, and which
 * knives and gloves each case hides. Built once per catalogue generation.
 */
export class SkinIndex {
  private builtFor: string | null = null;
  /** `collection:tier:stattrak` to the skins there. */
  private pools = new Map<string, OutcomeSkin[]>();

  constructor(private readonly catalogue: Catalogue) {}

  skin(entry: CatalogueEntry): OutcomeSkin {
    const collection = this.catalogue.collection(entry.collectionId);
    const quality = qualityOf(entry.marketHashNameBase);
    return {
      key: entry.key, name: entry.phase ? `${entry.marketHashNameBase} (${entry.phase})` : entry.marketHashNameBase, imageUrl: cachedImageUrl(entry.image),
      rarity: entry.rarity, collection: collection ? { id: collection.id, name: collection.name } : null,
      minFloat: entry.minFloat ?? 0, maxFloat: entry.maxFloat ?? 1, stattrak: quality === 'stattrak', souvenir: quality === 'souvenir'
    };
  }

  /** The market name a skin sells under at a float; a skin with no wear has the one name. */
  nameAt(key: string, float: number): string | null {
    const found = this.catalogue.lookup(key);
    return found.kind === 'entry' ? marketHashName(found.entry, float) : null;
  }

  rules(priceOf: (name: string) => number | null): ContractRules {
    this.build();
    return {
      outcomesOf: (collectionId, tier, stattrak) => this.pools.get(tier === COVERT_TIER ? `${collectionId}:gold:${stattrak}` : `${collectionId}:${tier + 1}:${stattrak}`) ?? [],
      priceAt: (skin, float) => {
        const name = this.nameAt(skin.key, float) ?? skin.name;
        return { marketHashName: name, priceCents: priceOf(name) };
      }
    };
  }

  /** A contract's input with everything the sums need, or null for a key the catalogue does not hold. */
  input(raw: ContractInput, priceOf: (name: string) => number | null): MathInput | null {
    const found = this.catalogue.lookup(raw.key);
    if (found.kind !== 'entry') return null;
    const skin = this.skin(found.entry);
    const float = Math.min(skin.maxFloat, Math.max(skin.minFloat, raw.float));
    const name = marketHashName(found.entry, float) ?? skin.name;
    return { ...skin, float, marketHashName: name, priceCents: priceOf(name), tier: tierOf(skin.rarity?.id), costCents: raw.costCents };
  }

  /** Skins by name for the planner, the ones that trade up to something only. */
  search(text: string, tier: number | null, stattrak: boolean | null, priceOf: (name: string) => number | null): ContractSkin[] {
    this.build();
    const words = text.normalize('NFKD').toLowerCase().split(/\s+/).filter(Boolean);
    const out: ContractSkin[] = [];
    for (const entry of this.catalogue.all()) {
      const own = tierOf(entry.rarity?.id);
      if (own === null || entry.collectionId === null || (tier !== null && own !== tier)) continue;
      const skin = this.skin(entry);
      if (skin.souvenir || (stattrak !== null && skin.stattrak !== stattrak)) continue;
      if (!words.every((word) => `${skin.name} ${skin.collection?.name ?? ''}`.normalize('NFKD').toLowerCase().includes(word))) continue;
      if ((this.pools.get(own === COVERT_TIER ? `${entry.collectionId}:gold:${skin.stattrak}` : `${entry.collectionId}:${own + 1}:${skin.stattrak}`) ?? []).length === 0) continue;
      // A middling float to start from: a third of the way through the skin's own range.
      const float = Math.round((skin.minFloat + (skin.maxFloat - skin.minFloat) / 3) * 1_000) / 1_000;
      const name = marketHashName(entry, float) ?? skin.name;
      out.push({ ...skin, float, marketHashName: name, priceCents: priceOf(name) });
      if (out.length >= 60) break;
    }
    return out;
  }

  private build(): void {
    const status = this.catalogue.status();
    const generation = `${status.revision ?? ''}:${status.entries}`;
    if (generation === this.builtFor) return;
    this.pools = new Map();
    const add = (key: string, skin: OutcomeSkin): void => { this.pools.set(key, [...(this.pools.get(key) ?? []), skin]); };
    for (const entry of this.catalogue.all()) {
      const tier = tierOf(entry.rarity?.id);
      if (tier === null || entry.collectionId === null || !entry.wearSuffixed) continue;
      const skin = this.skin(entry);
      if (!skin.souvenir) add(`${entry.collectionId}:${tier}:${skin.stattrak}`, skin);
    }
    for (const pool of this.catalogue.goldPools()) {
      for (const item of pool.items) {
        for (const stattrak of [false, true]) {
          const found = this.catalogue.lookup(`${item.defIndex}:${item.paintIndex ?? ''}:3:${stattrak ? '81=0' : ''}`);
          if (found.kind === 'entry') add(`${pool.collectionId}:gold:${stattrak}`, this.skin(found.entry));
        }
      }
    }
    this.builtFor = generation;
  }
}
