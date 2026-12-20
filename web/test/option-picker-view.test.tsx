import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Outlet, Route, Routes, useLocation, useNavigationType } from 'react-router';
import { useState } from 'react';
import type { Product } from '@/types/catalog.ts';
import type { StorefrontSettings } from '@/types/settings.ts';
import { baseProduct, catalogOf, MATE, SETTINGS, variation } from './helpers/product-fixtures.ts';

const api = vi.hoisted(() => ({ fetchCatalog: vi.fn(), fetchProduct: vi.fn() }));
vi.mock('@/api/catalog.ts', () => api);
const state = vi.hoisted(() => ({ settings: {} as StorefrontSettings, navigations: [] as unknown[][] }));
vi.mock('@/app/settings.ts', () => ({ useSettings: () => state.settings }));
vi.mock('react-router', async (orig) => {
  const real = await orig<typeof import('react-router')>();
  return {
    ...real,
    useNavigate: () => {
      const go = real.useNavigate();
      return ((...args: unknown[]) => { state.navigations.push(args); return (go as (...a: unknown[]) => unknown)(...args); }) as ReturnType<typeof real.useNavigate>;
    },
  };
});

import { OptionPicker } from '@/features/catalog/OptionPicker.tsx';
import { ProductDetailPage } from '@/features/catalog/ProductDetailPage.tsx';
import { ProductDetailSheet } from '@/features/catalog/ProductDetailSheet.tsx';
import { ProductList } from '@/features/catalog/ProductList.tsx';
import { buildPicker } from '@/features/catalog/option-picker.ts';

const settings = (variationPicker: boolean | undefined, features: Record<string, unknown> = {}): StorefrontSettings =>
  ({ ...SETTINGS, features: { ...SETTINGS.features, variationPicker, ...features } }) as unknown as StorefrontSettings;

// S Single, S Triple (sold out), M Single. There is no M Triple.
const S1 = variation(10, { size: 'S', pack: 'Single', price: 12 });
const S3 = variation(11, { size: 'S', pack: 'Triple', price: 30, inStock: false });
const M1 = variation(12, { size: 'M', pack: 'Single', price: 15 });
const FAMILY = [S1, S3, M1];

/** A request the test settles by hand. */
function deferred<T>() {
  let resolve!: (v: T) => void; let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const never = () => new Promise<Product>(() => {});

function Where() {
  const l = useLocation(); const type = useNavigationType();
  return <p data-testid="where" data-type={type}>{l.pathname}{l.search}</p>;
}
function wrap(children: React.ReactNode, path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}><MantineProvider env="test"><MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/p/:id" element={<>{children}<Where /></>} /></Routes>
    </MemoryRouter></MantineProvider></QueryClientProvider>,
  );
}
const page = (path = '/p/10') => wrap(<ProductDetailPage />, path);

function serve(products: Product[], detail: Record<number, () => Promise<Product>> = {}) {
  api.fetchCatalog.mockResolvedValue(catalogOf(...products, MATE));
  api.fetchProduct.mockImplementation((id: number) => (detail[id] ? detail[id]() : Promise.resolve(products.find((p) => p.id === id) ?? MATE)));
}

beforeEach(() => { state.settings = settings(true); state.navigations = []; });
afterEach(() => { cleanup(); api.fetchCatalog.mockReset(); api.fetchProduct.mockReset(); });

