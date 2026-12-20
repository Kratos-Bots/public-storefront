import { useCallback, useEffect, useMemo } from 'react';
import { Button } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useSettings } from '@/app/settings.ts';
import { useCurrency } from '@/features/warehouses/use-currency.ts';
import { useCatalog, useProductView } from '@/features/catalog/use-catalog.ts';
import { useVariationPicker } from '@/features/catalog/variations.ts';
import { ProductImage } from '@/features/catalog/ProductImage.tsx';
import { StockChip } from '@/features/catalog/StockChip.tsx';
import { PromoBadge } from '@/features/catalog/PromoBadge.tsx';
import { AddToCart } from '@/features/catalog/AddToCart.tsx';
import { OptionPicker } from '@/features/catalog/OptionPicker.tsx';
import { BulkPricing } from '@/features/catalog/BulkPricing.tsx';
import { Provenance } from '@/features/catalog/Provenance.tsx';
import { Description } from '@/features/catalog/Description.tsx';
import { Coa } from '@/features/catalog/Coa.tsx';
import { displayableCoas } from '@/features/catalog/coa-format.ts';
import { Upsells } from '@/features/catalog/Upsells.tsx';
import { BreadcrumbsView, groupClassMap, makeGroupView, productData, useAutoCoa, useAutoOptions, useProductOptions } from '@/features/catalog/product-parts.tsx';
import { ContactLinks } from '@/components/ContactLinks.tsx';
import { EmptyState } from '@/components/EmptyState.tsx';
import { PageSkeleton } from '@/components/PageSkeleton.tsx';
import { ProductFamily, type ProductData, type ProductSlots } from '@/builder/families.ts';
import { NO_SILENT, slotShows, type FamilyValue, type PartViewProps } from '@/builder/parts.ts';
import { defaultSlotRenders } from '@/builder/render.tsx';
import { deriveStockStatus, formatDate, formatMoney } from '@/lib/format.ts';
import { FADE } from '@/lib/motion.ts';
import { useCoreOptions } from '@/templates/hooks.ts';
import { useBuilderMode } from '@/builder/mode.ts';
import { useText } from '@/text/runtime.tsx';
import { SwitchBackButton, useNotCarried } from '@/features/warehouses/NotCarried.tsx';
import classes from '@/features/catalog/ProductDetailPage.module.css';

/** Which optional parts the page shows — the ProductDetail block's toggles. All on by default. */
export interface ProductDetailSections { gallery: boolean; bulkPricing: boolean; provenance: boolean; upsells: boolean }
const ALL_SECTIONS: ProductDetailSections = { gallery: true, bulkPricing: true, provenance: true, upsells: true };

/** Where ProductDetailPage.module.css turns the layout into photo and details side by side (48em). */
const TWO_COLUMNS = '(min-width: 48em)';

const GroupView = makeGroupView(groupClassMap(FADE));

/** The one part the page draws nothing for: a product with no photo has no media to show. */
const GALLERY_SILENT: ReadonlySet<string> = new Set(['ProductGallery']);

function PageGallery({ styleAttrs }: PartViewProps) {
  const { product } = ProductFamily.useData();
  const { editing } = useBuilderMode();
  // No photo, no box. The editor keeps the plate so the part can still be seen and selected.
  if (product.imageProductId === null && !editing) return null;
  return <ProductImage productId={product.imageProductId} variant="web" alt={product.displayName} eager plate rootAttrs={styleAttrs} />;
}

function PageTitle({ styleAttrs }: PartViewProps) {
  const { product } = ProductFamily.useData();
  const { showSku } = useCoreOptions();
  return (
    <header className={classes.head} {...styleAttrs}>
      <h1 className={classes.name} data-sf-part="page-title">{product.displayName}</h1>
      {showSku ? <p className={classes.sku}>{product.sku}</p> : null}
    </header>
  );
}

function PagePrice({ styleAttrs }: PartViewProps) {
  const { product } = ProductFamily.useData();
  const currency = useCurrency();
  return <p className={classes.price} data-sf-part="price" {...styleAttrs}>{formatMoney(product.price, currency)}</p>;
}

function PageStock({ styleAttrs }: PartViewProps) {
  const { product } = ProductFamily.useData();
  const { t } = useText();
  const status = deriveStockStatus(product.inStock, product.lowStockAlert);
  const eta = product.isPreorder && product.preorderEta ? formatDate(new Date(product.preorderEta).toISOString()) : '';
  return (
    <div className={classes.flags} {...styleAttrs}>
      <PromoBadge promotions={product.promotions} />
      <StockChip status={status} />
      {product.isPreorder ? (
        <span className={classes.preorder}>{eta ? t('product.detail.preorderShips', { eta }) : t('common.product.preorder')}</span>
      ) : null}
      {product.minOrderQuantity != null ? (
        <span className={classes.limit}>{t('product.limit.min', { min: product.minOrderQuantity })}</span>
      ) : null}
    </div>
  );
}

