import { canBuy } from '@/features/catalog/variations.ts';
import type { Product, ProductOption } from '@/types/catalog.ts';

export interface PickerValue { key: string; label: string; productId: number | null; selected: boolean; outOfStock: boolean }
export interface PickerAxis { key: string; name: string | null; display: 'dropdown' | 'buttons'; values: PickerValue[] }

/** The backend's rule for "the same value". */
const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/**
 * The listed products sharing the product's parent, plus the product itself if the list lacks it.
 * A product fetched alone carries its rank among siblings, not the catalogue-wide sortOrder the list
 * uses, so it goes last as a copy that sorts after every listed member.
 */
export function familyMembers(product: Product, listed: Product[]): Product[] {
  if (product.parentId == null) return [product];
  const members = listed.filter((p) => p.parentId === product.parentId);
  return members.some((p) => p.id === product.id) ? members : [...members, { ...product, sortOrder: Number.MAX_SAFE_INTEGER }];
}

const optionOf = (p: Product, typeId: number): ProductOption | undefined => p.options?.find((o) => o.typeId === typeId);

function namesAxis(members: Product[], currentId: number): PickerAxis {
  return {
    key: 'names', name: null, display: 'dropdown',
    values: members.map((m) => ({ key: String(m.id), label: m.name, productId: m.id, selected: m.id === currentId, outOfStock: !canBuy(m) })),
  };
}

/** Axes are the first member's option types; null when the family cannot be laid out as axes. */
function axisTypes(members: Product[]): number[] | null {
  const types = members[0].options?.map((o) => o.typeId) ?? [];
  if (!types.length) return null;
  const seen = new Set<string>();
  for (const m of members) {
    const own = m.options ?? [];
    if (own.length !== types.length || !types.every((t) => optionOf(m, t))) return null;
    const tuple = types.map((t) => `${t}:${norm(optionOf(m, t)!.value)}`).join('|');
    if (seen.has(tuple)) return null;
    seen.add(tuple);
  }
  return types;
}

export function buildPicker(members: Product[], currentId: number): PickerAxis[] {
  if (members.length < 2) return [];
  const types = axisTypes(members);
  if (!types) return [namesAxis(members, currentId)];

  const valueOf = (m: Product, i: number) => norm(optionOf(m, types[i])!.value);
  const current = members.find((m) => m.id === currentId);
  // Distinct values of each axis in display order: lowest sortOrder among the members having it, then natural label order.
  const ordered = types.map((t, i) => {
    const byKey = new Map<string, { label: string; sortOrder: number }>();
    for (const m of members) {
      const key = valueOf(m, i); const seen = byKey.get(key);
      if (!seen) byKey.set(key, { label: optionOf(m, t)!.value, sortOrder: m.sortOrder });
      else seen.sortOrder = Math.min(seen.sortOrder, m.sortOrder);
    }
    return [...byKey].map(([key, v]) => ({ key, ...v })).sort((a, b) => a.sortOrder - b.sortOrder || natural(a.label, b.label));
  });

  const axes: PickerAxis[] = [];
  types.forEach((t, i) => {
    if (ordered[i].length < 2) return;
    const first = members.find((m) => optionOf(m, t))!;
    const above = members.filter((m) => !current || types.slice(0, i).every((_, j) => valueOf(m, j) === valueOf(current, j)));
    const values = ordered[i].map((v): PickerValue => {
      const matching = above.filter((m) => valueOf(m, i) === v.key);
      const selected = !!current && valueOf(current, i) === v.key;
      let reached = matching;
      // Later axes: keep the current value where it exists, else the first existing value in that axis's order.
      for (let j = i + 1; j < types.length && reached.length > 1; j++) {
        const keep = current && reached.filter((m) => valueOf(m, j) === valueOf(current, j));
        reached = keep?.length ? keep : reached.filter((m) => valueOf(m, j) === ordered[j].find((o) => reached.some((m2) => valueOf(m2, j) === o.key))!.key);
      }
      return {
        key: v.key, label: v.label, selected,
        productId: !matching.length ? null : selected ? currentId : reached[0].id,
        outOfStock: matching.length > 0 && matching.every((m) => !canBuy(m)),
      };
    });
    const opt = optionOf(first, t)!;
    axes.push({ key: String(t), name: opt.name, display: opt.display === 'buttons' ? 'buttons' : 'dropdown', values });
  });
  return axes;
}
