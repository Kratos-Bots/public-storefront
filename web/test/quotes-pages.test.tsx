import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/app/settings.ts', () => ({ useSettings: () => ({ currency: 'GBP', brand: { name: 'Example Shop', links: {} } }) }));
vi.mock('@/features/account/queries.ts', () => ({
  useProfile: () => ({ data: undefined, isPending: true, isError: false }),
}));
vi.mock('@/api/quotes.ts', async (orig) => ({
  ...(await orig<typeof import('@/api/quotes.ts')>()),
  fetchQuotes: vi.fn(),
  fetchQuote: vi.fn(),
}));

import { fetchQuote, fetchQuotes, QuoteGoneError } from '@/api/quotes.ts';
import { AccountLayout } from '@/features/account/AccountLayout.tsx';
import { QuotesPage } from '@/features/account/QuotesPage.tsx';
import { QuoteDetailPage } from '@/features/account/QuoteDetailPage.tsx';
import { useSessionStore } from '@/stores/session.ts';
import type { PublicQuote } from '@/types/quotes.ts';

const quotesMock = vi.mocked(fetchQuotes);
const quoteMock = vi.mocked(fetchQuote);

const quote: PublicQuote = {
  reference: 'QT-0001', validUntil: '2099-01-31', customerMessage: 'Thanks for asking. Stock is held until the date below.', currency: 'EUR',
  createdAt: '2030-01-01T10:00:00.000Z', updatedAt: '2030-01-01T10:00:00.000Z',
  items: [
    { productName: 'Sample widget', sku: 'WID-1', quantity: 2, unitPrice: 5, lineTotal: 10 },
    { productName: 'Example gadget', sku: 'GAD-9', quantity: 1, unitPrice: 20, lineTotal: 20 },
  ],
  subtotal: 30, discount: 5, shipping: 3, total: 28,
};

let client: QueryClient;
const at = (path: string) =>
  render(
    <QueryClientProvider client={client}>
      <MantineProvider env="test">
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/account" element={<AccountLayout />}>
              <Route path="quotes" element={<QuotesPage />} />
              <Route path="quotes/:ref" element={<QuoteDetailPage />} />
            </Route>
            <Route path="/account/orders" element={<p>orders page</p>} />
          </Routes>
        </MemoryRouter>
      </MantineProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  useSessionStore.getState().setSession('test-token', { id: 1, nickname: 'Sam' });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  quotesMock.mockReset();
  quoteMock.mockReset();
});
afterEach(() => {
  cleanup();
  useSessionStore.getState().clear();
});

describe('account nav', () => {
  it('hides Quotes with no quotes', async () => {
    quotesMock.mockResolvedValue([]);
    at('/account/quotes');
    await screen.findByRole('navigation', { name: 'Account sections' });
    await vi.waitFor(() => expect(quotesMock).toHaveBeenCalled());
    expect(screen.queryByRole('link', { name: 'Quotes' })).toBeNull();
  });

  it('shows Quotes with one', async () => {
    quotesMock.mockResolvedValue([quote]);
    at('/account/quotes');
    expect(await screen.findByRole('link', { name: 'Quotes' })).toBeTruthy();
  });
});

describe('quotes list', () => {
  it('lists reference, valid-until, total, item count and a link', async () => {
    quotesMock.mockResolvedValue([quote]);
    at('/account/quotes');
    const link = await screen.findByRole('link', { name: /QT-0001/ });
    expect(link.getAttribute('href')).toBe('/account/quotes/QT-0001');
    expect(link.textContent).toContain('€28.00');
    expect(link.textContent).toContain('3 items');
    expect(link.textContent).toContain('31 January 2099');
  });
});

describe('quote detail', () => {
  it('renders lines and totals, no cost text', async () => {
    quoteMock.mockResolvedValue(quote);
    at('/account/quotes/QT-0001');
    expect(await screen.findByRole('heading', { level: 1, name: 'QT-0001' })).toBeTruthy();
    expect(screen.getByText('Sample widget')).toBeTruthy();
    expect(screen.getByText('WID-1')).toBeTruthy();
    expect(screen.getByText('€10.00')).toBeTruthy();
    expect(screen.getByText('€28.00')).toBeTruthy();
    expect(screen.getByText('Thanks for asking. Stock is held until the date below.')).toBeTruthy();
    expect(screen.getByText('Contact us to place this order')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'All quotes' }).getAttribute('href')).toBe('/account/quotes');
    expect(document.body.textContent!.toLowerCase()).not.toMatch(/cost|profit|margin/);
  });

  it('says so when the quote has expired', async () => {
    quoteMock.mockResolvedValue({ ...quote, validUntil: '2020-01-31' });
    at('/account/quotes/QT-0001');
    expect(await screen.findByText(/expired on 31 January 2020/i)).toBeTruthy();
  });

  it('shows the unavailable state for a gone quote, linking to orders', async () => {
    quoteMock.mockRejectedValue(new QuoteGoneError());
    at('/account/quotes/QT-0001');
    expect(await screen.findByText('This quote is no longer available')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to your orders' }).getAttribute('href')).toBe('/account/orders');
  });
});
