import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PublicOrder } from '@/types/public-order.ts';

vi.mock('@/api/orders.ts', async (orig) => ({
  ...(await orig<typeof import('@/api/orders.ts')>()),
  fetchOrderPaymentOptions: vi.fn().mockResolvedValue([]),
  selectOrderPaymentMethod: vi.fn(),
}));
vi.mock('@/app/settings.ts', () => ({
  useSettings: () => ({ brand: { links: { whatsapp: null, telegram: null } } }),
}));

import { PaymentSection } from '@/features/order-status/PaymentSection.tsx';

function order(patch: Record<string, unknown>): PublicOrder {
  return {
    reference: 'AB12CD', status: 'pending', createdAt: '2026-09-01T12:00:00.000Z', deliveredAt: null, isPreorder: false, currency: 'USD',
    items: [], totals: { subtotal: 78, shippingAmount: 5, discountAmount: 0, taxAmount: 0, totalAmount: 83 }, shippingAddress: null, shipments: [],
    payment: {
      canPay: true, payBy: null,
      activePayment: {
        paymentId: 7, method: 'uk_bank_transfer', kind: 'other', status: 'pending', checkoutUrl: null, canChange: false,
        instructions: { 'Sort code': '12-34-56' }, referenceMessage: null, settlementAmount: 65.65, settlementCurrency: 'GBP', ...patch,
      },
    },
  };
}

function show(o: PublicOrder) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PaymentSection order={o} reference="AB12CD" />
    </QueryClientProvider>,
  );
}

describe('an attached bank transfer on reload', () => {
  afterEach(cleanup);

  it('shows the bank details, the amount to send and the order reference', () => {
    show(order({}));
    expect(screen.getByText('12-34-56')).toBeInTheDocument();
    expect(screen.getByText('£65.65')).toBeInTheDocument();
    expect(screen.getByText('AB12CD')).toBeInTheDocument();
  });

  it('shows the reference message instead of the reference', () => {
    show(order({ referenceMessage: 'Quote your surname' }));
    expect(screen.getByTestId('reference-message')).toHaveTextContent('Quote your surname');
    expect(screen.queryByText('Payment reference')).not.toBeInTheDocument();
  });

  it('shows no details for an older backend that sends none', () => {
    show(order({ instructions: undefined }));
    expect(screen.queryByText('12-34-56')).not.toBeInTheDocument();
  });
});
