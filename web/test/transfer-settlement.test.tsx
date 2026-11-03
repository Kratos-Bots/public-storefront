import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PaymentMethod } from '@/types/checkout.ts';
import type { ActivePayment, PublicOrder } from '@/types/public-order.ts';

vi.mock('@/api/orders.ts', async (orig) => ({
  ...(await orig<typeof import('@/api/orders.ts')>()),
  fetchOrderPaymentOptions: vi.fn(),
  selectOrderPaymentMethod: vi.fn(),
}));
vi.mock('@/app/settings.ts', () => ({
  useSettings: () => ({ brand: { links: { whatsapp: null, telegram: null } } }),
}));

import { fetchOrderPaymentOptions, selectOrderPaymentMethod } from '@/api/orders.ts';
import { formatAmountPlain } from '@/lib/format.ts';
import { settlementQuote } from '@/features/order-status/payment-state.ts';
import { MethodPicker } from '@/features/order-status/MethodPicker.tsx';

const bank: PaymentMethod = {
  slot: 'manual',
  method: 'uk_bank_transfer',
  displayName: 'UK Bank Transfer',
  type: 'offline',
  details: { 'Account name': 'Shop Ltd', 'Sort code': '12-34-56', 'Account number': '12345678' },
  feeType: null,
  feeValue: null,
  feeRateText: '',
  feeLabel: '',
  fee: 0,
  chargeTotal: 83,
};
const card: PaymentMethod = { ...bank, slot: 'card', method: 'stripe', displayName: 'Card', type: 'gateway', details: null };

function active(patch: Partial<ActivePayment> = {}): ActivePayment {
  return {
    paymentId: 7,
    method: 'uk_bank_transfer',
    kind: 'other',
    status: 'pending',
    checkoutUrl: null,
    canChange: true,
    settlementAmount: 65.65,
    settlementCurrency: 'GBP',
    ...patch,
  };
}

function order(activePayment: ActivePayment | null): PublicOrder {
  return {
    reference: 'AB12CD',
    status: 'pending',
    createdAt: '2026-09-01T12:00:00.000Z',
    deliveredAt: null,
    isPreorder: false,
    currency: 'USD',
    items: [],
    totals: { subtotal: 78, shippingAmount: 5, discountAmount: 0, taxAmount: 0, totalAmount: 83 },
    shippingAddress: null,
    shipments: [],
    payment: { canPay: true, payBy: null, activePayment },
  };
}

describe('formatAmountPlain', () => {
  it('drops the symbol and grouping and keeps the currency decimals', () => {
    expect(formatAmountPlain(65.65, 'GBP')).toBe('65.65');
    expect(formatAmountPlain(1234.5, 'GBP')).toBe('1234.50');
    expect(formatAmountPlain(1234.4, 'JPY')).toBe('1234');
  });
});

describe('settlementQuote', () => {
  it('returns the quote for the pending payment of the same method', () => {
    expect(settlementQuote(order(active()), bank)).toEqual({ amount: 65.65, currency: 'GBP' });
  });

  it('never shows one method’s quote against another', () => {
    expect(settlementQuote(order(active()), card)).toBeNull();
  });

  it('is null without a quote, a pending payment, or on an older backend', () => {
    expect(settlementQuote(order(active({ settlementAmount: null, settlementCurrency: null })), bank)).toBeNull();
    expect(settlementQuote(order(active({ settlementAmount: undefined, settlementCurrency: undefined })), bank)).toBeNull();
    expect(settlementQuote(order(active({ status: 'failed' })), bank)).toBeNull();
    expect(settlementQuote(order(null), bank)).toBeNull();
  });
});

describe('MethodPicker bank transfer details', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  const attached = {
    paymentId: 7, method: 'uk_bank_transfer', kind: 'other' as const, status: 'pending', checkoutUrl: null, crypto: null,
    instructions: bank.details, referenceMessage: null as string | null, settlementAmount: null, settlementCurrency: null,
  };

  async function openBankTransfer(o: PublicOrder, methods: PaymentMethod[] = [card, bank], result: Partial<typeof attached> = {}) {
    vi.mocked(fetchOrderPaymentOptions).mockResolvedValue(methods);
    vi.mocked(selectOrderPaymentMethod).mockResolvedValue({ ...attached, ...result });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MethodPicker order={o} reference="AB12CD" />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /UK Bank Transfer/ }));
    await screen.findByText('Account name');
  }

  it('attaches the transfer through the payment-method route when picked', async () => {
    await openBankTransfer(order(null));
    expect(selectOrderPaymentMethod).toHaveBeenCalledWith('AB12CD', { method: 'uk_bank_transfer' });
  });

  it('shows the order reference and its blurb when there is no reference message', async () => {
    await openBankTransfer(order(null), [card, bank], { referenceMessage: null });
    expect(screen.getByText('Payment reference')).toBeInTheDocument();
    expect(screen.getByText(/Use the order reference so we can match your transfer/)).toBeInTheDocument();
    expect(screen.queryByTestId('reference-message')).not.toBeInTheDocument();
  });

  it('replaces the reference row and blurb with the reference message, line breaks kept', async () => {
    await openBankTransfer(order(null), [card, bank], { referenceMessage: 'Use your surname.\nNothing else.' });
    const message = screen.getByTestId('reference-message');
    expect(message).toHaveTextContent('Use your surname. Nothing else.');
    expect(message.textContent).toBe('Use your surname.\nNothing else.');
    expect(screen.queryByText('Payment reference')).not.toBeInTheDocument();
    expect(screen.queryByText(/Use the order reference so we can match/)).not.toBeInTheDocument();
  });

  it('falls back to the method list’s message when the select response has none', async () => {
    await openBankTransfer(order(null), [card, { ...bank, referenceMessage: 'From the list' }], { referenceMessage: null });
    expect(screen.getByTestId('reference-message')).toHaveTextContent('From the list');
  });

  it('does not open the details when the attach fails', async () => {
    vi.mocked(fetchOrderPaymentOptions).mockResolvedValue([card, bank]);
    vi.mocked(selectOrderPaymentMethod).mockRejectedValue(new Error('nope'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MethodPicker order={order(null)} reference="AB12CD" />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /UK Bank Transfer/ }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(screen.queryByText('Account name')).not.toBeInTheDocument();
  });

  it('shows the amount to send, in the settlement currency, before the reference', async () => {
    await openBankTransfer(order(active()));
    const amount = screen.getByText('£65.65');
    expect(screen.getByText('Amount to send')).toBeInTheDocument();
    const reference = screen.getByText('Payment reference');
    expect(amount.compareDocumentPosition(reference) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('copies the bare number for a banking app’s amount field', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await openBankTransfer(order(active()));
    fireEvent.click(screen.getByRole('button', { name: 'Copy amount to send' }));
    expect(writeText).toHaveBeenCalledWith('65.65');
  });

  it('shows no amount row without a quote', async () => {
    await openBankTransfer(order(active({ settlementAmount: null, settlementCurrency: null })));
    expect(screen.getByText('Payment reference')).toBeInTheDocument();
    expect(screen.queryByText('Amount to send')).not.toBeInTheDocument();
  });

  it('shows no amount row when the quote belongs to another method', async () => {
    await openBankTransfer(order(active({ method: 'monzo' })));
    expect(screen.queryByText('Amount to send')).not.toBeInTheDocument();
  });
});
