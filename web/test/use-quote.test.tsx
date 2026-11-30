import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Quote } from '@/types/checkout.ts';

vi.mock('@/api/checkout.ts', () => ({
  quote: vi.fn(),
  guestQuote: vi.fn(),
  placeOrder: vi.fn(),
  placeGuestOrder: vi.fn(),
}));

import { guestQuote, quote } from '@/api/checkout.ts';
import { ApiError } from '@/lib/errors.ts';
import { useCartStore, type LocalLine } from '@/stores/cart.ts';
import { resetWarehouseStore, useWarehouseStore } from '@/features/warehouses/store.ts';
import { DEFAULT_FORM, type CheckoutForm } from '@/features/checkout/form-state.ts';
import { optionsKey, useQuote } from '@/features/checkout/useQuote.ts';

const quoteMock = vi.mocked(quote);
const guestQuoteMock = vi.mocked(guestQuote);

function baseQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    items: [],
    subtotal: 80,
    coupon: null,
    shippingOptions: [],
    selectedShippingOptionId: null,
    shippingAmount: 0,
    storeCredit: { balance: 0, applied: 0, remaining: 0 },
    grandTotal: 80,
    amountDue: 80,
    paymentMethods: [],
    contactModes: { emailMode: 'optional', phoneMode: 'optional', defaultPhoneCountry: null },
    ...overrides,
  };
}

function form(overrides: Partial<CheckoutForm> = {}): CheckoutForm {
  return { ...DEFAULT_FORM, ...overrides };
}

