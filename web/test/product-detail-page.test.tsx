import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { Catalog, Product } from '@/types/catalog.ts';
import type { StorefrontSettings } from '@/types/settings.ts';

vi.mock('@/app/settings.ts', () => ({
  useSettings: () =>
    ({
      currency: 'GBP',
      brand: { name: 'Shop', title: 'Shop', tagline: '', links: { whatsapp: null, telegram: null } },
      features: { ordering: true, upsell: false },
    }) as unknown as StorefrontSettings,
}));

const state = vi.hoisted(() => ({ catalog: undefined as Catalog | undefined }));

vi.mock('@/features/catalog/use-catalog.ts', () => ({
  CATALOG_KEY: ['catalog'],
  useCatalog: () => ({ data: state.catalog, isPending: false, isError: false, refetch: () => {} }),
  useProduct: (id: number | null) => ({
    data: id == null ? undefined : state.catalog?.products.find((p) => p.id === id),
    isPending: false,
    isError: false,
    refetch: () => {},
  }),
  useProductView: (id: number | null) => ({
    data: id == null ? undefined : state.catalog?.products.find((p) => p.id === id),
    isPending: false,
    isError: false,
    refetch: () => {},
  }),
}));

import { ProductDetailPage, PAGE_VIEWS } from '@/features/catalog/ProductDetailPage.tsx';
import { BuilderModeProvider } from '@/builder/mode.ts';
import type { ProductSlots } from '@/builder/families.ts';
import { fixedSlot } from '@/builder/parts.ts';
import type { ComponentData } from '@/builder/types.ts';

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 1, sku: 'SKU-1', name: 'Product', displayName: 'Product', shortDisplayName: null, shortDescription: null, description: null,
    categoryId: null, categoryName: null, sortOrder: 0, price: 29, inStock: true, lowStockAlert: false,
    isActive: true, isPreorder: false, preorderEta: null, pricingTiers: [], upsellProductIds: [],
    excludedFromFreeShipping: false, imageProductId: null, provenance: null,
    minOrderQuantity: null, maxOrderQuantity: null, ...overrides,
  };
}

function mount(p: Product) {
  state.catalog = { products: [p], categories: [] };
  return render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={[`/p/${p.id}`]}>
        <Routes>
          <Route path="/p/:id" element={<ProductDetailPage />} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}

afterEach(() => cleanup());

/** A document whose media slot holds `types`, each drawn as the part `view` (the gallery's real view, or a stand-in). */
function mediaSlots(types: string[]): ProductSlots {
  const items = types.map((type, i) => ({ type, props: { id: `${type}-${i}` } }) as unknown as ComponentData);
  const part = (type: string) => (type === 'ProductGallery' ? <PAGE_VIEWS.ProductGallery props={{}} /> : <aside data-testid="owner-part">{type}</aside>);
  const none = fixedSlot(null, []);
  return { top: none, media: fixedSlot(<>{types.map((t, i) => <span key={i}>{part(t)}</span>)}</>, items), main: fixedSlot(<h1>Product</h1>, []), below: none };
}
function mountSlots(p: Product, slots: ProductSlots, editing = false) {
  state.catalog = { products: [p], categories: [] };
  return render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={[`/p/${p.id}`]}>
        <BuilderModeProvider value={{ editing, previewAs: null }}>
          <Routes><Route path="/p/:id" element={<ProductDetailPage slots={slots} />} /></Routes>
        </BuilderModeProvider>
      </MemoryRouter>
    </MantineProvider>,
  );
}

