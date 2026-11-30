import { putCartStage, putGuestCartStage, type CheckoutStage } from '@/api/cart.ts';
import { isBuilderMode } from '@/app/builder-gate.ts';
import { useCartStore } from '@/stores/cart.ts';
import type { StepKind } from '@/builder/family-checkout.ts';

/** The stage the admin's Live Carts page shows for a checkout step. */
export function stageForStep(kind: StepKind): 'address' | 'shipping' | 'payment' {
  if (kind === 'shipping') return 'shipping';
  if (kind === 'payment' || kind === 'review') return 'payment';
  return 'address';
}

let lastSent: CheckoutStage | null = null;

/** Fire-and-forget; skips a repeat of the last stage sent and never runs in the builder. */
export function reportCheckoutStage(stage: CheckoutStage): void {
  if (isBuilderMode() || stage === lastSent) return;
  lastSent = stage;
  const send = useCartStore.getState().mode === 'server' ? putCartStage : putGuestCartStage;
  void send(stage).catch(() => {});
}

/** Test seam: forget the last stage sent. */
export function resetReportedStage(): void {
  lastSent = null;
}