function line(productId: number, quantity: number, overrides: Partial<LocalLine> = {}): LocalLine {
  return {
    productId,
    displayName: `Product ${productId}`,
    sku: `SKU-${productId}`,
    unitPrice: 10,
    basePrice: 10,
    pricingTiers: [],
    quantity,
    isPreorder: false,
    excludedFromFreeShipping: false,
    imageProductId: null,
    ...overrides,
  };
}

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Run the debounce window out and let the resulting fetch's promise chain settle. */
async function settle(ms = 300) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useCartStore.setState({ lines: [], mode: 'local' });
  quoteMock.mockResolvedValue(baseQuote());
  guestQuoteMock.mockResolvedValue(baseQuote());
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useQuote (logged-in)', () => {
  it('does not fetch while country is unset', async () => {
    renderHook(() => useQuote(form({ country: '' }), { guest: false }), { wrapper });
    await settle();
    expect(quoteMock).not.toHaveBeenCalled();
  });

  it('debounces rapid form changes into a single request', async () => {
    const { rerender } = renderHook(({ f }: { f: CheckoutForm }) => useQuote(f, { guest: false }), {
      wrapper,
      initialProps: { f: form({ country: '' }) },
    });

    rerender({ f: form({ country: 'GB', couponCode: 's' }) });
    rerender({ f: form({ country: 'GB', couponCode: 'sa' }) });
    rerender({ f: form({ country: 'GB', couponCode: 'save10' }) });
    expect(quoteMock).not.toHaveBeenCalled();

    await settle();

    expect(quoteMock).toHaveBeenCalledTimes(1);
    expect(quoteMock).toHaveBeenLastCalledWith(expect.objectContaining({ couponCode: 'SAVE10' }));
  });

  it('sends the coupon code uppercased and trimmed', async () => {
    renderHook(() => useQuote(form({ country: 'GB', couponCode: '  save10  ' }), { guest: false }), { wrapper });
    await settle();
    expect(quoteMock).toHaveBeenCalledWith(expect.objectContaining({ couponCode: 'SAVE10' }));
  });

  it('omits the coupon entirely once blank', async () => {
    renderHook(() => useQuote(form({ country: 'GB', couponCode: '   ' }), { guest: false }), { wrapper });
    await settle();
    const call = quoteMock.mock.calls[0]?.[0];
    expect(call?.couponCode).toBeUndefined();
  });

  it('forwards country, shippingOptionId and useStoreCredit', async () => {
    renderHook(
      () => useQuote(form({ country: 'FR', shippingOptionId: 3, useStoreCredit: true }), { guest: false }),
      { wrapper },
    );
    await settle();
    expect(quoteMock).toHaveBeenCalledWith(
      expect.objectContaining({ country: 'FR', shippingOptionId: 3, useStoreCredit: true }),
    );
  });

  it('surfaces a 422 message from the backend as the error', async () => {
    quoteMock.mockRejectedValue(new ApiError(422, 'Minimum spend of 50 not met'));
    const { result } = renderHook(() => useQuote(form({ country: 'GB' }), { guest: false }), { wrapper });

    await settle();

    expect(result.current.error).toBeInstanceOf(ApiError);
    expect(result.current.error?.message).toBe('Minimum spend of 50 not met');
  });

  it('keeps the previous quote visible while a new one is being fetched', async () => {
    quoteMock.mockResolvedValueOnce(baseQuote({ grandTotal: 80 }));
    const { result, rerender } = renderHook(({ f }: { f: CheckoutForm }) => useQuote(f, { guest: false }), {
      wrapper,
      initialProps: { f: form({ country: 'GB' }) },
    });
    await settle();
    expect(result.current.quote?.grandTotal).toBe(80);

    let resolveSecond!: (q: Quote) => void;
    quoteMock.mockImplementationOnce(() => new Promise<Quote>((res) => { resolveSecond = res; }));
    rerender({ f: form({ country: 'FR' }) });
    await settle();

    expect(result.current.isFetching).toBe(true);
    expect(result.current.quote?.grandTotal).toBe(80);

    await act(async () => {
      resolveSecond(baseQuote({ grandTotal: 95 }));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.quote?.grandTotal).toBe(95);
    expect(result.current.isFetching).toBe(false);
  });

  it('never sends cart items for a logged-in quote', async () => {
    useCartStore.setState({ lines: [line(1, 2)] });
    renderHook(() => useQuote(form({ country: 'GB' }), { guest: false }), { wrapper });
    await settle();
    const call = quoteMock.mock.calls[0]?.[0] as unknown as Record<string, unknown>;
    expect(call.items).toBeUndefined();
  });

  // Placing an order syncs the server cart, which hands the store a fresh `lines` array with the same contents.
  // That must not restart the debounce: the quote for a just-chosen shipping option would otherwise slip past the
  // moment the order lands (`paused`), and go out on some runs and not others.
  it('a cart refresh with the same contents does not restart the debounce window', async () => {
    useCartStore.setState({ lines: [line(1, 2)] });
    const { rerender } = renderHook(({ f }: { f: CheckoutForm }) => useQuote(f, { guest: false }), {
      wrapper,
      initialProps: { f: form({ country: 'GB' }) },
    });
    await settle();
    expect(quoteMock).toHaveBeenCalledTimes(1);

    rerender({ f: form({ country: 'GB', shippingOptionId: 11 }) });
    await settle(250);
    act(() => { useCartStore.setState({ lines: [line(1, 2)] }); });
    // A new form object with the same fields is no change either.
    rerender({ f: form({ country: 'GB', shippingOptionId: 11 }) });
    await settle(60);

    expect(quoteMock).toHaveBeenCalledTimes(2);
    expect(quoteMock).toHaveBeenLastCalledWith(expect.objectContaining({ shippingOptionId: 11 }));
  });

  describe('collection points', () => {
    const point = (carrier: string, id = '1') => ({
      id, carrier, name: 'Shop', street: 'Kirkgate', houseNumber: '14', postalCode: 'LS1 6BY',
      city: 'Leeds', country: 'GB', latitude: null, longitude: null, distance: null,
    });

    it('asks for a collection quote and re-asks when the point moves to another carrier', async () => {
      const { rerender } = renderHook(({ f }: { f: CheckoutForm }) => useQuote(f, { guest: false }), {
        wrapper,
        initialProps: { f: form({ country: 'GB', deliveryMethod: 'collection', servicePoint: point('inpost') }) },
      });
      await settle();
      expect(quoteMock).toHaveBeenCalledTimes(1);
      expect(quoteMock).toHaveBeenLastCalledWith(expect.objectContaining({ deliveryMethod: 'collection', servicePointCarrier: 'inpost' }));

      rerender({ f: form({ country: 'GB', deliveryMethod: 'collection', servicePoint: point('evri', '2') }) });
      await settle();
      expect(quoteMock).toHaveBeenCalledTimes(2);
      expect(quoteMock).toHaveBeenLastCalledWith(expect.objectContaining({ deliveryMethod: 'collection', servicePointCarrier: 'evri' }));
    });

    it('a home quote carries neither delivery key', async () => {
      renderHook(() => useQuote(form({ country: 'GB' }), { guest: false }), { wrapper });
      await settle();
      const call = quoteMock.mock.calls[0]![0] as unknown as Record<string, unknown>;
      expect(Object.keys(call)).not.toEqual(expect.arrayContaining(['deliveryMethod', 'servicePointCarrier']));
      expect('deliveryMethod' in call).toBe(false);
      expect('servicePointCarrier' in call).toBe(false);
    });
  });
});