describe('OptionPicker', () => {
  const pick = (products: Product[], current: number) => buildPicker(products, current);
  const view = (products: Product[], current: number, choose = vi.fn(), extra: Record<string, unknown> = {}) =>
    render(<MantineProvider env="test"><OptionPicker axes={pick(products, current)} product={products.find((p) => p.id === current)!} choose={choose} {...extra} /></MantineProvider>);

  it('draws a dropdown axis as a labelled native select with the current value chosen', () => {
    view(FAMILY, 10);
    const select = screen.getByRole('combobox', { name: 'Size' }) as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect(select.value).toBe('s');
    expect([...select.options].map((o) => o.textContent)).toEqual(['S', 'M']);
  });

  it('draws a buttons axis as native radios in a radiogroup named by the option', () => {
    view(FAMILY, 10);
    const group = screen.getByRole('radiogroup', { name: 'Pack' });
    const radios = within(group).getAllByRole('radio') as HTMLInputElement[];
    expect(radios.every((r) => r.tagName === 'INPUT' && r.type === 'radio')).toBe(true);
    expect(radios.map((r) => r.checked)).toEqual([true, false]);
  });

  it('disables a combination that does not exist, and leaves a sold-out one selectable with the words', () => {
    view(FAMILY, 12);
    const radios = within(screen.getByRole('radiogroup', { name: 'Pack' })).getAllByRole('radio') as HTMLInputElement[];
    // With M chosen there is no Triple.
    expect(radios[1]!.disabled).toBe(true);
    cleanup();
    view(FAMILY, 10);
    const sold = within(screen.getByRole('radiogroup', { name: 'Pack' })).getByRole('radio', { name: 'Triple — out of stock' }) as HTMLInputElement;
    expect(sold.disabled).toBe(false);
    expect(screen.getByText('Triple — out of stock')).toBeInTheDocument();
  });

  it('says out of stock in the text of a dropdown value too', () => {
    const out = [variation(10, { size: 'S', pack: 'Single' }), variation(11, { size: 'M', pack: 'Single', inStock: false })];
    view(out, 10);
    expect(screen.getByRole('option', { name: 'M — out of stock' })).toBeInTheDocument();
  });

  it('calls choose with the product id a value leads to', () => {
    const choose = vi.fn();
    view(FAMILY, 10, choose);
    fireEvent.change(screen.getByRole('combobox', { name: 'Size' }), { target: { value: 'm' } });
    expect(choose).toHaveBeenCalledWith(12);
    choose.mockClear();
    fireEvent.click(screen.getByRole('radio', { name: 'Triple — out of stock' }));
    expect(choose).toHaveBeenCalledWith(11);
  });

  it('does not choose the value that is already chosen', () => {
    const choose = vi.fn();
    view(FAMILY, 10, choose);
    fireEvent.click(screen.getByRole('radio', { name: 'Single' }));
    expect(choose).not.toHaveBeenCalled();
  });

  it('a family told apart only by name is one dropdown labelled Option', () => {
    const plain = [baseProduct({ id: 1, name: 'Red', parentId: 5 }), baseProduct({ id: 2, name: 'Blue', parentId: 5 })];
    view(plain, 1);
    expect(screen.getByRole('combobox', { name: 'Option' })).toBeInTheDocument();
  });

  it('draws nothing without axes', () => {
    const { container } = render(<MantineProvider env="test"><OptionPicker axes={[]} product={S1} choose={() => {}} /></MantineProvider>);
    expect(container.querySelector('[data-sf-picker]')).toBeNull();
    expect(container.querySelector('select, input')).toBeNull();
  });

  it('keeps a polite live region that is empty until a choice, then names the product, price and stock', () => {
    const { container, rerender } = view(FAMILY, 10);
    const region = container.querySelector('[aria-live="polite"]')!;
    expect(region).not.toBeNull();
    expect(region.textContent).toBe('');
    fireEvent.change(screen.getByRole('combobox', { name: 'Size' }), { target: { value: 'm' } });
    rerender(<MantineProvider env="test"><OptionPicker axes={pick(FAMILY, 12)} product={M1} choose={() => {}} /></MantineProvider>);
    expect(container.querySelector('[aria-live="polite"]')!.textContent).toBe('Trail Oats M Single, £15.00, In Stock');
  });
});

