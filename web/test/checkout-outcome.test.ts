import { describe, expect, it } from 'vitest';
import { accountOrderPath, accessKeyFromPublicUrl, checkoutUrlFromState, cryptoFromState, resolveCheckoutOutcome, transferFromState } from '@/features/checkout/outcome.ts';
import type { CheckoutResult } from '@/types/checkout.ts';

const result = (payment: CheckoutResult['payment'], extra: Partial<CheckoutResult> = {}): CheckoutResult =>
  ({ reference: 'K4M2QP', publicUrl: 'https://shop.example/order/K4M2QP/key', status: 'pending', total: 46.03, payment, ...extra });
const TRANSFER = { displayName: 'Bank transfer', amount: 46.03, instructions: { 'Sort code': '04-00-04', 'Account number': '12345678' }, settlementAmount: null, settlementCurrency: null, referenceMessage: null };
const manual = { type: 'manual', paymentId: 1, method: 'bank', ...TRANSFER } as Extract<CheckoutResult['payment'], { type: 'manual' }>;
const crypto = {
  type: 'crypto', paymentId: 7, method: 'crypto_static', coin: 'usdt', network: 'polygon', coinLabel: 'USDT', networkLabel: 'Polygon', address: '0xabc',
  coinAmount: '46.03', fiatAmount: 46.03, qrData: 'ethereum:0xabc', walletLinks: [{ label: 'Trust Wallet', url: 'https://link.example/x' }],
} as Extract<CheckoutResult['payment'], { type: 'crypto' }>;
const hosted = { type: 'checkout_url', url: 'https://pay.example/x' } as CheckoutResult['payment'];

describe('accountOrderPath', () => {
  it('encodes the reference', () => expect(accountOrderPath('A/1')).toBe('/account/orders/A%2F1'));
});

describe('resolveCheckoutOutcome', () => {
  it('a hosted checkout, signed in: the account order page, no state', () => {
    expect(resolveCheckoutOutcome(result(hosted), true)).toEqual({ to: '/account/orders/K4M2QP' });
  });
  it('a hosted checkout, guest: order placed, with the address in state and not in the URL', () => {
    const outcome = resolveCheckoutOutcome(result(hosted), false);
    expect(outcome).toEqual({ to: '/order-placed?order=K4M2QP', state: { checkoutUrl: 'https://pay.example/x' } });
    expect(outcome.to).not.toContain('pay.example');
  });
  it('a hosted checkout with a warning still carries the flag', () => {
    expect(resolveCheckoutOutcome(result(hosted, { warning: 'x' }), false).to).toBe('/order-placed?order=K4M2QP&warning=1');
  });
  it.each(['crypto', 'manual'])('signed in, %s: the account order page, never the key link', (type) => {
    expect(resolveCheckoutOutcome(result({ type } as CheckoutResult['payment']), true)).toEqual({ to: '/account/orders/K4M2QP' });
  });
  it('guest, bank transfer with details: order placed, details in state and not in the URL', () => {
    const outcome = resolveCheckoutOutcome(result(manual), false, 'GBP');
    expect(outcome.to).toBe('/order-placed?order=K4M2QP');
    expect(outcome.state).toEqual({ transfer: { ...TRANSFER, currency: 'GBP' } });
    expect(outcome.to).not.toContain('12345678');
  });
  it('guest, bank transfer with no instructions: no state', () => {
    expect(resolveCheckoutOutcome(result({ ...manual, instructions: {} }), false)).toEqual({ to: '/order-placed?order=K4M2QP' });
  });
  it('signed in, bank transfer: unchanged, the account order page', () => {
    expect(resolveCheckoutOutcome(result(manual), true, 'GBP')).toEqual({ to: '/account/orders/K4M2QP' });
  });
  it('guest, crypto: order placed, payment and access key in state and neither in the URL', () => {
    const outcome = resolveCheckoutOutcome(result(crypto), false, 'GBP');
    expect(outcome.to).toBe('/order-placed?order=K4M2QP');
    expect(outcome.state).toEqual({
      crypto: {
        paymentId: 7, coin: 'usdt', network: 'polygon', coinLabel: 'USDT', networkLabel: 'Polygon', address: '0xabc', coinAmount: '46.03',
        fiatAmount: 46.03, walletLinks: [{ label: 'Trust Wallet', url: 'https://link.example/x' }], accessKey: 'key', currency: 'GBP',
      },
    });
    expect(outcome.to).not.toMatch(/0xabc|key/);
  });
  it('guest, crypto, no public link: still carried, with no access key', () => {
    expect(resolveCheckoutOutcome(result(crypto, { publicUrl: null }), false).state).toMatchObject({ crypto: { accessKey: null, currency: null } });
  });
  const mergedFields = { coinUnit: 'USDT/USDC', acceptedCoins: ['usdt', 'usdc'] };
  it('guest, crypto: the merged option\'s fields reach the order-placed screen', () => {
    const { state } = resolveCheckoutOutcome(result({ ...crypto, ...mergedFields }), false);
    expect(cryptoFromState(state)).toMatchObject(mergedFields);
  });
  it.each([['not a list', 'usdt'], ['a non-string entry', ['usdt', 5]], ['an empty string', ['']]])('drops a malformed acceptedCoins (%s), keeping the payment', (_name, acceptedCoins) => {
    const { state } = resolveCheckoutOutcome(result(crypto), false);
    const read = cryptoFromState({ crypto: { ...state!.crypto, acceptedCoins, coinUnit: 7 } });
    expect(read).toMatchObject({ paymentId: 7, coinLabel: 'USDT' });
    expect(read).not.toHaveProperty('acceptedCoins');
    expect(read).not.toHaveProperty('coinUnit');
  });
  it('signed in, crypto: unchanged, the account order page', () => {
    expect(resolveCheckoutOutcome(result(crypto), true)).toEqual({ to: '/account/orders/K4M2QP' });
  });
  it.each([true, false])('no payment: order placed, with the warning flag (signed in: %s)', (loggedIn) => {
    expect(resolveCheckoutOutcome(result({ type: 'none' } as CheckoutResult['payment'], { warning: 'x' }), loggedIn))
      .toEqual({ to: '/order-placed?order=K4M2QP&warning=1' });
  });
});