function PageAddToCart({ styleAttrs }: PartViewProps) {
  const { product, options } = ProductFamily.useData();
  // The picker the owner did not place sits right above the button, wherever the button is. The button is
  // keyed by product so a pending "added" state never carries over to the next variation.
  return (
    <>
      {options?.auto ? <OptionPicker axes={options.axes} choose={options.choose} product={product} /> : null}
      <AddToCart key={product.id} product={product} size="lg" rootAttrs={styleAttrs} />
    </>
  );
}

/** ProductOptions, placed by the owner: the picker where they put it; nothing without a family. */
function PageOptions({ styleAttrs }: PartViewProps) {
  const { product, options } = ProductFamily.useData();
  if (!options) return null;
  return <OptionPicker axes={options.axes} choose={options.choose} product={product} rootAttrs={styleAttrs} />;
}

function PageDescription({ styleAttrs }: PartViewProps) {
  const { product } = ProductFamily.useData();
  return <Description markdown={product.description} className={classes.description} styleAttrs={styleAttrs} />;
}

function PageBulkPricing({ styleAttrs }: PartViewProps) {
  const { product } = ProductFamily.useData();
  const { t } = useText();
  if (product.pricingTiers.length === 0) return null;
  return (
    <section className={classes.section} aria-labelledby="bulk-heading" {...styleAttrs}>
      <h2 id="bulk-heading" className={classes.sectionHead}>
        {t('product.bulk.heading')}
      </h2>
      <BulkPricing tiers={product.pricingTiers} price={product.price} />
    </section>
  );
}

function PageProvenance({ styleAttrs }: PartViewProps) {
  const { product } = ProductFamily.useData();
  const { t } = useText();
  if (!product.provenance) return null;
  return (
    <section className={classes.section} aria-labelledby="provenance-heading" {...styleAttrs}>
      <h2 id="provenance-heading" className={classes.sectionHead}>
        {t('product.provenance.heading')}
      </h2>
      <Provenance markdown={product.provenance} />
    </section>
  );
}

function PageCoa({ styleAttrs }: PartViewProps) {
  const { product } = ProductFamily.useData();
  const { t } = useText();
  if (displayableCoas(product.coas).length === 0) return null;
  return (
    <section className={classes.section} aria-labelledby="coa-heading" {...styleAttrs}>
      <h2 id="coa-heading" className={classes.sectionHead}>
        {t('product.coa.heading')}
      </h2>
      <Coa key={product.id} coas={product.coas} />
    </section>
  );
}

function PageAsk({ styleAttrs }: PartViewProps) {
  const { product } = ProductFamily.useData();
  const { brand } = useSettings();
  const { t } = useText();
  if (!(brand.links.whatsapp || brand.links.telegram)) return null;
  return (
    <section className={classes.ask} aria-labelledby="ask-heading" {...styleAttrs}>
      <h2 id="ask-heading" className={classes.sectionHead}>
        {t('product.ask.heading')}
      </h2>
      <p className={classes.askText}>
        {t('product.ask.text', { name: product.displayName })}
      </p>
      <ContactLinks prefill={t('product.ask.prefill', { name: product.displayName, sku: product.sku })} />
    </section>
  );
}

function PageUpsells({ styleAttrs }: PartViewProps) {
  const { product } = ProductFamily.useData();
  return <Upsells product={product} rootAttrs={styleAttrs} />;
}

/** The page surface's view for each product part (spec §5.1): the v0.7.0 JSX of that piece. */
export const PAGE_VIEWS: FamilyValue<ProductData>['views'] = {
  ProductBreadcrumbs: BreadcrumbsView, ProductGallery: PageGallery, ProductTitle: PageTitle, ProductPrice: PagePrice,
  ProductStock: PageStock, ProductAddToCart: PageAddToCart, ProductDescription: PageDescription,
  ProductBulkPricing: PageBulkPricing, ProductProvenance: PageProvenance, ProductCoa: PageCoa, ProductOptions: PageOptions, ProductAsk: PageAsk,
  ProductUpsells: PageUpsells, ProductGroup: GroupView,
};