describe('the product page picker', () => {
  it('chooses by replacing the entry, keeping the query string and the scroll', async () => {
    serve(FAMILY);
    page('/p/10?ref=abc');
    const select = await screen.findByRole('combobox', { name: 'Size' });
    fireEvent.change(select, { target: { value: 'm' } });
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/p/12?ref=abc'));
    expect(screen.getByTestId('where')).toHaveAttribute('data-type', 'REPLACE');
    expect(state.navigations.at(-1)).toEqual(['/p/12?ref=abc', { replace: true, preventScrollReset: true, flushSync: true }]);
  });

  it('shows the chosen product at once while its request is pending: no skeleton, focus stays', async () => {
    serve(FAMILY, { 12: never });
    page();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    select.focus();
    fireEvent.change(select, { target: { value: 'm' } });
    await screen.findByRole('heading', { level: 1, name: 'Trail Oats M Single' });
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull();
    expect(screen.getByText('£15.00')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Size' })).toBe(select);
    expect(document.activeElement).toBe(select);
  });

  it('keeps focus on a radio too', async () => {
    serve(FAMILY, { 11: never });
    page();
    const radio = await screen.findByRole('radio', { name: 'Triple — out of stock' });
    radio.focus();
    fireEvent.click(radio);
    await screen.findByRole('heading', { level: 1, name: 'Trail Oats S Triple' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Triple — out of stock' }));
  });

  it('shows the usual not-found state when the chosen id answers 404', async () => {
    const gone = deferred<Product>();
    serve(FAMILY, { 12: () => gone.promise });
    page();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Size' }), { target: { value: 'm' } });
    await screen.findByRole('heading', { level: 1, name: 'Trail Oats M Single' });
    await act(async () => { gone.reject(new Error('404')); });
    expect(await screen.findByText("We can't find that product")).toBeInTheDocument();
  });

  it('opens a shared link to a variation missing from the catalogue, shown as selected', async () => {
    api.fetchCatalog.mockResolvedValue(catalogOf(S1, S3, MATE));
    api.fetchProduct.mockImplementation((id: number) => Promise.resolve(id === 12 ? M1 : S1));
    page('/p/12');
    const select = (await screen.findByRole('combobox', { name: 'Size' })) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('m'));
    expect(screen.getByRole('heading', { level: 1, name: 'Trail Oats M Single' })).toBeInTheDocument();
  });

  it('opens a shared link to a sold-out variation, selected and not disabled', async () => {
    serve(FAMILY);
    page('/p/11');
    const radio = (await screen.findByRole('radio', { name: 'Triple — out of stock' })) as HTMLInputElement;
    expect(radio.checked).toBe(true);
    expect(radio.disabled).toBe(false);
  });

  it('draws the picker once, directly before Add to cart', async () => {
    serve(FAMILY);
    const { container } = page();
    await screen.findByRole('combobox', { name: 'Size' });
    expect(container.querySelectorAll('[data-sf-picker]')).toHaveLength(1);
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    const root = container.querySelector('[data-sf-picker]')!;
    expect(root.nextElementSibling).toBe(screen.getByRole('button', { name: /^Add/ }));
  });

  it('still works with ordering off, where there is no Add to cart', async () => {
    state.settings = settings(true, { ordering: false });
    serve(FAMILY);
    page();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    fireEvent.change(select, { target: { value: 'm' } });
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/p/12'));
  });

  it('the picker is not drawn at all with the flag off, or absent', async () => {
    for (const flag of [false, undefined]) {
      state.settings = settings(flag);
      serve(FAMILY);
      const { container, unmount } = page();
      await screen.findByRole('heading', { level: 1, name: 'Trail Oats S Single' });
      expect(container.querySelector('[data-sf-picker]')).toBeNull();
      expect(screen.queryByRole('combobox')).toBeNull();
      unmount();
    }
  });

  it('flag off: a pending request is still a skeleton and never borrows the list entry', async () => {
    state.settings = settings(false);
    serve(FAMILY, { 12: never });
    api.fetchCatalog.mockResolvedValue(catalogOf(...FAMILY, MATE));
    page('/p/12');
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('draws nothing for a product with no family, or a family of one', async () => {
    serve([baseProduct({ id: 10, parentId: 100, name: 'Only', displayName: 'Only' })]);
    page();
    await screen.findByRole('heading', { level: 1, name: 'Only' });
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('rapid choices answered out of order end on the last choice', async () => {
    const slow = deferred<Product>(); const quick = deferred<Product>();
    serve(FAMILY, { 12: () => slow.promise, 11: () => quick.promise });
    page();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Size' }), { target: { value: 'm' } });
    await screen.findByRole('heading', { level: 1, name: 'Trail Oats M Single' });
    // Back to S, then Triple, before M's answer arrives.
    fireEvent.change(screen.getByRole('combobox', { name: 'Size' }), { target: { value: 's' } });
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/p/10'));
    fireEvent.click(screen.getByRole('radio', { name: 'Triple — out of stock' }));
    await screen.findByRole('heading', { level: 1, name: 'Trail Oats S Triple' });
    await act(async () => { quick.resolve({ ...S3, price: 31 }); slow.resolve({ ...M1, price: 99 }); });
    expect(screen.getByRole('heading', { level: 1, name: 'Trail Oats S Triple' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('£31.00')).toBeInTheDocument());
    expect(screen.queryByText('£99.00')).toBeNull();
  });

  it('announces a choice, and nothing on first load', async () => {
    serve(FAMILY);
    const { container } = page();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    expect(container.querySelector('[aria-live="polite"][data-sf-picker-live]')!.textContent).toBe('');
    fireEvent.change(select, { target: { value: 'm' } });
    await waitFor(() => expect(container.querySelector('[data-sf-picker-live]')!.textContent).toBe('Trail Oats M Single, £15.00, In Stock'));
  });

  it('puts the answer\'s extras in without moving the picker', async () => {
    const answer = deferred<Product>();
    serve(FAMILY, { 12: () => answer.promise });
    page();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    fireEvent.change(select, { target: { value: 'm' } });
    await screen.findByRole('heading', { level: 1, name: 'Trail Oats M Single' });
    await act(async () => { answer.resolve({ ...M1, description: 'Fresh answer text.' }); });
    expect(await screen.findByText('Fresh answer text.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Size' })).toBe(select);
  });
});

describe('a late lab report', () => {
  const COA = { id: 1, lab: 'Example Labs', sampleName: null, mgAmount: 10, purity: 99.1, batch: 'B-1', testDate: '12 March 2026', reportUrl: 'https://example.com/r/1', fileKey: null };

  it.each([[false], [true]])('arriving with the answer does not move the picker (wide=%s)', async (wide) => {
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: wide && q.includes('48em'), media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      const answer = deferred<Product>();
      serve(FAMILY, { 12: () => answer.promise });
      const withImage = (p: Product) => ({ ...p, imageProductId: 5 });
      api.fetchCatalog.mockResolvedValue(catalogOf(...FAMILY.map(withImage), MATE));
      page();
      const select = await screen.findByRole('combobox', { name: 'Size' });
      select.focus();
      fireEvent.change(select, { target: { value: 'm' } });
      await screen.findByRole('heading', { level: 1, name: 'Trail Oats M Single' });
      expect(screen.queryByText('Certificate of analysis')).toBeNull();
      await act(async () => { answer.resolve({ ...withImage(M1), coas: [COA] }); });
      expect(await screen.findByText('Certificate of analysis')).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Size' })).toBe(select);
      expect(document.activeElement).toBe(select);
    } finally { window.matchMedia = real; }
  });
});

describe('a variation without a photo', () => {
  const COA = { id: 1, lab: 'Example Labs', sampleName: null, mgAmount: 10, purity: 99.1, batch: 'B-1', testDate: '12 March 2026', reportUrl: 'https://example.com/r/1', fileKey: null };

  // photo (S) -> no photo (M) -> photo (S): the picker stays the same element, with focus, on a phone and a desktop, with and without a report.
  it.each([[false, false], [true, false], [false, true], [true, true]])('keeps the picker mounted and focused (wide=%s, report=%s)', async (wide, report) => {
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: wide && q.includes('48em'), media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      const shaped = (p: Product) => ({ ...p, imageProductId: p.id === 12 ? null : 5, coas: report ? [COA] : undefined });
      const members = FAMILY.map(shaped);
      serve(members);
      page();
      const select = await screen.findByRole('combobox', { name: 'Size' });
      expect(document.querySelector('[class*="layoutNoImage"]')).toBeNull();
      select.focus();
      fireEvent.change(select, { target: { value: 'm' } });
      await screen.findByRole('heading', { level: 1, name: 'Trail Oats M Single' });
      expect(document.querySelector('[class*="layoutNoImage"]')).not.toBeNull();
      expect(screen.getByRole('combobox', { name: 'Size' })).toBe(select);
      expect(document.activeElement).toBe(select);
      fireEvent.change(select, { target: { value: 's' } });
      await screen.findByRole('heading', { level: 1, name: 'Trail Oats S Single' });
      expect(document.querySelector('[class*="layoutNoImage"]')).toBeNull();
      expect(screen.getByRole('combobox', { name: 'Size' })).toBe(select);
      expect(document.activeElement).toBe(select);
    } finally { window.matchMedia = real; }
  });
});

/** The Sheet's pinned footer around an element: the one that is not the picker's own stack. */
const pinnedFooter = (el: Element) => el.closest<HTMLElement>('[class*="footer"]:not([class*="footerStack"])')!;

describe('the product sheet picker', () => {
  function sheet(path = '/', onSelect = vi.fn(), id: number | null = 10) {
    return { onSelect, ...wrapAt(path, <ProductDetailSheet productId={id} onClose={() => {}} onSelect={onSelect} />) };
  }
  function wrapAt(path: string, el: React.ReactNode) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}><MantineProvider env="test"><MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/" element={el} /></Routes>
      </MemoryRouter></MantineProvider></QueryClientProvider>,
    );
  }

  it('draws the picker once, in the pinned footer, and chooses through onSelect', async () => {
    serve(FAMILY);
    const { onSelect } = sheet();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    const dialog = screen.getByRole('dialog');
    const footer = pinnedFooter(select);
    // The sheet's own pinned footer (Sheet.module.css), not the stack the picker sits in.
    expect(footer.className).not.toMatch(/footerStack/);
    expect(footer.querySelector('[class*="footerStack"]')).not.toBeNull();
    expect(dialog.contains(footer)).toBe(true);
    expect(within(footer).getByRole('button', { name: /^Add/ })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'm' } });
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 12 }));
  });

  it('draws nothing in the footer with the flag off', async () => {
    state.settings = settings(false);
    serve(FAMILY);
    sheet();
    await screen.findByRole('heading', { level: 2, name: 'Trail Oats S Single' });
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});

