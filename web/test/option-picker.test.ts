import { describe, expect, it } from 'vitest';
import { buildPicker, familyMembers } from '@/features/catalog/option-picker.ts';
import { baseProduct, variation } from './helpers/product-fixtures.ts';

const grid = () => [
  variation(1, { size: '5 g', pack: 'Single' }), variation(2, { size: '5 g', pack: 'Kit' }),
  variation(3, { size: '10 g', pack: 'Kit' }), variation(4, { size: '50 g', pack: 'Single' }),
];
const labels = (a: { values: { label: string }[] }) => a.values.map((v) => v.label);

describe('buildPicker', () => {
  it('returns nothing for fewer than two members', () => {
    expect(buildPicker([variation(1, { size: '5 g' })], 1)).toEqual([]);
  });

  it('orders values by lowest sortOrder, then natural numeric', () => {
    const m = [variation(1, { size: '50 g', sortOrder: 3 }), variation(2, { size: '10 g', sortOrder: 5 }), variation(3, { size: '5 g', sortOrder: 5 })];
    expect(labels(buildPicker(m, 1)[0])).toEqual(['50 g', '5 g', '10 g']);
  });

  it('enables every value of the first axis', () => {
    const [size] = buildPicker(grid(), 1);
    expect(size.values.every((v) => v.productId !== null)).toBe(true);
    expect(size.values.find((v) => v.selected)?.label).toBe('5 g');
  });

  it('disables a later value missing for the choices above it', () => {
    const [, pack] = buildPicker(grid(), 4);
    expect(pack.values.map((v) => [v.label, v.productId])).toEqual([['Single', 4], ['Kit', null]]);
    expect(pack.values[0].selected).toBe(true);
  });

  it('keeps Pack when changing Size if the pair exists, else takes the first existing', () => {
    const [size] = buildPicker(grid(), 2);
    expect(size.values.find((v) => v.label === '10 g')?.productId).toBe(3);
    expect(size.values.find((v) => v.label === '50 g')?.productId).toBe(4);
    expect(size.values.find((v) => v.label === '5 g')?.productId).toBe(2);
  });

  it('uses the current product for the axes before', () => {
    const [, pack] = buildPicker(grid(), 3);
    expect(pack.values.map((v) => v.productId)).toEqual([null, 3]);
  });

  it('keeps out-of-stock pairs reachable and flags them', () => {
    const m = grid(); m[1] = variation(2, { size: '5 g', pack: 'Kit', inStock: false }); m[0] = variation(1, { size: '5 g', pack: 'Single', inStock: false });
    const [size, pack] = buildPicker(m, 3);
    expect(size.values.find((v) => v.label === '5 g')).toMatchObject({ productId: 2, outOfStock: true });
    expect(size.values.find((v) => v.label === '10 g')?.outOfStock).toBe(false);
    expect(pack.values.find((v) => v.label === 'Single')).toMatchObject({ productId: null });
  });

  it('flags an earlier value out only when all its members are', () => {
    const m = grid(); m[0] = variation(1, { size: '5 g', pack: 'Single', inStock: false });
    expect(buildPicker(m, 1)[0].values.find((v) => v.label === '5 g')?.outOfStock).toBe(false);
  });

  it('handles a third Pack value', () => {
    const m = [...grid(), variation(5, { size: '5 g', pack: 'Bulk' })];
    const [, pack] = buildPicker(m, 1);
    expect(labels(pack)).toEqual(['Single', 'Kit', 'Bulk']);
    expect(pack.values.map((v) => v.productId)).toEqual([1, 2, 5]);
  });

  it('treats kit and "Kit " as one value, shown as the first spelling', () => {
    const m = [variation(1, { size: '5 g', pack: 'Single' }), variation(2, { size: '5 g', pack: 'kit' }), variation(3, { size: '10 g', pack: 'Kit ' })];
    const [, pack] = buildPicker(m, 2);
    expect(labels(pack)).toEqual(['Single', 'kit']);
    expect(pack.values.map((v) => v.productId)).toEqual([1, 2]);
    expect(buildPicker(m, 2)[0].values.find((v) => v.label === '10 g')?.productId).toBe(3);
  });

  it('leaves out one-value axes but still matches on them', () => {
    const m = [variation(1, { size: '5 g', pack: 'Single' }), variation(2, { size: '5 g', pack: 'Kit' })];
    const axes = buildPicker(m, 1);
    expect(axes.map((a) => a.name)).toEqual(['Pack']);
    expect(axes[0].values.map((v) => v.productId)).toEqual([1, 2]);
  });

  it('gives one names axis for incomplete, option-less or duplicate families', () => {
    const cases = [
      [variation(1, { size: '5 g', pack: 'Kit' }), variation(2, { size: '10 g' })],
      [variation(1), variation(2)],
      [variation(1, { size: '5 g' }), variation(2, { size: ' 5  G' })],
    ];
    for (const m of cases) {
      const axes = buildPicker(m, 2);
      expect(axes).toHaveLength(1);
      expect(axes[0]).toMatchObject({ name: null, display: 'dropdown' });
      expect(axes[0].values.map((v) => v.productId)).toEqual([1, 2]);
      expect(axes[0].values.map((v) => v.selected)).toEqual([false, true]);
    }
  });

  it('reads an unknown display as a dropdown', () => {
    const odd = variation(1, { size: '5 g' }); odd.options![0] = { ...odd.options![0], display: 'swatch' as 'buttons' };
    expect(buildPicker([odd, variation(2, { size: '10 g' })], 1)[0].display).toBe('dropdown');
  });

  it('returns unselected axes when the current id is not a member', () => {
    const axes = buildPicker(grid(), 999);
    expect(axes.flatMap((a) => a.values).some((v) => v.selected)).toBe(false);
    expect(axes[0].values.every((v) => v.productId !== null)).toBe(true);
  });

  it('does not mix families that share option values', () => {
    const other = [variation(7, { size: '5 g', parentId: 200 }), variation(8, { size: '10 g', parentId: 200 })];
    const members = familyMembers(grid()[0], [...grid(), ...other]);
    expect(members.map((m) => m.id)).toEqual([1, 2, 3, 4]);
  });
});

describe('familyMembers', () => {
  it('adds the product when the list lacks it', () => {
    const p = variation(3, { size: '10 g' });
    expect(familyMembers(p, [variation(1, { size: '5 g' })]).map((m) => m.id)).toEqual([1, 3]);
  });
  it('returns just the product when parentId is null', () => {
    const p = baseProduct({ id: 5 });
    expect(familyMembers(p, [p, variation(1)])).toEqual([p]);
  });
});
