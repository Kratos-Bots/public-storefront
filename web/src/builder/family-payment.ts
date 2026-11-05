import { createFamily } from '@/builder/parts.ts';
import type { PlacedCrypto, PlacedTransfer } from '@/features/checkout/outcome.ts';

export interface PaymentData {
  kind: 'success' | 'cancel' | 'placed';
  orderRef: string | null;
  /** Where a signed-out customer signs in to reach the order; null when signed in, accounts are off, or there is no reference. */
  signIn: string | null;
  /** `?warning=1`: the hosted checkout failed to start (placed). */
  warning: boolean;
  /** Chat links with the reference pre-typed (placed); null when the shop has none. */
  whatsapp: string | null;
  telegram: string | null;
  /** The hosted checkout to open from a pay button (placed); absent or null unless this order came back with one. Never in the URL: it rides router state. */
  checkoutUrl?: string | null;
  /** A bank transfer's details (placed), for a guest who has no order page to read them on; absent unless this order came back with them. Rides router state too. */
  transfer?: PlacedTransfer | null;
  /** A static-crypto payment (placed), for the same guest; its access key rides along only to submit the transaction ID. */
  crypto?: PlacedCrypto | null;
}
export const PaymentFamily = createFamily<PaymentData>('payment');

/** What the editor's Preview state supplies for a payment container (stage 4 §6). */
export interface PaymentPreview {
  orderRef: string | null; signIn: string | null; warning: boolean; whatsapp: string | null; telegram: string | null; checkoutUrl?: string | null; transfer?: PlacedTransfer | null; crypto?: PlacedCrypto | null;
}
