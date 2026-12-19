import { bySortOrder, filterProducts } from '@/features/catalog/filter.ts';
import { groupVariations } from '@/features/catalog/variations.ts';
import type { Category, ListedProduct, Product } from '@/types/catalog.ts';

export type FeaturedQuery = { source: 'picked' | 'category'; items: Array<{ productId: number }>; categoryId: number | null; limit: number };

/** Picked products stay the exact variation chosen; a category rail groups first (when `grouped`), then applies the limit. */
export function pickFeatured(products: Product[], categories: Category[], q: FeaturedQuery, grouped = false): ListedProduct[] {
  if (q.source === 'picked') {
    const byId = new Map(products.map((p) => [p.id, p]));
    const ids = [...new Set(q.items.map((i) => i.productId))];
    return ids.map((id) => byId.get(id)).filter((p): p is Product => p !== undefined).slice(0, q.limit);
  }
  const sorted = q.categoryId === null
    ? [...products].sort(bySortOrder)
    : filterProducts(products, categories, { categoryId: q.categoryId, search: '' });
  return (grouped ? groupVariations(sorted) : sorted).slice(0, q.limit);
}
