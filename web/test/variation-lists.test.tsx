import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router';
import type { StorefrontSettings } from '@/types/settings.ts';
import type { Catalog } from '@/types/catalog.ts';

const state = vi.hoisted(() => ({
  settings: {} as StorefrontSettings, catalog: undefined as Catalog | undefined, search: '', setSearch: (_: string) => {},
}));
vi.mock('@/app/settings.ts', () => ({ useSettings: () => state.settings }));
vi.mock('@/features/catalog/use-catalog.ts', () => ({
  CATALOG_KEY: ['catalog'],
  useCatalog: () => ({ data: state.catalog, isPending: false, isError: false, refetch: () => {} }),
  useProduct: () => ({ data: undefined, isPending: false, isError: false, refetch: () => {} }),
  useProductView: () => ({ data: undefined, isPending: false, isError: false, refetch: () => {} }),
}));

import { ProductGrid } from '@/features/catalog/ProductGrid.tsx';
import { ProductList } from '@/features/catalog/ProductList.tsx';
import { ProductRow } from '@/features/catalog/ProductRow.tsx';
import { ProductCard } from '@/features/catalog/ProductCard.tsx';
import { groupVariations } from '@/features/catalog/variations.ts';
import { resetWarehouseStore, useWarehouseStore } from '@/features/warehouses/store.ts';
import { CardDesignProvider } from '@/builder/card-design.tsx';
import type { ComponentData, PuckDoc } from '@/builder/types.ts';
import { baseProduct, catalogOf, MATE, variation } from './helpers/product-fixtures.ts';

const pause = () => useWarehouseStore.setState({ warehouseId: 2, ctx: { enabled: true, failed: false, groups: null, carried: null, list: [{ id: 1, name: 'Main', country: 'GB', isDefault: true }, { id: 2, name: 'UK', country: 'GB', isDefault: false, orderingEnabled: false, orderingMessage: 'Back Monday' }] } });
const IMG = { imageProductId: 1 };
const family = (o: Record<string, unknown> = {}) => [variation(10, { size: 'S', price: 12, ...IMG, ...o }), variation(11, { size: 'M', price: 15, ...IMG, ...o })];
const MATE_IMG = { ...MATE, ...IMG };

function settings(flag: boolean, features: Record<string, unknown> = {}) {
  state.settings = {
    currency: 'GBP', welcomeMessage: null,
    brand: { name: 'Northbound Supply', title: 'Northbound Supply', tagline: '', links: { whatsapp: null, telegram: null } },
    features: { layout: 'storefront', ordering: true, guestCheckout: false, accounts: true, verify: false, tracking: false, wholesale: false, upsell: true, variationPicker: flag, ...features },
  } as unknown as StorefrontSettings;
}

function Shell() { return <Outlet context={{ search: state.search, setSearch: state.setSearch }} />; }
function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname}{l.search}</p>; }

const gridTree = () => (
  <MantineProvider env="test"><MemoryRouter initialEntries={['/']}>
    <Routes><Route element={<Shell />}><Route path="/" element={<ProductGrid />} /><Route path="/p/:id" element={<p>product page</p>} /></Route></Routes>
  </MemoryRouter></MantineProvider>
);
const listTree = () => (
  <MantineProvider env="test"><MemoryRouter initialEntries={['/']}>
    <Routes><Route element={<Shell />}><Route path="/" element={<><ProductList /><Where /></>} /></Route></Routes>
  </MemoryRouter></MantineProvider>
);
function mountGrid(catalog: Catalog, flag = true, features: Record<string, unknown> = {}) {
  state.catalog = catalog; settings(flag, features);
  return render(gridTree());
}
function mountList(catalog: Catalog, flag = true) {
  state.catalog = catalog; settings(flag, { layout: 'menu' });
  return render(listTree());
}

beforeEach(() => { state.search = ''; state.setSearch = () => {}; resetWarehouseStore(); });
afterEach(() => cleanup());

