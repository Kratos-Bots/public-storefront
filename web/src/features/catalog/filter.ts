import { buildCategoryTree, collectDescendantIds, type CategoryNode } from '@/features/catalog/category-tree.ts';
import type { Catalog, Category, Product } from '@/types/catalog.ts';

export const bySortOrder = (a: Product, b: Product) =>
  a.sortOrder - b.sortOrder || a.displayName.localeCompare(b.displayName, undefined, { numeric: true });

/** Products per category. Grouped, a family counts once in each category it appears in. */
export function categoryCounts(products: Product[], grouped = false): Map<number, number> {
  const counts = new Map<number, number>();
  const seen = new Set<string>();
  for (const p of products) {
    if (p.categoryId == null) continue;
    if (grouped && p.parentId != null) {
      const key = `${p.categoryId}:${p.parentId}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1);
  }
  return counts;
}

/** How many cards a list of these products draws: grouped, a family is one. */
export function listedCount(products: Product[], grouped: boolean): number {
  if (!grouped) return products.length;
  return new Set(products.map((p) => (p.parentId != null ? `f${p.parentId}` : `p${p.id}`))).size;
}

/**
 * The category tree with its counts. Grouped, a category's count is the number of cards a shopper sees after opening it:
 * the products `filterProducts` keeps for it (its own and every descendant's), a family counted once.
 */
export function catalogueTree(products: Product[], categories: Category[], grouped: boolean): CategoryNode[] {
  const direct = categoryCounts(products, grouped);
  if (!grouped) return buildCategoryTree(categories, direct);
  const shown = new Map<number, number>();
  for (const c of categories) shown.set(c.id, listedCount(filterProducts(products, categories, { categoryId: c.id, search: '' }), true));
  return buildCategoryTree(categories, direct, shown);
}

export function filterProducts(products: Product[], categories: Category[], f: { categoryId: number | null; search: string }): Product[] {
  let out = products;
  if (f.categoryId != null) { const allowed = collectDescendantIds(f.categoryId, categories); out = out.filter((p) => p.categoryId != null && allowed.has(p.categoryId)); }
  const q = f.search.trim().toLowerCase();
  if (q) out = out.filter((p) => p.displayName.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q));
  return [...out].sort(bySortOrder);
}

export function findCategoryBySlugOrId(categories: Category[], key: string): Category | undefined {
  return categories.find((c) => c.slug === key) ?? categories.find((c) => String(c.id) === key);
}

export function upsellsFor(product: Product, catalog: Catalog | undefined): Product[] {
  if (!catalog) return [];
  return product.upsellProductIds.map((id) => catalog.products.find((p) => p.id === id)).filter((p): p is Product => !!p);
}