describe('ProductDetailPage', () => {
  it('draws no photo box for an image-less product and lays the page out in one column', () => {
    const { container } = mount(product({ imageProductId: null }));
    expect(container.querySelector('[class*="media"]')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg[aria-hidden="true"]')).toBeNull();
    expect(container.querySelector('[class*="layoutNoImage"]')).not.toBeNull();
  });

  it('keeps the media column and the two-up layout for a product with an image', () => {
    const { container } = mount(product({ imageProductId: 9 }));
    expect(container.querySelector('[class*="media"]')).not.toBeNull();
    expect(container.querySelector('[class*="layoutNoImage"]')).toBeNull();
  });
});

describe('ProductDetailPage media slot without a photo', () => {
  it('keeps the column for another part the owner placed in it', () => {
    const { container, getByTestId } = mountSlots(product({ imageProductId: null }), mediaSlots(['ProductGallery', 'OwnerNote']));
    expect(getByTestId('owner-part')).toBeInTheDocument();
    expect(container.querySelector('[class*="layoutNoImage"]')).toBeNull();
    expect(container.querySelector('svg[aria-hidden="true"]')).toBeNull();
  });

  it('collapses when the gallery is all the slot holds', () => {
    const { container } = mountSlots(product({ imageProductId: null }), mediaSlots(['ProductGallery']));
    expect(container.querySelector('[class*="layoutNoImage"]')).not.toBeNull();
  });

  it('keeps the plate in the page editor so the part can be selected', () => {
    const { container } = mountSlots(product({ imageProductId: null }), mediaSlots(['ProductGallery']), true);
    expect(container.querySelector('[class*="layoutNoImage"]')).toBeNull();
    expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });
});

/** Pretends the window is (or is not) wide enough for the two-column layout; restored after each test. */
const realMatchMedia = window.matchMedia;
function setWide(wide: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: wide && query.includes('48em'), media: query, onchange: null, addListener() {}, removeListener() {},
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}
afterEach(() => { window.matchMedia = realMatchMedia; });

const COA = { id: 1, lab: 'Example Labs', sampleName: null, mgAmount: 10, purity: 99.9, batch: 'B-1', testDate: '1 May 2026', reportUrl: 'https://example.com/r/1', fileKey: null };

describe('ProductDetailPage lab report placement', () => {
  const heading = (c: HTMLElement) => c.querySelectorAll('#coa-heading');
  const mediaStack = (c: HTMLElement) => c.querySelector('[class*="mediaStack"]');

  it('puts an automatically placed report under the photo, once, when the columns sit side by side', () => {
    setWide(true);
    const { container } = mount(product({ imageProductId: 9, coas: [COA] }));
    expect(heading(container)).toHaveLength(1);
    const stack = mediaStack(container)!;
    expect(stack).not.toBeNull();
    expect(stack.contains(container.querySelector('#coa-heading'))).toBe(true);
    // The photo comes first, the report after it, both in the left column.
    expect(stack.querySelector('img')).not.toBeNull();
    expect(stack.firstElementChild!.compareDocumentPosition(container.querySelector('#coa-heading')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps it after the details when the layout is one column', () => {
    setWide(false);
    const { container } = mount(product({ imageProductId: 9, coas: [COA] }));
    expect(heading(container)).toHaveLength(1);
    expect(mediaStack(container)).toBeNull();
    const detail = container.querySelector('#coa-heading')!.closest('[class*="detail"]');
    expect(detail).not.toBeNull();
    // After the media column in document order, and inside the details column rather than under the photo.
    expect(container.querySelector('[class*="media"]')!.compareDocumentPosition(container.querySelector('#coa-heading')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('follows the details, in one column, when the product has no photo, on a wide window', () => {
    setWide(true);
    const { container } = mount(product({ imageProductId: null, coas: [COA] }));
    expect(heading(container)).toHaveLength(1);
    expect(mediaStack(container)).toBeNull();
    expect(container.querySelector('[class*="layoutNoImage"]')).not.toBeNull();
    expect(container.querySelector('#coa-heading')!.closest('[class*="detail"]')).not.toBeNull();
    expect(container.querySelector('svg[aria-hidden="true"][fill="none"]')).not.toBeNull(); // the report's own icon, not a photo plate
  });

  it('adds nothing for a product without a report', () => {
    setWide(true);
    const { container } = mount(product({ imageProductId: 9, coas: [] }));
    expect(heading(container)).toHaveLength(0);
    expect(mediaStack(container)).toBeNull();
  });
});
