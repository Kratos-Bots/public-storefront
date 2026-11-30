import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/api/cart.ts', () => ({ putCartStage: vi.fn(async () => {}), putGuestCartStage: vi.fn(async () => {}) }));
vi.mock('@/app/builder-gate.ts', () => ({ isBuilderMode: () => false }));

import { putCartStage, putGuestCartStage } from '@/api/cart.ts';
import { useCartStore } from '@/stores/cart.ts';
import { reportCheckoutStage, resetReportedStage, stageForStep } from '@/features/checkout/report-stage.ts';

beforeEach(() => {
  vi.clearAllMocks();
  resetReportedStage();
  useCartStore.setState({ mode: 'local' } as never);
});

describe('stageForStep', () => {
  it('maps every step kind', () => {
    expect(stageForStep('contact')).toBe('address');
    expect(stageForStep('address')).toBe('address');
    expect(stageForStep('shipping')).toBe('shipping');
    expect(stageForStep('payment')).toBe('payment');
    expect(stageForStep('review')).toBe('payment');
  });
});

describe('reportCheckoutStage', () => {
  it('uses the session call when signed in', () => {
    useCartStore.setState({ mode: 'server' } as never);
    reportCheckoutStage('address');
    expect(putCartStage).toHaveBeenCalledWith('address');
    expect(putGuestCartStage).not.toHaveBeenCalled();
  });
  it('uses the guest call otherwise', () => {
    reportCheckoutStage('shipping');
    expect(putGuestCartStage).toHaveBeenCalledWith('shipping');
    expect(putCartStage).not.toHaveBeenCalled();
  });
  it('sends the same stage once', () => {
    reportCheckoutStage('payment');
    reportCheckoutStage('payment');
    expect(putGuestCartStage).toHaveBeenCalledTimes(1);
    reportCheckoutStage('browsing');
    expect(putGuestCartStage).toHaveBeenCalledTimes(2);
  });
  it('does not throw when the call rejects', async () => {
    vi.mocked(putGuestCartStage).mockRejectedValueOnce(new Error('404'));
    expect(() => reportCheckoutStage('address')).not.toThrow();
    await Promise.resolve();
  });
});
