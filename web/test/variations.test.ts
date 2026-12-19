import { describe, expect, it } from 'vitest';
import { canBuy, groupVariations } from '@/features/catalog/variations.ts';
import { baseProduct, variation } from './helpers/product-fixtures.ts';

const promo = (id: number) => ({ id, label: `Promo ${id}` });

describe('groupVariations', () => {
  it('returns products without a parent as the same references in order', () => {
    const list = [baseProduct({ id: 1 }), baseProduct({ id: 2, parentId: null }), baseProduct({ id: 3 })];
    const out = groupVariations(list);
    expect(out).toHaveLength(3);
    out.forEach((p, i) => expect(p).toBe(list[i]));
  });

  it('puts a family where its first member was and leaves the input alone', () => {
    const a = baseProduct({ id: 1 }); const z = baseProduct({ id: 9 });
    const list = [a, variation(10, { size: '5 g' }), z, variation(11, { size: '10 g' })];
    const copy = [...list];
    const out = groupVariations(list);
    expect(out.map((p) => p.id)).toEqual([1, 10, 9]);
    expect(out[1].variationGroup?.members.map((m) => m.id)).toEqual([10, 11]);
    expect(list).toEqual(copy);
  });

  it('returns a single member as the same reference', () => {
    const only = variation(10, { size: '5 g' });
    expect(groupVariations([only])[0]).toBe(only);
  });

  it('never merges two parents', () => {
    const out = groupVariations([variation(1, { size: '5 g' }), variation(2, { size: '5 g', parentId: 200 }), variation(3, { size: '10 g' }), variation(4, { size: '10 g', parentId: 200 })]);
    expect(out.map((p) => p.variationGroup?.parentId)).toEqual([100, 200]);
  });

  it('shows the lowest price above 0 and From when prices differ', () => {
    const g = groupVariations([variation(1, { price: 0 }), variation(2, { price: 8 }), variation(3, { price: 12 })])[0];
    expect(g.price).toBe(8);
    expect(g.variationGroup?.showFrom).toBe(true);
  });
  it('shows the plain price when prices match', () => {
    const g = groupVariations([variation(1, { price: 8 }), variation(2, { price: 8 })])[0];
    expect([g.price, g.variationGroup?.showFrom]).toEqual([8, false]);
  });
  it('shows 0 when every price is 0', () => {
    expect(groupVariations([variation(1, { price: 0 }), variation(2, { price: 0 })])[0].price).toBe(0);
  });

  it('opens the first buyable member', () => {
    const g = groupVariations([variation(1, { inStock: false }), variation(2, { isActive: false }), variation(3), variation(4)])[0];
    expect(g.id).toBe(3);
    expect(g.inStock).toBe(true);
  });
  it('counts a pre-order as buyable', () => {
    const g = groupVariations([variation(1, { inStock: false }), variation(2, { inStock: false, isPreorder: true })])[0];
    expect(g.id).toBe(2);
    expect(g.isPreorder).toBe(true);
  });
  it('a family only available to pre-order has nothing in stock and no low-stock flag', () => {
    const g = groupVariations([variation(1, { inStock: false, isPreorder: true, lowStockAlert: true }), variation(2, { inStock: false, isPreorder: true, lowStockAlert: true })])[0];
    expect([g.inStock, g.isPreorder, g.lowStockAlert]).toEqual([false, true, false]);
  });
  it('a pre-order next to an in-stock member is in stock, not pre-order, and low only when the in-stock ones are', () => {
    const low = groupVariations([variation(1, { lowStockAlert: true }), variation(2, { inStock: false, isPreorder: true, lowStockAlert: true })])[0];
    expect([low.inStock, low.isPreorder, low.lowStockAlert]).toEqual([true, false, false]);
    const plain = groupVariations([variation(1), variation(2, { inStock: false, isPreorder: true, lowStockAlert: true })])[0];
    expect([plain.inStock, plain.lowStockAlert]).toEqual([true, false]);
  });
  it('an inactive member with stock does not make the family in stock', () => {
    const g = groupVariations([variation(1, { isActive: false }), variation(2, { inStock: false })])[0];
    expect(g.inStock).toBe(false);
  });
  it('opens the first member, out of stock, when none can be bought', () => {
    const g = groupVariations([variation(1, { inStock: false }), variation(2, { inStock: false })])[0];
    expect([g.id, g.inStock]).toEqual([1, false]);
  });

  it('names the family from displayName minus name, else parentName', () => {
    expect(groupVariations([variation(1, { size: '5 g' }), variation(2, { size: '10 g' })])[0].displayName).toBe('Trail Oats');
    const odd = [variation(1, { displayName: 'Something else', parentName: 'Trail Oats' }), variation(2)];
    expect(groupVariations(odd)[0].displayName).toBe('Trail Oats');
    expect(groupVariations(odd)[0].variationGroup?.name).toBe('Trail Oats');
  });

  it('flags low stock and pre-order only when every buyable member has them', () => {
    const all = groupVariations([variation(1, { lowStockAlert: true }), variation(2, { lowStockAlert: true }), variation(3, { inStock: false })])[0];
    expect(all.lowStockAlert).toBe(true);
    const some = groupVariations([variation(1, { lowStockAlert: true }), variation(2)])[0];
    expect(some.lowStockAlert).toBe(false);
    const pre = groupVariations([variation(1, { isPreorder: true, inStock: false }), variation(2, { isPreorder: true })])[0];
    expect(pre.isPreorder).toBe(true);
    const mixed = groupVariations([variation(1, { isPreorder: true, inStock: false }), variation(2)])[0];
    expect(mixed.isPreorder).toBe(false);
  });

  it('keeps only promotions on every member', () => {
    const g = groupVariations([variation(1, { promotions: [promo(1), promo(2)] }), variation(2, { promotions: [promo(2)] }), variation(3)])[0];
    expect(g.promotions).toEqual([]);
    const h = groupVariations([variation(1, { promotions: [promo(1), promo(2)] }), variation(2, { promotions: [promo(2)] })])[0];
    expect(h.promotions).toEqual([promo(2)]);
  });

  it('keeps the blurb only when all members share it', () => {
    const same = groupVariations([variation(1, { shortDescription: 'Rolled' }), variation(2, { shortDescription: 'Rolled' })])[0];
    expect(same.shortDescription).toBe('Rolled');
    const diff = groupVariations([variation(1, { shortDescription: 'Rolled' }), variation(2, { shortDescription: 'Cut' })])[0];
    expect(diff.shortDescription).toBeNull();
  });

  it('drops tiers, minimum and code', () => {
    const g = groupVariations([variation(1, { minOrderQuantity: 3, pricingTiers: [{ id: 1, minQuantity: 5, price: 6 }] }), variation(2)])[0];
    expect([g.pricingTiers, g.minOrderQuantity, g.sku]).toEqual([[], null, '']);
  });

  it('takes the opening member image, else the first that has one', () => {
    expect(groupVariations([variation(1, { imageProductId: 1 }), variation(2, { imageProductId: 2 })])[0].imageProductId).toBe(1);
    expect(groupVariations([variation(1, { inStock: false }), variation(2, { imageProductId: 2 }), variation(3, { imageProductId: 3 })])[0].imageProductId).toBe(2);
  });
});