describe('grid, flag on', () => {
  it('draws one card for a family: family name, From price, a link to the opening variation, no quick add', () => {
    const { container } = mountGrid(catalogOf(...family(), MATE_IMG));
    expect(container.querySelectorAll('article')).toHaveLength(2);
    const card = screen.getByRole('heading', { name: 'Trail Oats' }).closest('article')!;
    expect(within(card).getByText('From £12.00')).toBeInTheDocument();
    expect(within(card).queryByRole('button')).toBeNull();
    const choose = within(card).getByRole('link', { name: /^Choose options/ });
    expect(choose).toHaveAttribute('href', '/p/10');
    expect(choose).toHaveAccessibleName('Choose options — Trail Oats');
    expect(within(card).getByText('Choose options')).toBeInTheDocument();
    expect(screen.getByText('2 products')).toBeInTheDocument();
  });

  it('shows the plain price when every member costs the same', () => {
    mountGrid(catalogOf(...family({ price: 12 }), MATE_IMG));
    const card = screen.getByRole('heading', { name: 'Trail Oats' }).closest('article')!;
    expect(within(card).getByText('£12.00')).toBeInTheDocument();
    expect(within(card).queryByText(/From/)).toBeNull();
  });

  it('reads out of stock for an all-out family and still opens', () => {
    mountGrid(catalogOf(...family({ inStock: false }), MATE_IMG));
    const card = screen.getByRole('heading', { name: 'Trail Oats' }).closest('article')!;
    expect(within(card).getByText('Out of Stock')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /^Out of stock/ })).toHaveAttribute('href', '/p/10');
    expect(within(card).queryByRole('button')).toBeNull();
  });

  it('draws neither action with ordering off, and keeps the From price', () => {
    mountGrid(catalogOf(...family(), MATE_IMG), true, { ordering: false });
    const card = screen.getByRole('heading', { name: 'Trail Oats' }).closest('article')!;
    expect(within(card).queryByRole('button')).toBeNull();
    expect(within(card).queryByText('Choose options')).toBeNull();
    expect(within(card).getByText('From £12.00')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Trail Oats' })).toHaveAttribute('href', '/p/10');
  });

  it('shows one member with its own quick add when a search finds only it, and the family again when cleared', () => {
    state.search = 'NB-OAT-11';
    const first = mountGrid(catalogOf(...family(), MATE_IMG));
    const card = screen.getByRole('heading', { name: 'Trail Oats M' }).closest('article')!;
    expect(within(card).getByRole('button', { name: /Add/ })).toBeInTheDocument();
    expect(within(card).queryByText(/Choose options/)).toBeNull();
    expect(within(card).getByText('£15.00')).toBeInTheDocument();
    expect(screen.getByText('1 matching')).toBeInTheDocument();
    first.unmount();
    state.search = '';
    mountGrid(catalogOf(...family(), MATE_IMG));
    expect(screen.getByRole('heading', { name: 'Trail Oats' })).toBeInTheDocument();
  });

  it('counts a family once in the category rail', () => {
    mountGrid(catalogOf(...family(), MATE_IMG));
    // Pantry > Oats holds the two variations and the tin: two cards.
    const rail = screen.getAllByRole('link', { name: /Oats/ }).find((a) => a.getAttribute('href') !== '/p/10');
    expect(rail?.textContent).toMatch(/2/);
  });
});

describe('grid, flag off', () => {
  it('keeps one card per variation and today\'s counts', () => {
    const { container } = mountGrid(catalogOf(...family(), MATE_IMG), false);
    expect(container.querySelectorAll('article')).toHaveLength(3);
    expect(screen.getByText('3 products')).toBeInTheDocument();
    expect(screen.queryByText(/Choose options/)).toBeNull();
    expect(screen.queryByText(/From/)).toBeNull();
    expect(screen.getAllByRole('button', { name: /Add/ })).toHaveLength(3);
  });
});

describe('list, flag on', () => {
  it('draws one row per family with a chevron action, and counts families in the tally and the group head', () => {
    mountList(catalogOf(...family(), baseProduct({ id: 20, sku: 'NB-X', name: 'Trail Tin', displayName: 'Trail Tin' })));
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    const row = screen.getByText('Trail Oats').closest('li')!;
    expect(within(row).getByText('From £12.00')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: /^Add/ })).toBeNull();
    expect(row.textContent).not.toContain('NB-OAT');
    const group = screen.getByRole('group');
    expect(within(group).getByRole('heading', { level: 2 })).toHaveTextContent('2');
    expect(screen.getByText('products')).toBeInTheDocument();
  });

  it('opens the opening variation from the row action', () => {
    mountList(catalogOf(...family()));
    fireEvent.click(screen.getByRole('button', { name: 'Choose options — Trail Oats' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/?p=10');
  });
});

describe('list, flag off', () => {
  it('keeps every variation as a row', () => {
    mountList(catalogOf(...family()), false);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /^Add/ })).toHaveLength(2);
  });
});

