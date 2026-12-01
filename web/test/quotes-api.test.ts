import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchQuote, fetchQuotes, QuoteGoneError } from '@/api/quotes.ts';
import { useSessionStore } from '@/stores/session.ts';

function mockFetch(status: number, body: unknown) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
}

const quote = {
  reference: 'QT-0001', validUntil: '2030-01-31', customerMessage: null, currency: 'GBP',
  createdAt: '2030-01-01T10:00:00.000Z', updatedAt: '2030-01-01T10:00:00.000Z',
  items: [{ productName: 'Sample widget', sku: 'WID-1', quantity: 2, unitPrice: 5, lineTotal: 10 }],
  subtotal: 10, discount: 0, shipping: 3, total: 13,
};

describe('quotes api', () => {
  beforeEach(() => useSessionStore.getState().clear());
  afterEach(() => vi.restoreAllMocks());

  it('fetchQuotes returns the list from the storefront route', async () => {
    const spy = mockFetch(200, { success: true, data: [quote], error: null });
    expect(await fetchQuotes()).toEqual([quote]);
    expect((spy.mock.calls[0]![0] as Request).url).toContain('storefront/quotes');
  });

  it('fetchQuotes returns [] on 404 (an older backend hides the feature)', async () => {
    mockFetch(404, { success: false, data: null, error: { message: 'Not Found' } });
    expect(await fetchQuotes()).toEqual([]);
  });

  it('fetchQuotes still throws on a server error', async () => {
    mockFetch(500, { success: false, data: null, error: { message: 'boom' } });
    await expect(fetchQuotes()).rejects.toThrow();
  });

  it('fetchQuote maps 404 to QuoteGoneError', async () => {
    mockFetch(404, { success: false, data: null, error: { message: 'Quote not found' } });
    await expect(fetchQuote('QT-9')).rejects.toBeInstanceOf(QuoteGoneError);
  });

  it('fetchQuote encodes the reference and returns the quote', async () => {
    const spy = mockFetch(200, { success: true, data: quote, error: null });
    expect(await fetchQuote('QT 0001')).toEqual(quote);
    expect((spy.mock.calls[0]![0] as Request).url).toContain('storefront/quotes/QT%200001');
  });
});
