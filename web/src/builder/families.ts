import { createContext, type ComponentType } from 'react';
import { createFamily } from '@/builder/parts.ts';
import type { SlotRender } from '@/builder/define.ts';
import type { Category, ListedProduct, Product } from '@/types/catalog.ts';
import type { CategoryNode } from '@/features/catalog/category-tree.ts';
import type { ProductGroup as CategoryGroup } from '@/features/catalog/group.ts';
import type { PickerAxis } from '@/features/catalog/option-picker.ts';

// Type-only feature imports: this module is in the shopper's entry bundle.

export interface ProductData {
  product: Product;
  /** The category trail from the catalogue (page breadcrumbs). */
  trail: Category[];
  /** The product's own flattened path, used while the catalogue lacks the category. */
  fallbackTrail: string[];
  /** Sheet surface: swaps the sheet's product in place (upsell rows). */
  onSelect?: (product: Product) => void;
  /**
   * The variation picker, when the shop has it on and the product has a family. `auto`: the owner has not
   * placed a ProductOptions part, so the Add to cart view draws the picker itself, just above the button.
   */
  options?: { axes: PickerAxis[]; choose(productId: number): void; auto: boolean };
}
export const ProductFamily = createFamily<ProductData>('product');

export interface CatalogueData {
  surface: 'grid' | 'list';
  products: Product[];
  tree: CategoryNode[];
  active: Category | undefined;
  unknownCategory: boolean;
  /** One entry per card: with the variation picker on, a family is one folded product. */
  visible: ListedProduct[];
  /** How many cards the whole catalogue draws (a family is one): what every count and total shows. */
  total: number;
  /** List surface only ([] on the grid). */
  groups: CategoryGroup[];
  search: string;
  /** `search.trim()`. */
  query: string;
  setSearch: (value: string) => void;
  /** Grid: every visible product lacks a photo (the grid draws rows). */
  imageless: boolean;
  /** List: some category carries an emoji. */
  glyphs: boolean;
  /** Grid: navigate to /p/:id. List: open the sheet (`?p=`). */
  openProduct: (product: Product) => void;
}
export const CatalogueFamily = createFamily<CatalogueData>('catalogue');

/** The ProductGrid container's slots (spec §5.2). */
export interface GridSlots { top: SlotRender; rail: SlotRender; main: SlotRender }
/** The ProductList container's one slot (spec §5.2). */
export interface ListSlots { content: SlotRender }

/** Exactly the props ProductCard / ProductRow take today (spec §5.3). Tiles always carry an index (default 0). */
export interface CardData {
  product: ListedProduct; index?: number; eager: boolean; hasSiblingImages: boolean; onSelect?: (product: Product) => void;
  /** Set by a compiled design: while ordering is paused, does the Add part carry the price (true) or the Price part (false)?
   *  See `usePriceInAddSlot`. Absent (the built-in card) means the Add part. */
  addCarriesPrice?: boolean;
}
export const CardTileFamily = createFamily<CardData>('card-tile');
export const CardRowFamily = createFamily<CardData>('card-row');

export interface ProductSlots { top: SlotRender; media: SlotRender; main: SlotRender; below: SlotRender }

/**
 * Set by the menu / web-app product sheet around the layout's `product` document (spec §7.2). The
 * ProductDetail block renders `SheetBody` instead of the page when a host is present, so the sheet
 * needs no lazy chunk and no route.
 */
export interface ProductHost {
  productId: number | null;
  onSelect: (product: Product) => void;
  surface: 'sheet';
  SheetBody: ComponentType<{ slots: ProductSlots }>;
}
export const ProductHostContext = createContext<ProductHost | null>(null);