describe('checkoutUrlFromState', () => {
  it('reads a web address', () => expect(checkoutUrlFromState({ checkoutUrl: 'https://pay.example/x' })).toBe('https://pay.example/x'));
  it.each([null, undefined, {}, { checkoutUrl: 5 }, { checkoutUrl: 'javascript:alert(1)' }])('rejects %j', (s) => {
    expect(checkoutUrlFromState(s)).toBeNull();
  });
});

describe('transferFromState', () => {
  const good = { displayName: 'Bank transfer', amount: 10, instructions: { 'Sort code': '04-00-04' } };
  it('reads valid details, filling optional fields with null', () => {
    expect(transferFromState({ transfer: good })).toEqual({ ...good, settlementAmount: null, settlementCurrency: null, referenceMessage: null, currency: null });
  });
  it.each([
    null, undefined, {}, { transfer: null }, { transfer: 'x' }, { transfer: { ...good, displayName: 5 } }, { transfer: { ...good, amount: 'ten' } },
    { transfer: { ...good, amount: NaN } }, { transfer: { ...good, instructions: {} } }, { transfer: { ...good, instructions: ['a'] } },
    { transfer: { ...good, instructions: { a: 1 } } }, { transfer: { ...good, instructions: null } },
  ])('rejects %j', (s) => {
    expect(transferFromState(s)).toBeNull();
  });
});

describe('accessKeyFromPublicUrl', () => {
  it('reads the key from an order link for this reference', () => {
    expect(accessKeyFromPublicUrl('https://orders.example/order/K4M2QP/abc-123', 'K4M2QP')).toBe('abc-123');
    expect(accessKeyFromPublicUrl('https://orders.example/order/K4M2QP/abc%2D123/', 'K4M2QP')).toBe('abc-123');
  });
  it.each([null, undefined, '', 'not a url', 'https://orders.example/order/OTHER/abc', 'https://orders.example/K4M2QP'])('is null for %j', (u) => {
    expect(accessKeyFromPublicUrl(u, 'K4M2QP')).toBeNull();
  });
});

describe('cryptoFromState', () => {
  const good = {
    paymentId: 7, coin: 'usdt', network: 'polygon', coinLabel: 'USDT', networkLabel: 'Polygon', address: '0xabc', coinAmount: '46.03', fiatAmount: 46.03,
    walletLinks: [{ label: 'Trust', url: 'https://link.example/x' }], accessKey: 'k', currency: 'GBP',
  };
  it('reads a valid payment', () => expect(cryptoFromState({ crypto: good })).toEqual(good));
  it('drops wallet links that are not https and an access key that is not text', () => {
    const read = cryptoFromState({ crypto: { ...good, walletLinks: [{ label: 'x', url: 'javascript:alert(1)' }, { label: 'y', url: 'http://a.example' }, 5, null], accessKey: 5 } });
    expect(read).toMatchObject({ walletLinks: [], accessKey: null });
  });
  it.each([
    null, undefined, {}, { crypto: null }, { crypto: 'x' }, { crypto: { ...good, paymentId: 0 } }, { crypto: { ...good, paymentId: 'a' } }, { crypto: { ...good, address: '' } },
    { crypto: { ...good, coinAmount: 46 } }, { crypto: { ...good, fiatAmount: NaN } }, { crypto: { ...good, coinLabel: undefined } },
  ])('rejects %j', (s) => {
    expect(cryptoFromState(s)).toBeNull();
  });
});
