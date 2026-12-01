/** One line of a quote as the signed-in shopper sees it: names and prices only. */
export interface PublicQuoteItem {
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

/** A quote the shop has sent this customer (`GET /public/storefront/quotes[/:reference]`). Dates: `validUntil` is a calendar day (YYYY-MM-DD). */
export interface PublicQuote {
  reference: string;
  validUntil: string | null;
  customerMessage: string | null;
  currency: string;
  createdAt: string;
  updatedAt: string;
  items: PublicQuoteItem[];
  subtotal: number;
  discount: number;
  shipping: number;
  total: number;
}

export type PublicQuoteSummary = PublicQuote;