const OTHER = baseProduct({ id: 3, sku: 'NB-BAR-3', name: 'Oat Bar', displayName: 'Oat Bar', price: 3 });
const coa = (id: number) => ({ id, lab: 'Example Labs', sampleName: null, mgAmount: 10, purity: 99.1, batch: `B-${id}`, testDate: `${id} March 2026`, reportUrl: `https://example.com/r/${id}`, fileKey: null });
const withReports = (p: Product): Product => ({ ...p, coas: [coa(1), coa(2)] });

/** The sheet with its product held in state, as the list holds it in `?p=`; the buttons stand for an upsell tap. */
function SheetHost({ first }: { first: number }) {
  const [id, setId] = useState(first);
  return (
    <>
      <ProductDetailSheet productId={id} onClose={() => {}} onSelect={(p) => setId(p.id)} />
      {[2, 3].map((n) => <button key={n} type="button" data-testid={`go-${n}`} onClick={() => setId(n)} />)}
    </>
  );
}
const mountSheet = (first = 10) => wrap(<SheetHost first={first} />, '/p/10');
const bodyScroller = () => screen.getByRole('dialog').querySelector<HTMLElement>('[class*="body"]')!;

describe('the sheet body when the sheet moves to another product', () => {
  const scrolled = new WeakMap<Element, number>();
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
      configurable: true,
      get(this: Element) { return scrolled.get(this) ?? 0; },
      set(this: Element, v: number) { scrolled.set(this, v); },
    });
  });
  afterEach(() => { delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollTop; });

  it('goes back to the top for a product outside the family (an upsell), so its title is in view', async () => {
    serve([...FAMILY, OTHER]);
    mountSheet();
    await screen.findByRole('heading', { level: 2, name: 'Trail Oats S Single' });
    const scroller = bodyScroller();
    expect(scroller.contains(screen.getByRole('heading', { level: 2 }))).toBe(true);
    scroller.scrollTop = 700;
    fireEvent.click(screen.getByTestId('go-2'));
    await screen.findByRole('heading', { level: 2, name: 'Trail Tin' });
    expect(scroller.scrollTop).toBe(0);
  });

  it('goes back to the top between two products that have no family', async () => {
    serve([OTHER]);
    mountSheet(2);
    await screen.findByRole('heading', { level: 2, name: 'Trail Tin' });
    const scroller = bodyScroller();
    scroller.scrollTop = 700;
    fireEvent.click(screen.getByTestId('go-3'));
    await screen.findByRole('heading', { level: 2, name: 'Oat Bar' });
    expect(scroller.scrollTop).toBe(0);
  });

  it('keeps where the shopper is for a choice inside the family', async () => {
    serve(FAMILY);
    mountSheet();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    const scroller = bodyScroller();
    scroller.scrollTop = 700;
    fireEvent.change(select, { target: { value: 'm' } });
    await screen.findByRole('heading', { level: 2, name: 'Trail Oats M Single' });
    expect(scroller.scrollTop).toBe(700);
  });

  it('does not touch the scroll with the flag off', async () => {
    state.settings = settings(false);
    serve([...FAMILY, OTHER]);
    mountSheet();
    await screen.findByRole('heading', { level: 2, name: 'Trail Oats S Single' });
    const scroller = bodyScroller();
    scroller.scrollTop = 700;
    fireEvent.click(screen.getByTestId('go-2'));
    await screen.findByRole('heading', { level: 2, name: 'Trail Tin' });
    expect(scroller.scrollTop).toBe(700);
  });
});

