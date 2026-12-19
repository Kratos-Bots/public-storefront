import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { Suspense } from 'react';
import type { Product } from '@/types/catalog.ts';
import type { StorefrontSettings } from '@/types/settings.ts';
import { baseProduct, catalogOf, MATE, SETTINGS, variation } from './helpers/product-fixtures.ts';

const api = vi.hoisted(() => ({ fetchCatalog: vi.fn(), fetchProduct: vi.fn() }));
vi.mock('@/api/catalog.ts', () => api);
const state = vi.hoisted(() => ({ settings: {} as StorefrontSettings }));
vi.mock('@/app/settings.ts', () => ({ useSettings: () => state.settings }));

import { RenderDoc } from '@/builder/render.tsx';
import { PageSetContext } from '@/builder/page-set-context.ts';
import { BLOCKS } from '@/builder/registry.ts';
import { part } from '@/builder/parts.ts';
import { ProductDetailSheet, SHEET_VIEWS } from '@/features/catalog/ProductDetailSheet.tsx';
import { BuilderModeProvider } from '@/builder/mode.ts';
import { useProductView } from '@/features/catalog/use-catalog.ts';
import { EditorBlock } from '@/builder/editor/EditorBlock.tsx';
import { ProductFamily } from '@/builder/families.ts';
import { PAGE_VIEWS } from '@/features/catalog/ProductDetailPage.tsx';
import { productData } from '@/features/catalog/product-parts.tsx';
import { buildPicker } from '@/features/catalog/option-picker.ts';
import { EMPTY_ROOT, type ComponentData, type LayoutKind, type PuckDoc } from '@/builder/types.ts';

const S1 = variation(10, { size: 'S', pack: 'Single', price: 12 });
const S3 = variation(11, { size: 'S', pack: 'Triple', price: 30 });
const M1 = variation(12, { size: 'M', pack: 'Single', price: 15 });
const FAMILY = [S1, S3, M1];

const on = (flag: boolean | undefined = true) => { state.settings = { ...SETTINGS, features: { ...SETTINGS.features, variationPicker: flag } } as unknown as StorefrontSettings; };
const slotDoc = (slots: Record<string, ComponentData[]>): PuckDoc => ({ root: { props: { ...EMPTY_ROOT } },
  content: [{ type: 'ProductDetail', props: { id: 'pd', sku: 'inherit', top: [], media: [], main: [], below: [], ...slots } }] });
const p = (type: string) => part(type, 'pd');
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function renderPage(doc: PuckDoc, layout: LayoutKind = 'storefront') {
  return render(
    <QueryClientProvider client={client()}><MantineProvider env="test"><MemoryRouter initialEntries={['/p/10']}><Routes>
      <Route path="/p/:id" element={<Suspense fallback={null}><RenderDoc doc={doc} docKey="product" layout={layout} /></Suspense>} />
    </Routes></MemoryRouter></MantineProvider></QueryClientProvider>,
  );
}

beforeEach(() => {
  on();
  api.fetchCatalog.mockResolvedValue(catalogOf(...FAMILY, MATE));
  api.fetchProduct.mockImplementation((id: number) => Promise.resolve([...FAMILY, MATE].find((x) => x.id === id)));
});
afterEach(() => { cleanup(); api.fetchCatalog.mockReset(); api.fetchProduct.mockReset(); });

