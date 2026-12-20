import { useSettings } from '@/app/settings.ts';
import { useCurrency } from '@/features/warehouses/use-currency.ts';
import { useCartStore } from '@/stores/cart.ts';
import { useWarehouseOrdering } from '@/features/warehouses/use-warehouse.ts';
import { addToCart, setCartQuantity } from '@/features/cart/useServerCart.ts';
import { deriveStockStatus, formatMoney } from '@/lib/format.ts';
import { StockChip } from '@/features/catalog/StockChip.tsx';
import { PromoBadge } from '@/features/catalog/PromoBadge.tsx';
import { ChevronIcon, MinusIcon, PlusIcon } from '@/components/icons.tsx';
import { rowAnim } from '@/lib/motion.ts';
import { cappedCeiling } from '@/features/cart/order-unit-limit.ts';
import { useOrderUnitLimit } from '@/features/cart/useOrderUnitLimit.ts';
import type { ListedProduct, Product } from '@/types/catalog.ts';
import { useCardPrice } from '@/features/catalog/folded.tsx';
import { useOutOfStockInPriceSlot } from '@/features/catalog/stock-price.ts';
import { bestTier } from '@/features/catalog/best-tier.ts';
import { usePriceInAddSlot } from '@/features/catalog/paused-price.ts';
import { useCoreOptions } from '@/templates/hooks.ts';
import { useText } from '@/text/runtime.tsx';
import { useCardDesign } from '@/builder/card-design.tsx';
import { CardRowFamily, type CardData } from '@/builder/families.ts';
import { fixedSlot, type FamilyValue, type PartViewProps } from '@/builder/parts.ts';
import type { SlotRender } from '@/builder/define.ts';
import classes from '@/features/catalog/ProductRow.module.css';

export interface ProductRowProps {
  /** A folded product (`variationGroup`) is drawn for display and opening only: no add, no stepper. */
  product: ListedProduct;
  /** Opens the detail sheet. The whole row is the target; the gutter sits above it. */
  onSelect: (product: Product) => void;
  /** Position in the list, for the entrance stagger. Omit when a wrapping
   *  element (e.g. `ProductGrid`'s `<li>`) already animates — see `ProductList`
   *  vs. `ProductGrid` for the two call shapes. */
  index?: number;
}

const NONE: Record<string, unknown> = {};
const rowData = ({ product, onSelect, index }: ProductRowProps): CardData => ({ product, onSelect, index, eager: false, hasSiblingImages: true });

// ── views (spec §5.3): each renders one part of the row from the card's context ──────────────

function RowFrame({ props, styleAttrs }: PartViewProps) {
  const { index } = CardRowFamily.useData();
  return (
    <div
      className={index === undefined ? classes.row : `${classes.row} ${rowAnim(index).className}`}
      style={index === undefined ? undefined : rowAnim(index).style}
      data-sf-part="product-row"
      {...styleAttrs}
    >
      {(props.content as SlotRender)()}
    </div>
  );
}

const ROW_GROUP: Record<string, string | undefined> = { text: classes.text };
function RowGroup({ props, styleAttrs }: PartViewProps) {
  const kind = typeof props.kind === 'string' && Object.hasOwn(ROW_GROUP, props.kind) ? props.kind : 'text';
  return <div className={ROW_GROUP[kind]} {...styleAttrs}>{(props.items as SlotRender)()}</div>;
}

function RowName({ styleAttrs }: PartViewProps) {
  const { product, onSelect } = CardRowFamily.useData();
  return (
    <>
      <h3 className={classes.name} {...styleAttrs}>
        <button type="button" className={classes.open} onClick={() => onSelect?.(product)}>
          {product.displayName}
        </button>
      </h3>
      {product.shortDescription ? <p className={classes.blurb}>{product.shortDescription}</p> : null}
    </>
  );
}