describe('a choice in the sheet', () => {
  it('shows the chosen variation at once while its request is still out: no skeleton, buyable', async () => {
    serve(FAMILY, { 12: never });
    mountSheet();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    fireEvent.change(select, { target: { value: 'm' } });
    await screen.findByRole('heading', { level: 2, name: 'Trail Oats M Single' });
    expect(document.querySelector('[data-sf-part="price"]')).toHaveTextContent('£15.00');
    expect(screen.queryByRole('status', { name: /loading/i })).toBeNull();
    expect(screen.getByRole('button', { name: /^Add/ })).toBeEnabled();
  });

  it('keeps the same select, and the focus on it, when the answer arrives', async () => {
    const answer = deferred<Product>();
    serve(FAMILY, { 12: () => answer.promise });
    mountSheet();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    select.focus();
    fireEvent.change(select, { target: { value: 'm' } });
    await screen.findByRole('heading', { level: 2, name: 'Trail Oats M Single' });
    await act(async () => { answer.resolve({ ...M1, description: 'Fresh answer text.' }); });
    expect(await screen.findByText('Fresh answer text.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Size' })).toBe(select);
    expect(document.activeElement).toBe(select);
  });

  it('starts the Add to cart button afresh for the new product', async () => {
    serve(FAMILY);
    mountSheet();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    const add = screen.getByRole('button', { name: /^Add/ });
    fireEvent.change(select, { target: { value: 'm' } });
    await screen.findByRole('heading', { level: 2, name: 'Trail Oats M Single' });
    expect(screen.getByRole('button', { name: /^Add/ })).not.toBe(add);
  });

  it('closes the lab report history of the previous variation', async () => {
    serve(FAMILY.map(withReports));
    mountSheet();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    const history = await waitFor(() => { const d = document.querySelector('details'); expect(d).not.toBeNull(); return d!; });
    history.open = true;
    fireEvent.change(select, { target: { value: 'm' } });
    await screen.findByRole('heading', { level: 2, name: 'Trail Oats M Single' });
    expect(document.querySelector('details')!.open).toBe(false);
  });
});