describe('optionsKey', () => {
  const base = { country: 'GB' };

  it('ignores everything that re-quotes without changing the option list', () => {
    const a = optionsKey({ ...base, couponCode: 'A', shippingOptionId: 1, useStoreCredit: false, lines: [{ productId: 1, quantity: 1 }] } as never);
    const b = optionsKey({ ...base, couponCode: 'B', shippingOptionId: 2, useStoreCredit: true, lines: [{ productId: 9, quantity: 4 }] } as never);
    expect(a).toBe(b);
  });

  it('differs by country, delivery method and point carrier', () => {
    const home = optionsKey({ country: 'GB' });
    expect(optionsKey({ country: 'IE' })).not.toBe(home);
    expect(optionsKey({ country: 'GB', deliveryMethod: 'collection' })).not.toBe(home);
    const inpost = optionsKey({ country: 'GB', deliveryMethod: 'collection', servicePointCarrier: 'inpost' });
    expect(inpost).not.toBe(home);
    expect(optionsKey({ country: 'GB', deliveryMethod: 'collection', servicePointCarrier: 'evri' })).not.toBe(inpost);
    expect(optionsKey({ country: 'GB', deliveryMethod: 'collection' })).not.toBe(inpost);
  });

  it('differs by warehouse, and from no warehouse at all', () => {
    expect(optionsKey({ country: 'GB', warehouseId: 3 })).not.toBe(optionsKey({ country: 'GB', warehouseId: 2 }));
    expect(optionsKey({ country: 'GB', warehouseId: 3 })).not.toBe(optionsKey({ country: 'GB' }));
  });

  it('is exactly the string it was before warehouses for an input without one', () => {
    // Hard-coded on purpose: a cached quote and the "is this the current list" check key on it.
    expect(optionsKey({ country: 'GB' })).toBe('["GB",null,null]');
    expect(optionsKey({ country: 'GB', deliveryMethod: 'collection', servicePointCarrier: 'inpost' })).toBe('["GB","collection","inpost"]');
    expect(optionsKey({ country: 'GB', warehouseId: undefined })).toBe('["GB",null,null]');
  });
});

