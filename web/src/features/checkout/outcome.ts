import type { CheckoutResult } from '@/types/checkout.ts';

/**
 * Router `state` the order-placed screen reads: the hosted checkout's address, for the "Open checkout" button.
 * It travels in navigation state, never the query string, so it does not end up in a shareable URL.
 */
export interface OrderPlacedState { checkoutUrl?: string; transfer?: PlacedTransfer; crypto?: PlacedCrypto }

/**
 * A static-crypto payment, carried to the order-placed screen so a guest sees the amount and address without signing in.
 * `accessKey` is the order link's credential (from `publicUrl`), kept only to submit the transaction ID; it rides router
 * state like the rest and is null when the shop has no public order link.
 */
export interface PlacedCrypto {
  paymentId: number;
  coin: string;
  network: string;
  coinLabel: string;
  acceptedCoins?: string[] | null;
  coinUnit?: string;
  networkLabel: string;
  address: string;
  coinAmount: string;
  fiatAmount: number;
  walletLinks: Array<{ label: string; url: string }>;
  accessKey: string | null;
  currency: string | null;
}

/** The access key in an order link (`<base>/order/:reference/:accessKey`), or null when it is absent or is for another order. */
export function accessKeyFromPublicUrl(publicUrl: string | null | undefined, reference: string): string | null {
  if (!publicUrl) return null;
  try {
    const parts = new URL(publicUrl).pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const n = parts.length;
    return n >= 2 && parts[n - 2] === reference && parts[n - 1] ? parts[n - 1]! : null;
  } catch {
    return null;
  }
}

/** A bank transfer's details, carried to the order-placed screen so a guest sees them without signing in. */
export interface PlacedTransfer {
  displayName: string;
  amount: number;
  instructions: Record<string, string>;
  settlementAmount?: number | null;
  settlementCurrency?: string | null;
  referenceMessage?: string | null;
  /** The currency `amount` is in (the shop's, or the warehouse's), so the screen can quote what to send. */
  currency?: string | null;
}

/** Where to navigate once an order is placed, and any router state to carry along. */
export interface CheckoutOutcome { to: string; state?: OrderPlacedState }

export const accountOrderPath = (reference: string) => `/account/orders/${encodeURIComponent(reference)}`;

/**
 * Where to send the shopper once an order has been placed. Nobody is ever sent off to a payment processor: a hosted
 * checkout only opens when the shopper taps "Open checkout" on the page this returns. A signed-in customer who still
 * has to act (pay online, send crypto, make a transfer) goes to their order page, where the button and the details are;
 * that includes a guest whose checkout just created their account. A guest with no session has no order page, so they
 * get the order-placed screen, which carries the hosted checkout's address (or a bank transfer's details) in router state.
 */
export function resolveCheckoutOutcome(r: CheckoutResult, loggedIn: boolean, currency?: string): CheckoutOutcome {
  if (loggedIn && r.payment.type !== 'none') return { to: accountOrderPath(r.reference) };
  const q = new URLSearchParams({ order: r.reference });
  if (r.warning) q.set('warning', '1');
  const to = `/order-placed?${q}`;
  if (r.payment.type === 'checkout_url') return { to, state: { checkoutUrl: r.payment.url } };
  if (r.payment.type === 'manual' && Object.keys(r.payment.instructions ?? {}).length > 0) {
    const { displayName, amount, instructions, settlementAmount, settlementCurrency, referenceMessage } = r.payment;
    return { to, state: { transfer: { displayName, amount, instructions, settlementAmount, settlementCurrency, referenceMessage, currency: currency ?? null } } };
  }
  if (r.payment.type === 'crypto') {
    const { paymentId, coin, network, coinLabel, networkLabel, address, coinAmount, fiatAmount, walletLinks, acceptedCoins, coinUnit } = r.payment;
    const crypto: PlacedCrypto = {
      paymentId, coin, network, coinLabel, networkLabel, address, coinAmount, fiatAmount, walletLinks: walletLinks ?? [],
      accessKey: accessKeyFromPublicUrl(r.publicUrl, r.reference), currency: currency ?? null,
      ...mergedFields(acceptedCoins, coinUnit),
    };
    return { to, state: { crypto } };
  }
  return { to };
}

/** The hosted checkout address in an order-placed navigation state, or null when absent or not a web address. */
export function checkoutUrlFromState(state: unknown): string | null {
  const url = (state as Partial<OrderPlacedState> | null | undefined)?.checkoutUrl;
  return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null;
}

/** The bank transfer details in an order-placed navigation state, or null when absent or malformed in any way. */
export function transferFromState(state: unknown): PlacedTransfer | null {
  const raw = (state as Partial<OrderPlacedState> | null | undefined)?.transfer as Record<string, unknown> | null | undefined;
  if (!raw || typeof raw !== 'object') return null;
  const { displayName, amount, instructions, settlementAmount, settlementCurrency, referenceMessage } = raw;
  if (typeof displayName !== 'string' || typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  if (!instructions || typeof instructions !== 'object' || Array.isArray(instructions)) return null;
  const entries = Object.entries(instructions as Record<string, unknown>);
  if (entries.length === 0 || !entries.every(([, v]) => typeof v === 'string')) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    displayName, amount, instructions: Object.fromEntries(entries) as Record<string, string>,
    settlementAmount: num(settlementAmount), settlementCurrency: str(settlementCurrency), referenceMessage: str(referenceMessage), currency: str(raw.currency),
  };
}

/** A merged option's two extra fields, each left out unless well formed: the screen then shows the plain label. */
function mergedFields(acceptedCoins: unknown, coinUnit: unknown): Pick<PlacedCrypto, 'acceptedCoins' | 'coinUnit'> {
  const coins = Array.isArray(acceptedCoins) && acceptedCoins.every((c) => typeof c === 'string' && c) ? (acceptedCoins as string[]) : null;
  return {
    ...(coins ? { acceptedCoins: coins } : {}),
    ...(typeof coinUnit === 'string' && coinUnit ? { coinUnit } : {}),
  };
}

/** The crypto payment in an order-placed navigation state, or null when absent or malformed in any way. Wallet links must be web addresses. */
export function cryptoFromState(state: unknown): PlacedCrypto | null {
  const raw = (state as Partial<OrderPlacedState> | null | undefined)?.crypto as Record<string, unknown> | null | undefined;
  if (!raw || typeof raw !== 'object') return null;
  const { paymentId, coin, network, coinLabel, networkLabel, address, coinAmount, fiatAmount, walletLinks, accessKey, currency } = raw;
  const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
  if (typeof paymentId !== 'number' || !Number.isInteger(paymentId) || paymentId <= 0) return null;
  if (!text(coin) || !text(network) || !text(coinLabel) || !text(networkLabel) || !text(address) || !text(coinAmount)) return null;
  if (typeof fiatAmount !== 'number' || !Number.isFinite(fiatAmount)) return null;
  const links = Array.isArray(walletLinks)
    ? walletLinks.flatMap((l: unknown) => {
        const { label, url } = (l ?? {}) as { label?: unknown; url?: unknown };
        return typeof label === 'string' && typeof url === 'string' && /^https:[/][/]/i.test(url) ? [{ label, url }] : [];
      })
    : [];
  return {
    paymentId, coin, network, coinLabel, networkLabel, address, coinAmount, fiatAmount, walletLinks: links,
    accessKey: text(accessKey) ? accessKey : null, currency: typeof currency === 'string' && currency ? currency : null,
    ...mergedFields(raw.acceptedCoins, raw.coinUnit),
  };
}