/** Drops undefined values so the ALL_SECTIONS defaults survive a partial `sections`. */
const compact = (o: Record<string, boolean | undefined>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/**
 * The product page — the ProductDetail container's page surface (spec §5.1). `slots` come from the
 * block; without them (tests, v0.7.0 call sites) the default arrangement is drawn from `sections`.
 */
export function ProductDetailPage({ sections, slots }: { sections?: Partial<ProductDetailSections>; slots?: ProductSlots }) {
  const gallery = sections?.gallery;
  const bulkPricing = sections?.bulkPricing;
  const provenance = sections?.provenance;
  const upsells = sections?.upsells;
  const legacy = useMemo(
    () => (slots ? null : (defaultSlotRenders('ProductDetail', 'storefront', { ...ALL_SECTIONS, ...compact({ gallery, bulkPricing, provenance, upsells }) }) as unknown as ProductSlots)),
    [slots, gallery, bulkPricing, provenance, upsells],
  );
  const s = slots ?? legacy!;
  const { brand } = useSettings();
  const { id } = useParams();
  const productId = Number(id);
  const query = useProductView(productId);
  const catalog = useCatalog();
  const product = query.data;
  const navigate = useNavigate();
  const { search } = useLocation();
  // A choice replaces the entry (Back leaves the product, not each choice), keeps the query string, and does not scroll.
  // flushSync: the address, picker, title, price and button change in one commit, so a quick second choice is
  // never computed from the product just left (a transition would leave that window open).
  const choose = useCallback(
    (next: { id: number }) => void navigate(`/p/${next.id}${search}`, { replace: true, preventScrollReset: true, flushSync: true }),
    [navigate, search],
  );
  const options = useProductOptions(product, choose, useAutoOptions(s));
  const picker = useVariationPicker();
  const data = useMemo(() => (product ? productData(product, catalog.data?.categories ?? [], undefined, options) : null), [product, catalog.data, options]);
  const value = useMemo(() => (data ? { data, views: PAGE_VIEWS } : null), [data]);
  const autoCoa = useAutoCoa(product, s);
  // The layout's two columns start at 48em. Resolved synchronously (as CartRoute does) so a desktop visitor never
  // sees the report at the foot of the page for a frame before it moves under the photo.
  const twoColumns = useMediaQuery(TWO_COLUMNS, false, { getInitialValueInEffect: false });
  const { editing } = useBuilderMode();

  // The tab is part of the page: name it after what the shopper is looking at,
  // and hand the shop's own title back when they leave.
  useEffect(() => {
    if (!product) return;
    document.title = `${product.displayName} — ${brand.name}`;
    return () => {
      document.title = brand.title;
    };
  }, [product, brand.name, brand.title]);

  if (Number.isNaN(productId)) return <NotFound />;
  if (query.isPending) return <PageSkeleton inline />;
  if (query.isError || !product || !value) return <NotFound retry={() => void query.refetch()} error={query.error} />;

  // No media column when nothing in the slot will draw: an empty slot, or only the gallery of a product with no photo
  // (the editor still draws the gallery's plate, so it counts there). Other parts the owner placed keep the column.
  const mediaShows = slotShows(s.media.items, product.imageProductId === null && !editing ? GALLERY_SILENT : NO_SILENT);
  // Side by side, an automatically placed report goes under the photo so it is in view without scrolling; stacked
  // (a phone) it stays after the details. Either way it renders in exactly one place.
  const twoColumnsWithMedia = twoColumns && mediaShows;
  const coaUnderImage = twoColumnsWithMedia && autoCoa;
  return (
    <ProductFamily.Provider value={value}>
      <article className={`${classes.page} ${FADE}`}>
        {s.top()}
        <div className={mediaShows ? classes.layout : `${classes.layout} ${classes.layoutNoImage}`}>
          {coaUnderImage ? (
            // The whole stack is the sticky unit (not the photo alone, which the report would scroll under).
            <div className={classes.mediaStack}>
              {s.media({ className: classes.mediaShort })}
              <PageCoa props={{}} />
            </div>
          ) : mediaShows ? (
            s.media({ className: classes.media })
          ) : null}
          {(autoCoa && !coaUnderImage) || picker ? (
            // The owner's parts keep the exact element `s.main({ className })` draws (in the editor that is the
            // DropZone itself, so they stay its direct children), and the report follows in an outer column with
            // the same gap. Only a product that has a report gets this wrapper, and with the option picker on every
            // product does, in every layout: the report (or, on a shared link, the catalogue and so the picker) can
            // arrive after the parts are on screen, and choosing another variation can add or drop its photo or
            // report (which moves the report under the photo, or off it). A wrapper that appears or goes then
            // would remount the parts (the picker loses focus).
            <div className={classes.detail}>
              {s.main({ className: classes.detail })}
              {autoCoa && !coaUnderImage ? <PageCoa props={{}} /> : null}
            </div>
          ) : (
            s.main({ className: classes.detail })
          )}
        </div>
        {s.below()}
      </article>
    </ProductFamily.Provider>
  );
}

function NotFound({ retry, error }: { retry?: () => void; error?: unknown }) {
  const { t } = useText();
  // Only with a non-default warehouse chosen: the product may simply not be stocked there.
  const notCarried = useNotCarried(error);
  return (
    <EmptyState
      eyebrow={t('product.detail.product')}
      title={t('product.detail.notFoundTitle')}
      description={notCarried ? notCarried.message : t('product.detail.notFoundDetail')}
      action={
        retry ? (
          <div className={classes.notFoundActions}>
            {notCarried ? <SwitchBackButton label={notCarried.switchLabel} onClick={notCarried.switchBack} /> : null}
            <Button variant="default" size="sm" onClick={retry}>
              {t('common.actions.tryAgain')}
            </Button>
            <Button component={Link} to="/" variant="subtle" size="sm">
              {t('product.detail.browse')}
            </Button>
          </div>
        ) : (
          <Button component={Link} to="/" variant="default" size="sm">
            {t('product.detail.browse')}
          </Button>
        )
      }
    />
  );
}
