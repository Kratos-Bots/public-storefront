import { putCartStage, putGuestCartStage, type CheckoutStage } from '@/api/cart.ts';
import { isBuilderMode } from '@/app/builder-gate.ts';
import { useSessionStore } from '@/stores/session.ts';
import type { StepKind } from '@/builder/family-checkout.ts';

/** The stage the admin's Live Carts page shows for a checkout step. */
export function stageForStep(kind: StepKind): 'address' | 'shipping' | 'payment' {
  if (kind === 'shipping') return 'shipping';
  if (kind === 'payment' || kind === 'review') return 'payment';
  return 'address';
}

// Keyed on identity as well as stage: the same step reported under the other identity is a different
// cart on the server, so it must be sent again.
let lastSent: string | null = null;

/** Fire-and-forget; skips a repeat of the last stage sent and never runs in the builder. The endpoint follows
 *  the sign-in (a token means the account cart, as in guest-cart-sync.ts), not the cart's sync mode. */
export function reportCheckoutStage(stage: CheckoutStage): void {
  if (isBuilderMode()) return;
  const signedIn = useSessionStore.getState().token !== null;
  const key = `${signedIn ? 'sf' : 'g'}:${stage}`;
  if (key === lastSent) return;
  lastSent = key;
  const send = signedIn ? putCartStage : putGuestCartStage;
  void send(stage).catch(() => {});
}

/** Test seam: forget the last stage sent. */
export function resetReportedStage(): void {
  lastSent = null;
}
