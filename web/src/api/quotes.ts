import { api, unwrap } from '@/api/client.ts';
import { ApiError } from '@/lib/errors.ts';
import type { PublicQuote, PublicQuoteSummary } from '@/types/quotes.ts';

/** The quote is not this customer's, is no longer open, or never existed (the backend answers all three the same). */
export class QuoteGoneError extends Error {
  constructor() {
    super('Quote not found');
    this.name = 'QuoteGoneError';
  }
}

/**
 * The customer's open quotes, newest first. A 404 means a backend older than quotes has no such route: that reads
 * as "no quotes", so the feature stays hidden instead of showing an error.
 */
export async function fetchQuotes(): Promise<PublicQuoteSummary[]> {
  try {
    return await unwrap<PublicQuoteSummary[]>(api.get('storefront/quotes', { retry: 0 }));
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return [];
    throw err;
  }
}

export async function fetchQuote(reference: string): Promise<PublicQuote> {
  try {
    return await unwrap<PublicQuote>(api.get(`storefront/quotes/${encodeURIComponent(reference)}`, { retry: 0 }));
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) throw new QuoteGoneError();
    throw err;
  }
}
