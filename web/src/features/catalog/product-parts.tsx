import { useMemo, type ComponentType } from 'react';
import { Link } from 'react-router';
import { categoryPath } from '@/features/catalog/CategoryNav.tsx';
import { ancestorChain } from '@/features/catalog/category-tree.ts';
import { useBuilderMode } from '@/builder/mode.ts';
import { ProductFamily, type ProductData, type ProductSlots } from '@/builder/families.ts';
import { containsType, type PartViewProps } from '@/builder/parts.ts';
import { displayableCoas } from '@/features/catalog/coa-format.ts';
import type { SlotRender } from '@/builder/define.ts';
import { buildPicker, familyMembers } from '@/features/catalog/option-picker.ts';
import { useCatalog } from '@/features/catalog/use-catalog.ts';
import { useVariationPicker } from '@/features/catalog/variations.ts';
import type { Category, Product } from '@/types/catalog.ts';
import { useText } from '@/text/runtime.tsx';
import pageClasses from '@/features/catalog/ProductDetailPage.module.css';
import sheetClasses from '@/features/catalog/ProductDetailSheet.module.css';

/** The container's data: the product and its category trail (the catalogue may not carry the category yet). */
export function productData(product: Product, categories: Category[], onSelect?: (p: Product) => void, options?: ProductData['options']): ProductData {
  const trail = ancestorChain(categories, product.categoryId);
  // Before the catalogue arrives (or for a category it doesn't carry) fall back to
  // the flattened path the product itself came with, as plain text.
  const fallbackTrail = trail.length === 0 && product.categoryName ? product.categoryName.split('>').map((s) => s.trim()) : [];
  const data: ProductData = onSelect ? { product, trail, fallbackTrail, onSelect } : { product, trail, fallbackTrail };
  return options ? { ...data, options } : data;
}

/**
 * Should the Add to cart view draw the picker itself? Only when the owner's document has no ProductOptions
 * part anywhere in its slots: a placed part is the only one that draws.
 */
export function useAutoOptions(slots: ProductSlots): boolean {
  return !Object.values(slots).some((slot) => containsType(slot.items, 'ProductOptions'));
}

/**
 * The picker's axes for the product on show: the family comes from the full catalogue list (never a
 * filtered or grouped one). Undefined with the picker off, or when there is nothing to choose between.
 * `onChoose` receives the member a value leads to.
 */
export function useProductOptions(product: Product | undefined, onChoose: (p: Product) => void, auto: boolean): ProductData['options'] {
  const on = useVariationPicker();
  // In the editor a choice switches "Preview with": navigating would be refused, or put straight back.
  const { pickProduct } = useBuilderMode();
  const listed = useCatalog({ enabled: on }).data?.products;
  return useMemo(() => {
    if (!on || !product || !listed) return undefined;
    const members = familyMembers(product, listed);
    const axes = buildPicker(members, product.id);
    if (axes.length === 0) return undefined;
    return {
      axes, auto,
      choose: (id: number) => {
        const next = members.find((m) => m.id === id);
        if (!next || next.id === product.id) return;
        if (pickProduct) pickProduct(next.id);
        else onChoose(next);
      },
    };
  }, [on, product, listed, onChoose, auto, pickProduct]);
}

/**
 * Should the container draw the COA itself? Only when the product has something to show and the owner's
 * document has no ProductCoa part anywhere in its slots: a placed part is the only one that draws.
 * With nothing to show the container adds nothing at all, so the markup is exactly what it was before COAs existed.
 */
export function useAutoCoa(product: Product | undefined, slots: ProductSlots): boolean {
  if (!product || displayableCoas(product.coas).length === 0) return false;
  return !Object.values(slots).some((slot) => containsType(slot.items, 'ProductCoa'));
}

/** ProductBreadcrumbs — the same nav on both surfaces (spec §5.1). */
export function BreadcrumbsView({ styleAttrs }: PartViewProps) {
  const { trail, fallbackTrail } = ProductFamily.useData();
  const { t } = useText();
  return (
    <nav className={pageClasses.crumbs} aria-label={t('product.detail.breadcrumb')} {...styleAttrs}>
      <Link to="/" className={pageClasses.crumb}>
        {t('product.detail.shop')}
      </Link>
      {trail.map((step) => (
        <span key={step.id} className={pageClasses.step}>
          <span className={pageClasses.slash} aria-hidden>
            /
          </span>
          <Link to={categoryPath(step)} className={pageClasses.crumb}>
            {step.name}
          </Link>
        </span>
      ))}
      {fallbackTrail.map((name) => (
        <span key={name} className={pageClasses.step}>
          <span className={pageClasses.slash} aria-hidden>
            /
          </span>
          <span className={pageClasses.crumb}>{name}</span>
        </span>
      ))}
    </nav>
  );
}

/** The three group wrappers, the same on both surfaces (spec §5.1). `fade` is lib/motion's FADE. */
export function groupClassMap(fade: string): Record<'priceRow' | 'identity' | 'identityText', string> {
  return { priceRow: pageClasses.priceRow, identity: `${sheetClasses.identity} ${fade}`, identityText: sheetClasses.identityText };
}

/** ProductGroup's view over a surface's class map; an unknown kind draws the default (side by side). */
export function makeGroupView(classOf: Record<string, string>): ComponentType<PartViewProps> {
  return function ProductGroupView({ props, styleAttrs }: PartViewProps) {
    const kind = typeof props.kind === 'string' && Object.hasOwn(classOf, props.kind) ? props.kind : 'priceRow';
    const items = props.items as SlotRender | undefined;
    return <div className={classOf[kind]} {...styleAttrs}>{typeof items === 'function' ? items() : null}</div>;
  };
}