describe('row and tile with a folded product', () => {
  const folded = () => groupVariations([...family()])[0]!;

  it('row: the action calls onSelect with the opening id and keeps the gutter', () => {
    const onSelect = vi.fn();
    state.catalog = undefined; settings(true, { layout: 'menu' });
    const { container } = render(<MantineProvider env="test"><MemoryRouter><ProductRow product={folded()} onSelect={onSelect} /></MemoryRouter></MantineProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Choose options — Trail Oats' }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect.mock.calls[0]![0].id).toBe(10);
    expect(container.querySelector('[class*="gutter"]')).not.toBeNull();
  });

  it('row, ordering paused: no action, the price stands in the gutter', () => {
    pause();
    settings(true, { layout: 'menu' });
    const { container } = render(<MantineProvider env="test"><MemoryRouter><ProductRow product={folded()} onSelect={() => {}} /></MemoryRouter></MantineProvider>);
    expect(screen.queryByRole('button', { name: /Choose options/ })).toBeNull();
    expect(container.querySelectorAll('[data-sf-part="price"]')).toHaveLength(1);
    expect(container.querySelector('[class*="gutterPrice"]')).not.toBeNull();
  });

  it('tile, ordering paused: no link, the price stands in the add slot', () => {
    pause();
    settings(true);
    const { container } = render(<MantineProvider env="test"><MemoryRouter><ProductCard product={folded()} /></MemoryRouter></MantineProvider>);
    expect(screen.queryByText('Choose options')).toBeNull();
    expect(container.querySelectorAll('[data-sf-part="price"]')).toHaveLength(1);
    expect(screen.getByText('From £12.00')).toBeInTheDocument();
  });

  it('a plain product draws exactly what it did', () => {
    settings(true);
    render(<MantineProvider env="test"><MemoryRouter><ProductCard product={baseProduct()} /></MemoryRouter></MantineProvider>);
    expect(screen.getByRole('button', { name: /Add/ })).toBeInTheDocument();
    expect(screen.queryByText('Choose options')).toBeNull();
  });
});

describe('searching while mounted', () => {
  it('grid: the card turns into one member and back without unmounting', () => {
    const { rerender } = mountGrid(catalogOf(...family(), MATE_IMG));
    expect(screen.getByRole('heading', { name: 'Trail Oats' })).toBeInTheDocument();
    state.search = 'NB-OAT-11'; rerender(gridTree());
    const card = screen.getByRole('heading', { name: 'Trail Oats M' }).closest('article')!;
    expect(within(card).getByRole('button', { name: /Add/ })).toBeInTheDocument();
    expect(screen.queryByText(/Choose options/)).toBeNull();
    state.search = ''; rerender(gridTree());
    const back = screen.getByRole('heading', { name: 'Trail Oats' }).closest('article')!;
    expect(within(back).getByText('Choose options')).toBeInTheDocument();
    expect(within(back).queryByRole('button')).toBeNull();
  });

  it('list: the row turns into one member and back, and the tally reads "of" the family-counted total', () => {
    const { rerender } = mountList(catalogOf(...family(), baseProduct({ id: 20, sku: 'NB-X', name: 'Trail Tin', displayName: 'Trail Tin' })));
    expect(screen.getByRole('button', { name: 'Choose options — Trail Oats' })).toBeInTheDocument();
    state.search = 'NB-OAT-11'; rerender(listTree());
    expect(screen.queryByRole('button', { name: /Choose options/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Add/ })).toBeInTheDocument();
    const tally = screen.getByText('of').closest('p')!;
    expect(tally).toHaveTextContent('1of2'); // one match of two cards (the family and the tin), not of three products
    state.search = ''; rerender(listTree());
    expect(screen.getByRole('button', { name: 'Choose options — Trail Oats' })).toBeInTheDocument();
    expect(screen.queryByText('of')).toBeNull();
  });
});

describe('a sold-out family', () => {
  const out = () => groupVariations(family({ inStock: false }))[0]!;

  it('tile: a working link that wears the out-of-stock words, not disabled', () => {
    settings(true);
    render(<MantineProvider env="test"><MemoryRouter><ProductCard product={out()} /></MemoryRouter></MantineProvider>);
    const link = screen.getByRole('link', { name: 'Out of stock — Trail Oats' });
    expect(link).toHaveAttribute('href', '/p/10');
    expect(link).not.toHaveAttribute('disabled');
    expect(link).not.toHaveAttribute('aria-disabled');
    expect(link).toHaveTextContent('Out of stock');
    expect(link).toHaveAttribute('data-disabled');
  });

  it('row: a working button that opens the product, named out of stock, not disabled', () => {
    const onSelect = vi.fn();
    settings(true, { layout: 'menu' });
    render(<MantineProvider env="test"><MemoryRouter><ProductRow product={out()} onSelect={onSelect} /></MemoryRouter></MantineProvider>);
    const button = screen.getByRole('button', { name: 'Out of stock — Trail Oats' });
    expect(button).not.toBeDisabled();
    expect(button).not.toHaveAttribute('aria-disabled');
    fireEvent.click(button);
    expect(onSelect.mock.calls[0]![0].id).toBe(10);
  });

  it('a pre-order only family is not sold out: Choose options, with Pre-order and no Low stock', () => {
    settings(true);
    const pre = groupVariations(family({ inStock: false, isPreorder: true, lowStockAlert: true }))[0]!;
    render(<MantineProvider env="test"><MemoryRouter><ProductCard product={pre} /></MemoryRouter></MantineProvider>);
    const link = screen.getByRole('link', { name: 'Choose options — Trail Oats' });
    expect(link).not.toHaveAttribute('data-disabled');
    expect(screen.getByText('Pre-order')).toBeInTheDocument();
    expect(screen.queryByText(/low stock/i)).toBeNull();
  });

  it('row: a pre-order only family keeps the Choose options name', () => {
    settings(true, { layout: 'menu' });
    const pre = groupVariations(family({ inStock: false, isPreorder: true }))[0]!;
    render(<MantineProvider env="test"><MemoryRouter><ProductRow product={pre} onSelect={vi.fn()} /></MemoryRouter></MantineProvider>);
    expect(screen.getByRole('button', { name: 'Choose options — Trail Oats' })).toBeInTheDocument();
  });

  it('a family with something to buy keeps "Choose options"', () => {
    settings(true);
    render(<MantineProvider env="test"><MemoryRouter><ProductCard product={groupVariations(family())[0]!} /></MemoryRouter></MantineProvider>);
    expect(screen.getByRole('link', { name: 'Choose options — Trail Oats' })).not.toHaveAttribute('data-disabled');
  });
});

describe('owner tile designs', () => {
  const part = (type: string): ComponentData => ({ type, props: { id: `${type}-t` } });
  const design = (parts: string[]): PuckDoc => ({
    root: { props: { title: '', description: '', chrome: 'shell' } },
    content: [{ type: 'CardTile', props: { id: 'tile-t', content: parts.map(part) } }],
  });
  const show = (tile: PuckDoc, product = groupVariations(family())[0]!) => {
    settings(true);
    return render(<MantineProvider env="test"><MemoryRouter><CardDesignProvider cards={{ tile }} layout="storefront"><ProductCard product={product} /></CardDesignProvider></MemoryRouter></MantineProvider>);
  };

  it('name + action: the folded card shows its action and no add', () => {
    show(design(['CardTileName', 'CardTileAdd']));
    expect(screen.getByRole('link', { name: 'Choose options — Trail Oats' })).toHaveAttribute('href', '/p/10');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('name + action, sold out: the action reads out of stock and still opens', () => {
    show(design(['CardTileName', 'CardTileAdd']), groupVariations(family({ inStock: false }))[0]!);
    expect(screen.getByRole('link', { name: 'Out of stock — Trail Oats' })).toHaveAttribute('href', '/p/10');
  });

  it('name + price, no action: the name still opens, the price says From, nothing to add', () => {
    show(design(['CardTileName', 'CardTilePrice']));
    expect(screen.getByRole('link', { name: 'Trail Oats' })).toHaveAttribute('href', '/p/10');
    expect(screen.getByText('From £12.00')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('Choose options')).toBeNull();
  });
});
