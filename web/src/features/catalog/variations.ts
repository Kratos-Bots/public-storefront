import { useSettings } from '@/app/settings.ts';
import type { ListedProduct, Product } from '@/types/catalog.ts';

/** Same test as the Add to cart button: active, and in stock or a pre-order. */
export const canBuy = (p: Product): boolean => p.isActive && (p.inStock || p.isPreorder);

export function useVariationPicker(): boolean {
  return useSettings().features?.variationPicker === true;
}

/** The first member's displayName without its own name at the end; parentName when that does not fit. */
function familyName(first: Product): string {
  if (first.name && first.displayName.endsWith(first.name)) {
    const stem = first.displayName.slice(0, -first.name.length).replace(/[\s\-–—:,|/]+$/, '');
    if (stem) return stem;
  }
  return first.parentName || first.displayName;
}

function fold(parentId: number, members: Product[]): ListedProduct {
  const buyable = members.filter(canBuy);
  const opener = buyable[0] ?? members[0];
  const every = (test: (p: Product) => boolean) => buyable.length > 0 && buyable.every(test);
  const prices = members.map((m) => m.price);
  const positive = prices.filter((n) => n > 0);
  const name = familyName(members[0]);
  const shared = <T,>(pick: (p: Product) => T): T | null =>
    members.every((m) => pick(m) === pick(members[0])) ? pick(members[0]) : null;
  const onEvery = (opener.promotions ?? []).filter((t) => members.every((m) => m.promotions?.some((o) => o.id === t.id)));
  // A folded card is for display and opening, never for adding to the cart: opener-only facts are neutralised.
  return {
    ...opener,
    name, displayName: name, shortDisplayName: null, sku: '',
    price: positive.length ? Math.min(...positive) : 0,
    // Pre-orders are buyable but are not stock: inStock counts only active members that really have some.
    inStock: members.some((m) => m.isActive && m.inStock), isActive: members.some((m) => m.isActive),
    isPreorder: every((m) => m.isPreorder), lowStockAlert: every((m) => m.inStock && m.lowStockAlert),
    promotions: onEvery,
    shortDescription: shared((m) => m.shortDescription), description: shared((m) => m.description),
    pricingTiers: [], minOrderQuantity: null, maxOrderQuantity: null, coas: [], upsellProductIds: [],
    preorderEta: shared((m) => m.preorderEta), provenance: shared((m) => m.provenance),
    excludedFromFreeShipping: members.every((m) => m.excludedFromFreeShipping),
    imageProductId: opener.imageProductId ?? members.find((m) => m.imageProductId != null)?.imageProductId ?? null,
    variationGroup: { parentId, name, members, showFrom: new Set(prices).size > 1 },
  };
}

/**
 * Folds products sharing a parentId into one card at the first member's position. Expects the
 * list already sorted and filtered; a product that is not folded comes back as the same object.
 */
export function groupVariations(sorted: Product[]): ListedProduct[] {
  const families = new Map<number, Product[]>();
  for (const p of sorted) if (p.parentId != null) families.set(p.parentId, [...(families.get(p.parentId) ?? []), p]);
  const out: ListedProduct[] = [];
  for (const p of sorted) {
    if (p.parentId == null) { out.push(p); continue; }
    const members = families.get(p.parentId)!;
    if (members[0] !== p) continue;
    out.push(members.length === 1 ? p : fold(p.parentId, members));
  }
  return out;
}