describe('a choice on the page', () => {
  it('starts the Add to cart button afresh for the new product', async () => {
    serve(FAMILY);
    page();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    const add = screen.getByRole('button', { name: /^Add/ });
    fireEvent.change(select, { target: { value: 'm' } });
    await screen.findByRole('heading', { level: 1, name: 'Trail Oats M Single' });
    expect(screen.getByRole('button', { name: /^Add/ })).not.toBe(add);
  });

  it('closes the lab report history of the previous variation', async () => {
    serve(FAMILY.map(withReports));
    page();
    const select = await screen.findByRole('combobox', { name: 'Size' });
    const history = await waitFor(() => { const d = document.querySelector('details'); expect(d).not.toBeNull(); return d!; });
    history.open = true;
    fireEvent.change(select, { target: { value: 'm' } });
    await screen.findByRole('heading', { level: 1, name: 'Trail Oats M Single' });
    expect(document.querySelector('details')!.open).toBe(false);
  });

  it('keeps the detail column mounted when the catalogue answers after the product (a shared link)', async () => {
    const list = deferred<ReturnType<typeof catalogOf>>();
    api.fetchCatalog.mockReturnValue(list.promise);
    api.fetchProduct.mockResolvedValue(S1);
    page();
    const add = await screen.findByRole('button', { name: /^Add/ });
    expect(screen.queryByRole('combobox')).toBeNull();
    await act(async () => { list.resolve(catalogOf(...FAMILY, MATE)); });
    await screen.findByRole('combobox', { name: 'Size' });
    expect(screen.getByRole('button', { name: /^Add/ })).toBe(add);
  });
});

describe('the sheet in the menu list', () => {
  function Shell() { return <Outlet context={{ search: '', setSearch: () => {} }} />; }

  it('replaces ?p= on a choice, so Back does not walk through every choice', async () => {
    state.settings = settings(true, { layout: 'menu' });
    serve(FAMILY);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}><MantineProvider env="test"><MemoryRouter initialEntries={['/?p=10']}>
        <Routes><Route element={<Shell />}><Route path="/" element={<><ProductList /><Where /></>} /></Route></Routes>
      </MemoryRouter></MantineProvider></QueryClientProvider>,
    );
    const select = await screen.findByRole('combobox', { name: 'Size' });
    fireEvent.change(select, { target: { value: 'm' } });
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/?p=12'));
    expect(screen.getByTestId('where')).toHaveAttribute('data-type', 'REPLACE');
  });
});