describe('useQuote optionsCurrent', () => {
  const point = (carrier: string) => ({
    id: '1', carrier, name: 'Shop', street: 'Kirkgate', houseNumber: '14', postalCode: 'LS1 6BY',
    city: 'Leeds', country: 'GB', latitude: null, longitude: null, distance: null,
  });
  const run = (f: CheckoutForm) =>
    renderHook(({ f: ff }: { f: CheckoutForm }) => useQuote(ff, { guest: false }), { wrapper, initialProps: { f } });

  it('is false with no quote, true once the quote for this form has arrived', async () => {
    const { result } = run(form({ country: 'GB' }));
    expect(result.current.optionsCurrent).toBe(false);
    await settle();
    expect(result.current.optionsCurrent).toBe(true);
  });

  it('drops at once when the delivery method changes, keeps the old quote, and returns with the new quote', async () => {
    const { result, rerender } = run(form({ country: 'GB' }));
    await settle();
    expect(result.current.optionsCurrent).toBe(true);

    let resolveSecond!: (q: Quote) => void;
    quoteMock.mockImplementationOnce(() => new Promise<Quote>((res) => { resolveSecond = res; }));
    rerender({ f: form({ country: 'GB', deliveryMethod: 'collection', servicePoint: point('inpost') }) });
    expect(result.current.optionsCurrent).toBe(false); // before the debounce fires
    expect(result.current.quote).toBeDefined();

    await settle(); // debounce fired, request in flight
    expect(result.current.optionsCurrent).toBe(false);
    expect(result.current.quote).toBeDefined();

    await act(async () => {
      resolveSecond(baseQuote({ grandTotal: 95 }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.quote?.grandTotal).toBe(95);
    expect(result.current.optionsCurrent).toBe(true);
  });

  it('stays true throughout when only the coupon, store credit or chosen option changes', async () => {
    const { result, rerender } = run(form({ country: 'GB' }));
    await settle();
    quoteMock.mockImplementationOnce(() => new Promise<Quote>(() => undefined));
    rerender({ f: form({ country: 'GB', couponCode: 'save10', useStoreCredit: true, shippingOptionId: 3 }) });
    expect(result.current.optionsCurrent).toBe(true);
    await settle();
    expect(result.current.isFetching).toBe(true);
    expect(result.current.optionsCurrent).toBe(true);
  });

  it('stays true when a re-quote for the same country, method and point fails (an unknown coupon)', async () => {
    const { result, rerender } = run(form({ country: 'GB' }));
    await settle();
    quoteMock.mockRejectedValueOnce(new ApiError(404, 'Coupon not found'));
    rerender({ f: form({ country: 'GB', couponCode: 'nope' }) });
    await settle();
    await settle();
    expect(result.current.error?.status).toBe(404);
    expect(result.current.quote).toBeUndefined();
    expect(result.current.optionsCurrent).toBe(true);
  });

  it('stays false when the re-quote for a different country fails', async () => {
    const { result, rerender } = run(form({ country: 'GB' }));
    await settle();
    quoteMock.mockRejectedValueOnce(new ApiError(422, 'We do not deliver to that country'));
    rerender({ f: form({ country: 'FR' }) });
    await settle();
    await settle();
    expect(result.current.error?.status).toBe(422);
    expect(result.current.optionsCurrent).toBe(false);
  });

  it('is false when the very first quote fails', async () => {
    quoteMock.mockRejectedValueOnce(new ApiError(422, 'We do not deliver to that country'));
    const { result } = run(form({ country: 'GB' }));
    await settle();
    await settle();
    expect(result.current.error).not.toBeNull();
    expect(result.current.optionsCurrent).toBe(false);
  });

  it('guest: a failed refetchWithToken for a coupon-only change stays current, for a country change stays pending', async () => {
    useCartStore.setState({ lines: [line(1, 1)] });
    const { result, rerender } = renderHook(({ f }: { f: CheckoutForm }) => useQuote(f, { guest: true }), {
      wrapper,
      initialProps: { f: form({ country: 'GB' }) },
    });
    await act(async () => {
      await result.current.refetchWithToken('tok-1');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.optionsCurrent).toBe(true);

    guestQuoteMock.mockRejectedValueOnce(new ApiError(404, 'Coupon not found'));
    rerender({ f: form({ country: 'GB', couponCode: 'nope' }) });
    await settle();
    await act(async () => {
      await result.current.refetchWithToken('tok-2').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.error?.status).toBe(404);
    expect(result.current.optionsCurrent).toBe(true);

    guestQuoteMock.mockRejectedValueOnce(new ApiError(422, 'Not serviceable'));
    rerender({ f: form({ country: 'FR', couponCode: 'nope' }) });
    await settle();
    await act(async () => {
      await result.current.refetchWithToken('tok-3').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.error?.status).toBe(422);
    expect(result.current.optionsCurrent).toBe(false);
  });

  it('guest: a quote delivered by refetchWithToken counts as current, and a country change makes it pending', async () => {
    useCartStore.setState({ lines: [line(1, 1)] });
    const { result, rerender } = renderHook(({ f }: { f: CheckoutForm }) => useQuote(f, { guest: true }), {
      wrapper,
      initialProps: { f: form({ country: 'GB' }) },
    });
    await settle();
    expect(result.current.optionsCurrent).toBe(false);
    await act(async () => {
      await result.current.refetchWithToken('tok-1');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.optionsCurrent).toBe(true);

    rerender({ f: form({ country: 'FR' }) });
    expect(result.current.optionsCurrent).toBe(false);
    await settle();
    expect(result.current.quote).toBeDefined(); // placeholder still on screen
    expect(result.current.optionsCurrent).toBe(false); // no token, so no FR quote yet
    await act(async () => {
      await result.current.refetchWithToken('tok-2');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.optionsCurrent).toBe(true);
  });
});

describe('useQuote (guest)', () => {
  it('does not fetch without a turnstile token, and reports it needs one', async () => {
    useCartStore.setState({ lines: [line(1, 2)] });
    const { result } = renderHook(() => useQuote(form({ country: 'GB' }), { guest: true }), { wrapper });
    await settle();
    expect(guestQuoteMock).not.toHaveBeenCalled();
    expect(result.current.needsToken).toBe(true);
  });

  it('sends the cart lines and the token once one is supplied', async () => {
    useCartStore.setState({ lines: [line(1, 2), line(9, 1)] });
    renderHook(() => useQuote(form({ country: 'GB' }), { guest: true, turnstileToken: 'tok-1' }), { wrapper });
    await settle();
    expect(guestQuoteMock).toHaveBeenCalledWith(
      expect.objectContaining({
        turnstileToken: 'tok-1',
        items: [
          { productId: 1, quantity: 2 },
          { productId: 9, quantity: 1 },
        ],
        country: 'GB',
      }),
    );
  });

  it('never includes useStoreCredit in the guest request', async () => {
    useCartStore.setState({ lines: [line(1, 1)] });
    renderHook(
      () => useQuote(form({ country: 'GB', useStoreCredit: true }), { guest: true, turnstileToken: 'tok-1' }),
      { wrapper },
    );
    await settle();
    const call = guestQuoteMock.mock.calls[0]?.[0] as unknown as Record<string, unknown>;
    expect(call.useStoreCredit).toBeUndefined();
  });

  it('does not silently refetch once the initial guest quote lands', async () => {
    useCartStore.setState({ lines: [line(1, 1)] });
    renderHook(
      () => useQuote(form({ country: 'GB' }), { guest: true, turnstileToken: 'tok-1' }),
      { wrapper },
    );
    await settle();
    expect(guestQuoteMock).toHaveBeenCalledTimes(1);

    // Nothing about the key changed; idle time passing alone must not trigger another call.
    await settle(60_000);
    expect(guestQuoteMock).toHaveBeenCalledTimes(1);
  });

  // Regression: a guest quote must never resend a token the backend has already seen
  // (Turnstile tokens are single-use server-side — STOREFRONT.md §3.5a). A token is spent
  // the moment the fetch it was sent with settles, so `needsToken` is already true right
  // after the first (successful) fetch — the caller needs a fresh token for the *next* one
  // regardless of what changes next. Before this fix, `staleTime: Infinity` only protected
  // the *same* query key: a form edit that produced a *new* key (a different country here)
  // auto-fired using the same spent `turnstileToken` prop and would have gotten a guaranteed
  // 422 from the backend.
  it('does not auto-fire a form edit with an already-spent token, and asks for a new one', async () => {
    useCartStore.setState({ lines: [line(1, 1)] });
    const { result, rerender } = renderHook(
      ({ f }: { f: CheckoutForm }) => useQuote(f, { guest: true, turnstileToken: 'tok-1' }),
      { wrapper, initialProps: { f: form({ country: 'GB' }) } },
    );
    await settle();
    expect(guestQuoteMock).toHaveBeenCalledTimes(1);
    expect(result.current.needsToken).toBe(true);

    rerender({ f: form({ country: 'FR' }) });
    await settle();

    expect(guestQuoteMock).toHaveBeenCalledTimes(1);
    expect(result.current.needsToken).toBe(true);
  });

  it('marks the token consumed even when the guest fetch fails (422), so it is not retried', async () => {
    useCartStore.setState({ lines: [line(1, 1)] });
    guestQuoteMock.mockRejectedValueOnce(new ApiError(422, 'Verification failed'));
    const { result, rerender } = renderHook(
      ({ f }: { f: CheckoutForm }) => useQuote(f, { guest: true, turnstileToken: 'tok-1' }),
      { wrapper, initialProps: { f: form({ country: 'GB' }) } },
    );
    await settle();
    expect(guestQuoteMock).toHaveBeenCalledTimes(1);
    expect(result.current.error?.message).toBe('Verification failed');
    expect(result.current.needsToken).toBe(true);

    // A later edit must not retry with the same (spent) token.
    rerender({ f: form({ country: 'FR' }) });
    await settle();
    expect(guestQuoteMock).toHaveBeenCalledTimes(1);
  });

  // Regression: `fetchQuery` takes the client's default retry unless told
  // otherwise, and a retry re-runs whatever `queryFn` the query currently holds
  // — the mounted observer's, which carries no token at all. Observed live:
  // every failed guest quote produced a second request the backend answered
  // `body.turnstileToken: Too small`.
  it('never retries a failed refetchWithToken, whatever the client default says', async () => {
    client = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
    useCartStore.setState({ lines: [line(1, 1)] });
    guestQuoteMock.mockRejectedValue(new ApiError(422, 'Country is not serviceable'));

    const { result } = renderHook(() => useQuote(form({ country: 'GB' }), { guest: true }), { wrapper });
    await settle();
    expect(guestQuoteMock).not.toHaveBeenCalled(); // no token, so nothing automatic

    await act(async () => {
      await result.current.refetchWithToken('tok-9').catch(() => undefined);
      await vi.advanceTimersByTimeAsync(5_000); // any retry backoff would fire in here
    });

    expect(guestQuoteMock).toHaveBeenCalledTimes(1);
    expect(guestQuoteMock).toHaveBeenCalledWith(expect.objectContaining({ turnstileToken: 'tok-9' }));
  });

  it('refetchWithToken re-queries the same key with a fresh single-use token', async () => {
    useCartStore.setState({ lines: [line(1, 1)] });
    guestQuoteMock.mockResolvedValueOnce(baseQuote({ grandTotal: 50 }));
    const { result } = renderHook(
      () => useQuote(form({ country: 'GB' }), { guest: true, turnstileToken: 'tok-1' }),
      { wrapper },
    );
    await settle();
    expect(result.current.quote?.grandTotal).toBe(50);
    expect(guestQuoteMock).toHaveBeenCalledTimes(1);

    guestQuoteMock.mockResolvedValueOnce(baseQuote({ grandTotal: 55 }));
    await act(async () => {
      await result.current.refetchWithToken('tok-2');
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(guestQuoteMock).toHaveBeenCalledTimes(2);
    expect(guestQuoteMock).toHaveBeenLastCalledWith(expect.objectContaining({ turnstileToken: 'tok-2' }));
    expect(result.current.quote?.grandTotal).toBe(55);
  });
});

describe('useQuote with the warehouse feature off', () => {
  afterEach(() => resetWarehouseStore());

  it('puts nothing about a warehouse in the query key, even with a stale stored choice', async () => {
    resetWarehouseStore();
    useWarehouseStore.setState({ warehouseId: 2, ctx: { enabled: false, list: null, failed: false, groups: null, carried: null } });
    const { result } = renderHook(() => useQuote(form({ country: 'GB' }), { guest: false }), { wrapper });
    await settle();
    const keys = client.getQueryCache().getAll().map((q) => JSON.stringify(q.queryKey));
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toMatch(/warehouse/i);
    expect(keys[0]).toBe(JSON.stringify(['quote', false, JSON.stringify({ country: 'GB', couponCode: '', shippingOptionId: null, useStoreCredit: false })]));
    expect(quoteMock).toHaveBeenCalledTimes(1);
    expect(result.current.optionsCurrent).toBe(true);
  });
});