describe('canBuy', () => {
  it('needs an active product that is in stock or a pre-order', () => {
    expect(canBuy(baseProduct())).toBe(true);
    expect(canBuy(baseProduct({ inStock: false }))).toBe(false);
    expect(canBuy(baseProduct({ inStock: false, isPreorder: true }))).toBe(true);
    expect(canBuy(baseProduct({ isActive: false }))).toBe(false);
  });
});

describe('a folded card is neutral about opener-only facts', () => {
  const coa = { id: 1, lab: null, sampleName: null, mgAmount: null, purity: null, batch: null, testDate: null, reportUrl: null, fileKey: null };
  const diff = () => groupVariations([
    variation(1, { maxOrderQuantity: 4, coas: [coa], upsellProductIds: [7], preorderEta: 5, provenance: 'Milled', excludedFromFreeShipping: true }),
    variation(2, { maxOrderQuantity: 9, coas: [], upsellProductIds: [8], preorderEta: 6, provenance: 'Other', excludedFromFreeShipping: false }),
  ])[0];
  it('empties limits, certificates and upsells', () => {
    const g = diff();
    expect([g.maxOrderQuantity, g.coas, g.upsellProductIds]).toEqual([null, [], []]);
  });
  it('keeps ETA, provenance and the shipping exclusion only when every member agrees', () => {
    const g = diff();
    expect([g.preorderEta, g.provenance, g.excludedFromFreeShipping]).toEqual([null, null, false]);
    const same = groupVariations([variation(1, { preorderEta: 5, provenance: 'Milled', excludedFromFreeShipping: true }), variation(2, { preorderEta: 5, provenance: 'Milled', excludedFromFreeShipping: true })])[0];
    expect([same.preorderEta, same.provenance, same.excludedFromFreeShipping]).toEqual([5, 'Milled', true]);
  });
  it('falls back to a later member image when the opener has none', () => {
    const g = groupVariations([variation(1, { imageProductId: null }), variation(2, { imageProductId: 2 })])[0];
    expect([g.id, g.imageProductId]).toEqual([1, 2]);
  });
});