describe('the ProductOptions part', () => {
  it('is a registered product part called Option picker', () => {
    expect(BLOCKS.ProductOptions).toBeDefined();
    expect(BLOCKS.ProductOptions!.label).toBe('Option picker');
    expect(BLOCKS.ProductOptions!.part).toEqual({ family: 'product' });
  });

  it('a placed part draws the picker where the owner put it, and the automatic one is not drawn', async () => {
    const doc = slotDoc({ main: [p('ProductTitle'), p('ProductPrice'), p('ProductOptions'), p('ProductDescription'), p('ProductAddToCart')] });
    const { container } = renderPage(doc);
    await screen.findByRole('combobox', { name: 'Size' });
    expect(container.querySelectorAll('[data-sf-picker]')).toHaveLength(1);
    const root = container.querySelector('[data-sf-picker]')!;
    // Owner's order: after the price, before the Add to cart button; the button is not its next sibling's business.
    expect(root.compareDocumentPosition(screen.getByRole('button', { name: /^Add/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(root.compareDocumentPosition(screen.getByRole('heading', { level: 1 })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('a placed part counts even when Add to cart is not on the page: still once', async () => {
    const doc = slotDoc({ main: [p('ProductTitle'), p('ProductPrice'), p('ProductOptions')] });
    const { container } = renderPage(doc);
    await screen.findByRole('combobox', { name: 'Size' });
    expect(container.querySelectorAll('[data-sf-picker]')).toHaveLength(1);
  });

  it('with no placed part and no Add to cart part the page draws no picker at all', async () => {
    const doc = slotDoc({ main: [p('ProductTitle'), p('ProductPrice')] });
    const { container } = renderPage(doc);
    await screen.findByRole('heading', { level: 1, name: 'Trail Oats S Single' });
    expect(container.querySelector('[data-sf-picker]')).toBeNull();
  });

  it('draws nothing for a product with no family, and with the flag off', async () => {
    api.fetchProduct.mockResolvedValue(baseProduct({ id: 10 }));
    const doc = slotDoc({ main: [p('ProductTitle'), p('ProductOptions'), p('ProductAddToCart')] });
    const first = renderPage(doc);
    await screen.findByRole('heading', { level: 1 });
    expect(first.container.querySelector('[data-sf-picker]')).toBeNull();
    cleanup();
    on(false);
    api.fetchProduct.mockImplementation((id: number) => Promise.resolve([...FAMILY, MATE].find((x) => x.id === id)));
    const off = renderPage(doc);
    await screen.findByRole('heading', { level: 1, name: 'Trail Oats S Single' });
    expect(off.container.querySelector('[data-sf-picker]')).toBeNull();
  });

  it('on the sheet a placed part draws nothing; the footer draws the one picker', async () => {
    on(); state.settings = { ...state.settings, features: { ...state.settings.features, layout: 'menu' } } as StorefrontSettings;
    const doc = slotDoc({ main: [p('ProductTitle'), p('ProductOptions'), p('ProductPrice')] });
    const ctx = { layout: 'menu' as LayoutKind, pageSet: { schemaVersion: 1, shell: { root: { props: { ...EMPTY_ROOT } }, content: [] }, pages: { product: doc } } as never };
    render(
      <QueryClientProvider client={client()}><MantineProvider env="test"><MemoryRouter initialEntries={['/']}>
        <PageSetContext.Provider value={ctx}><ProductDetailSheet productId={10} onClose={() => {}} onSelect={() => {}} /></PageSetContext.Provider>
      </MemoryRouter></MantineProvider></QueryClientProvider>,
    );
    const select = await screen.findByRole('combobox', { name: 'Size' });
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    // The sheet's pinned footer (Sheet.module.css), not only the stack the picker sits in.
    const footer = select.closest<HTMLElement>('[class*="footer"]:not([class*="footerStack"])');
    expect(footer).not.toBeNull();
    expect(footer!.querySelector('[class*="footerStack"]')).not.toBeNull();
  });
});

describe('the placed part on the real sheet, while editing', () => {
  const sheetWith = (id: number, editing: boolean) => {
    state.settings = { ...state.settings, features: { ...state.settings.features, layout: 'menu' } } as StorefrontSettings;
    const doc = slotDoc({ main: [p('ProductTitle'), p('ProductOptions'), p('ProductPrice')] });
    const ctx = { layout: 'menu' as LayoutKind, pageSet: { schemaVersion: 1, shell: { root: { props: { ...EMPTY_ROOT } }, content: [] }, pages: { product: doc } } as never };
    return render(
      <QueryClientProvider client={client()}><MantineProvider env="test"><MemoryRouter initialEntries={['/']}>
        <BuilderModeProvider value={{ editing, previewAs: null }}>
          <PageSetContext.Provider value={ctx}><ProductDetailSheet productId={id} onClose={() => {}} onSelect={() => {}} /></PageSetContext.Provider>
        </BuilderModeProvider>
      </MemoryRouter></MantineProvider></QueryClientProvider>,
    );
  };
  const NOTE = 'The option picker sits above the Add to cart button on the sheet.';

  it('says where the picker is for a product with a family', async () => {
    sheetWith(10, true);
    await screen.findByRole('combobox', { name: 'Size' });
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
  });

  it('says nothing for a shopper, and nothing for a product without a family', async () => {
    sheetWith(10, false);
    await screen.findByRole('combobox', { name: 'Size' });
    expect(screen.queryByText(NOTE)).toBeNull();
    cleanup();
    sheetWith(2, true);
    await screen.findByRole('heading', { level: 2, name: 'Trail Tin' });
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});

describe('the part in the editor canvas', () => {
  const inCanvas = (options: Parameters<typeof productData>[3]) => render(
    <MantineProvider env="test"><MemoryRouter>
      <ProductFamily.Provider value={{ data: productData(S1, [], undefined, options), views: PAGE_VIEWS }}>
        <EditorBlock def={BLOCKS.ProductOptions!} props={{ ...BLOCKS.ProductOptions!.defaultProps, id: 'po', puck: {}, editMode: true }} docKey="product" layout="storefront" />
      </ProductFamily.Provider>
    </MemoryRouter></MantineProvider>,
  );

  it('on the menu and web-app sheet the placed part says where the picker is, not that it has nothing to show', async () => {
    const { container } = render(
      <MantineProvider env="test"><MemoryRouter>
        <BuilderModeProvider value={{ editing: true, previewAs: null }}>
          <ProductFamily.Provider value={{ data: productData(S1, [], undefined, { axes: buildPicker(FAMILY, 10), choose: () => {}, auto: false }), views: SHEET_VIEWS }}>
            <EditorBlock def={BLOCKS.ProductOptions!} props={{ ...BLOCKS.ProductOptions!.defaultProps, id: 'po', puck: {}, editMode: true }} docKey="product" layout="menu" />
          </ProductFamily.Provider>
        </BuilderModeProvider>
      </MemoryRouter></MantineProvider>,
    );
    await waitFor(() => expect(container).toHaveTextContent('The option picker sits above the Add to cart button on the sheet.'));
    expect(container.querySelector('[data-sf-builder-empty]')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('on the sheet a shopper (not editing) gets nothing from the placed part', () => {
    const { container } = render(
      <MantineProvider env="test"><MemoryRouter>
        <ProductFamily.Provider value={{ data: productData(S1, [], undefined, { axes: buildPicker(FAMILY, 10), choose: () => {}, auto: false }), views: SHEET_VIEWS }}>
          <ProductFamily.PartHost name="ProductOptions" props={{}} />
        </ProductFamily.Provider>
      </MemoryRouter></MantineProvider>,
    );
    expect([...container.children].filter((c) => c.tagName !== 'STYLE')).toHaveLength(0);
  });

  it('a placed part for a product without a family shows the short editor hint, like the other empty parts', async () => {
    const { container } = inCanvas(undefined);
    await waitFor(() => expect(container.querySelector('[data-sf-builder-empty]')).toHaveTextContent('Option picker has nothing to show yet'));
  });

  it('and the picker itself when the product has a family', () => {
    const { container } = inCanvas({ axes: buildPicker(FAMILY, 10), choose: () => {}, auto: false });
    expect(screen.getByRole('combobox', { name: 'Size' })).toBeInTheDocument();
    expect(container.querySelector('[data-sf-builder-empty]')).toBeNull();
  });
});

describe('the Goes with block', () => {
  const doc: PuckDoc = { root: { props: { ...EMPTY_ROOT } }, content: [{ type: 'Upsells', props: { id: 'u', productId: null } }] };
  const goesWith = (p: Product): Product => ({ ...p, upsellProductIds: [2] });

  it('keeps showing its rail while a variation\'s own request is out (the catalogue entry stands in)', async () => {
    api.fetchCatalog.mockResolvedValue(catalogOf(...FAMILY.map(goesWith), MATE));
    api.fetchProduct.mockImplementation(() => new Promise(() => {}));
    renderPage(doc);
    expect(await screen.findByText('Trail Tin')).toBeInTheDocument();
  });

  it('with the flag off waits for the request, as before', async () => {
    on(false);
    api.fetchCatalog.mockResolvedValue(catalogOf(...FAMILY.map(goesWith), MATE));
    api.fetchProduct.mockImplementation(() => new Promise(() => {}));
    renderPage(doc);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText('Trail Tin')).toBeNull();
  });
});

describe('useProductView', () => {
  function Probe({ id }: { id: number | null }) {
    const q = useProductView(id);
    return <p data-testid="probe">{q.isPending ? 'pending' : q.isError ? 'error' : (q.data as Product | undefined)?.displayName ?? 'none'}</p>;
  }
  const mountProbe = (id: number | null) => render(<QueryClientProvider client={client()}><Probe id={id} /></QueryClientProvider>);

  it('with the picker on shows the catalogue entry until the request answers, then the answer', async () => {
    api.fetchProduct.mockImplementation(() => new Promise(() => {}));
    const view = mountProbe(12);
    expect(screen.getByTestId('probe')).toHaveTextContent('pending');
    await screen.findByText('Trail Oats M Single');
    view.unmount();
  });

  it('with the picker off behaves exactly like useProduct: pending while the request is out', async () => {
    on(false);
    api.fetchProduct.mockImplementation(() => new Promise(() => {}));
    mountProbe(12);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByTestId('probe')).toHaveTextContent('pending');
  });

  it('never shows another id\'s data under a new id that the catalogue lacks', async () => {
    api.fetchProduct.mockImplementation((id: number) => (id === 10 ? Promise.resolve(S1) : new Promise(() => {})));
    // One client throughout, as in the app: the previous id's data is in the cache while the new id is asked for.
    const shared = client();
    const { rerender } = render(<QueryClientProvider client={shared}><Probe id={10} /></QueryClientProvider>);
    await screen.findByText('Trail Oats S Single');
    api.fetchCatalog.mockResolvedValue(catalogOf(S1, MATE));
    rerender(<QueryClientProvider client={shared}><Probe id={99} /></QueryClientProvider>);
    expect(screen.getByTestId('probe')).toHaveTextContent('pending');
    expect(screen.queryByText('Trail Oats S Single')).toBeNull();
  });

  it('makes no extra request with the flag off', async () => {
    on(false);
    mountProbe(10);
    await screen.findByText('Trail Oats S Single');
    // Give a stray catalogue request time to start before saying there was none.
    await new Promise((r) => setTimeout(r, 30));
    expect(api.fetchProduct).toHaveBeenCalledTimes(1);
    expect(api.fetchCatalog).not.toHaveBeenCalled();
  });
});