function RowMeta({ styleAttrs }: PartViewProps) {
  const { product } = CardRowFamily.useData();
  const currency = useCurrency();
  const { showSku } = useCoreOptions();
  const { t } = useText();
  // When the price slot already says "Out of stock", the meta line does not repeat it.
  const outInPrice = useOutOfStockInPriceSlot(product);
  const status = outInPrice ? 'in' : deriveStockStatus(product.inStock, product.lowStockAlert);
  const best = bestTier(product);
  // With product codes hidden an ordinary line can have nothing to say under its name.
  const promoted = (product.promotions?.length ?? 0) > 0;
  // A folded row has no code of its own to print.
  const code = showSku && !product.variationGroup;
  const hasMeta = code || promoted || product.minOrderQuantity != null || !!best || product.isPreorder || status !== 'in';
  return hasMeta ? (
    <p className={classes.meta} {...styleAttrs}>
      <PromoBadge promotions={product.promotions} />
      {code ? <span className={classes.sku}>{product.sku}</span> : null}
      {product.minOrderQuantity != null ? (
        <span className={classes.limit}>{t('product.limit.min', { min: product.minOrderQuantity })}</span>
      ) : null}
      {best ? (
        <span className={classes.tier}>
          {best.minQuantity}+ {formatMoney(best.price, currency)}
        </span>
      ) : null}
      {product.isPreorder ? <span className={classes.preorder}>{t('common.product.preorder')}</span> : null}
      {status !== 'in' ? <StockChip status={status} /> : null}
    </p>
  ) : null;
}

/** The price itself: in its own column, or (ordering paused) inside the Add slot. */
function PriceText({ product, styleAttrs }: { product: ListedProduct; styleAttrs?: PartViewProps['styleAttrs'] }) {
  const outInPrice = useOutOfStockInPriceSlot(product);
  const shown = useCardPrice(product);
  return (
    <p className={outInPrice ? `${classes.price} ${classes.priceOut}` : classes.price} data-sf-part="price" {...styleAttrs}>
      {outInPrice ? <StockChip status="out" /> : shown}
    </p>
  );
}

function RowPrice({ styleAttrs }: PartViewProps) {
  const { product, addCarriesPrice } = CardRowFamily.useData();
  // Ordering paused: the Add part carries the price, so it is not drawn twice.
  return usePriceInAddSlot(addCarriesPrice) ? null : <PriceText product={product} styleAttrs={styleAttrs} />;
}

/** The gutter of a plain product: the quick add, or the stepper once it is in the cart. */
function RowQuickAdd({ styleAttrs }: PartViewProps) {
  const { product, addCarriesPrice } = CardRowFamily.useData();
  // Paused: the Add part carries the price only when it is drawn on every viewport (`addCarriesPrice`). A design that hides it on
  // one viewport keeps the Price part everywhere instead, so this part then draws nothing: one price at every width.
  const priceHere = usePriceInAddSlot(addCarriesPrice);
  const { features } = useSettings();
  const { paused } = useWarehouseOrdering();
  const { t } = useText();
  const quantity = useCartStore((s) => s.lines.find((l) => l.productId === product.id)?.quantity ?? 0);
  // Written through the cart's sync path, not the store: a signed-in shopper's
  // cart page adopts the server cart on open, so an edit that never reached
  // PUT /cart would vanish there.
  const add = addToCart;
  const setQuantity = setCartQuantity;

  const status = deriveStockStatus(product.inStock, product.lowStockAlert);
  const unavailable = !product.isActive || (!product.isPreorder && status === 'out');
  const floor = Math.max(1, product.minOrderQuantity ?? 1);
  const unitLimit = useOrderUnitLimit();
  const ceiling = cappedCeiling(quantity, product.maxOrderQuantity, unitLimit);
  const atCeiling = ceiling !== null && quantity >= ceiling;
  // Adding opens at the floor; a cart with less headroom than that can't take it.
  const noRoom = unitLimit.remaining !== null && unitLimit.remaining < floor;

  return features.ordering && !paused ? (
    <div className={classes.gutter} {...styleAttrs}>
      {quantity > 0 ? (
        <>
          <button
            type="button"
            className={classes.step}
            onClick={() => setQuantity(product.id, quantity > floor ? quantity - 1 : 0)}
            aria-label={t('common.qty.fewer', { name: product.displayName })}
          >
            <MinusIcon size={15} />
          </button>
          <span className={classes.quantity} aria-live="polite">
            {quantity}
          </span>
          <button
            type="button"
            className={classes.step}
            disabled={atCeiling}
            onClick={() => setQuantity(product.id, quantity + 1)}
            aria-label={t('common.qty.more', { name: product.displayName })}
          >
            <PlusIcon size={15} />
          </button>
        </>
      ) : (
        <button
          type="button"
          className={classes.quickAdd}
          disabled={unavailable || noRoom}
          onClick={() => add(product, floor)}
          aria-label={
            !product.isActive
              ? t('product.row.unavailable', { name: product.displayName })
              : unavailable
                ? t('product.row.outOfStock', { name: product.displayName })
                : t('product.add.ariaLabel', { verb: product.isPreorder ? t('common.product.preorder') : t('product.add.verb'), name: product.displayName })
          }
        >
          <PlusIcon size={16} />
        </button>
      )}
    </div>
  ) : priceHere ? (
    // Paused: the price stands where the picker would, same slot, same edge, same height.
    <div className={`${classes.gutter} ${classes.gutterPrice}`} {...styleAttrs}>
      <PriceText product={product} />
    </div>
  ) : null;
}

/** The gutter of a folded row: one chevron into the product, one button wide like a plain row's `+`, never the cart. */
function RowChoose({ styleAttrs }: PartViewProps) {
  const { product, addCarriesPrice, onSelect } = CardRowFamily.useData();
  const priceHere = usePriceInAddSlot(addCarriesPrice);
  const { features } = useSettings();
  const { paused } = useWarehouseOrdering();
  const { t } = useText();
  // Nothing to buy in the family: the button still opens the product, in the out-of-stock action's look and words.
  const soldOut = !product.inStock && !product.isPreorder;
  return features.ordering && !paused ? (
    <div className={classes.gutter} {...styleAttrs}>
      <button
        type="button"
        className={`${classes.quickAdd} ${classes.choose}${soldOut ? ` ${classes.chooseOut}` : ''}`}
        onClick={() => onSelect?.(product)}
        aria-label={soldOut ? t('product.row.outOfStock', { name: product.displayName }) : t('product.card.chooseFor', { name: product.displayName })}
      >
        <ChevronIcon size={16} />
      </button>
    </div>
  ) : priceHere ? (
    <div className={`${classes.gutter} ${classes.gutterPrice}`} {...styleAttrs}>
      <PriceText product={product} />
    </div>
  ) : null;
}

function RowAdd(props: PartViewProps) {
  const { product } = CardRowFamily.useData();
  return product.variationGroup ? <RowChoose {...props} /> : <RowQuickAdd {...props} />;
}

export const ROW_VIEWS: FamilyValue<CardData>['views'] = {
  CardRow: RowFrame, CardRowGroup: RowGroup, CardRowName: RowName, CardRowMeta: RowMeta, CardRowPrice: RowPrice, CardRowAdd: RowAdd,
};

/** The built-in row: today's composition, drawn from the same views (spec §6.3). */
function BuiltInRow({ data }: { data: CardData }) {
  return (
    <CardRowFamily.Provider value={{ data, views: ROW_VIEWS }}>
      <RowFrame props={{ content: fixedSlot(<>
        <RowGroup props={{ kind: 'text', items: fixedSlot(<>
          <RowName props={NONE} />
          <RowMeta props={NONE} />
        </>) }} />
        <RowPrice props={NONE} />
        <RowAdd props={NONE} />
      </>) }} />
    </CardRowFamily.Provider>
  );
}

/**
 * One line of the manifest: name and code on the left, price in tabular mono, and
 * an action gutter on the right. The gutter is as wide as its control: one button for a `+` or a
 * folded row's chevron, so those prices share an edge right beside it; the quantity stepper is wider
 * and moves its own row's price left. A published row design (spec §6)
 * rearranges the same views.
 */
export function ProductRow(props: ProductRowProps) {
  const design = useCardDesign('row');
  const data = rowData(props);
  return design ? <>{design.render(data, ROW_VIEWS)}</> : <BuiltInRow data={data} />;
}
