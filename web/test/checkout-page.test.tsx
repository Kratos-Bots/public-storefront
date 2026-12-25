import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { StorefrontSettings } from '@/types/settings.ts';
import type { Quote } from '@/types/checkout.ts';
import type { LocalLine } from '@/stores/cart.ts';

const state = vi.hoisted(() => ({ settings: {} as StorefrontSettings }));
vi.mock('@/app/settings.ts', () => ({ useSettings: () => state.settings }));

const tg = vi.hoisted(() => ({ inTelegram: false, openLink: vi.fn() }));
vi.mock('@/lib/telegram-webapp.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/telegram-webapp.ts')>()),
  isTelegramWebApp: () => tg.inTelegram,
  openExternalLink: (url: string) => tg.openLink(url),
}));

vi.mock('@/api/checkout.ts', () => ({
  quote: vi.fn(),
  guestQuote: vi.fn(),
  placeOrder: vi.fn(),
  placeGuestOrder: vi.fn(),
}));

const cart = vi.hoisted(() => ({ sync: vi.fn(async () => {}) }));
vi.mock('@/features/cart/useServerCart.ts', () => ({
  useServerCart: () => ({
    mode: 'server',
    isSyncing: false,
    issues: [],
    add: vi.fn(),
    setQuantity: vi.fn(),
    remove: vi.fn(),
    sync: cart.sync,
    refresh: vi.fn(async () => {}),
  }),
  resetCartSync: vi.fn(),
}));

const notify = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('@mantine/notifications', () => ({ notifications: { show: notify.show } }));

/**
 * Invisible Turnstile, stubbed: `execute()` mints the next token synchronously
 * through `onSuccess`, exactly like the real widget's callback. Tokens are
 * numbered so a test can assert no two requests ever carried the same one.
 *
 * It announces itself through `onWidgetLoad` on mount, as the real widget does
 * once Cloudflare's script has rendered it — `execute()` is a no-op before that,
 * which is what `GuestTurnstile` queues around.
 */
const turnstile = vi.hoisted(() => ({ minted: [] as string[] }));
vi.mock('@marsidev/react-turnstile', async () => {
  const React = await import('react');
  return {
    Turnstile: React.forwardRef(function TurnstileStub(
      props: { onSuccess?: (token: string) => void; onWidgetLoad?: (id: string) => void },
      ref: React.Ref<unknown>,
    ) {
      const loaded = React.useRef(false);
      React.useImperativeHandle(ref, () => ({
        execute: () => {
          if (!loaded.current) return; // matches the real widget before it renders
          const token = `tok-${turnstile.minted.length + 1}`;
          turnstile.minted.push(token);
          props.onSuccess?.(token);
        },
        reset: () => {},
        remove: () => {},
        render: () => {},
        getResponse: () => undefined,
      }));
      React.useEffect(() => {
        loaded.current = true;
        props.onWidgetLoad?.('stub-widget');
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return React.createElement('div', { 'data-testid': 'turnstile' });
    }),
  };
});

import { guestQuote, placeGuestOrder, placeOrder, quote } from '@/api/checkout.ts';
import { ApiError } from '@/lib/errors.ts';
import { useCartStore } from '@/stores/cart.ts';
import { usePrimaryActionStore } from '@/stores/primary-action.ts';
import { useBackActionStore } from '@/stores/back-action.ts';
import { useSessionStore } from '@/stores/session.ts';
import { currentWarehouseId, resetWarehouseStore, useWarehouseStore } from '@/features/warehouses/store.ts';
import { CheckoutPage } from '@/features/checkout/CheckoutPage.tsx';
import { DEFAULT_FORM } from '@/features/checkout/form-state.ts';

const quoteMock = vi.mocked(quote);
const guestQuoteMock = vi.mocked(guestQuote);
const placeOrderMock = vi.mocked(placeOrder);
const placeGuestOrderMock = vi.mocked(placeGuestOrder);

function settings(guestCheckout: boolean): StorefrontSettings {
  return {
    currency: 'GBP',
    contactModes: { emailMode: 'required', phoneMode: 'optional', defaultPhoneCountry: 'GB' },
    features: {
      layout: 'storefront',
      ordering: true,
      guestCheckout,
      accounts: true,
      verify: false,
      tracking: false,
      wholesale: false,
      upsell: false,
    },
    turnstile: guestCheckout ? { siteKey: '1x00000000000000000000AA' } : null,
    brand: { links: { whatsapp: null, telegram: null } },
  } as unknown as StorefrontSettings;
}

/** A complete checkout form as `form-state.ts` persists it, for restore cases. */
function persistedForm(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    firstName: 'Ada',
    surname: 'Lovelace',
    email: 'ada@example.com',
    phone: '',
    phonePrefix: 'GB',
    phonePrefixTouched: false,
    addressLine1: '1 Main St',
    addressLine2: '',
    city: 'London',
    county: '',
    zip: 'SW1A 1AA',
    country: 'GB',
    shippingOptionId: null,
    couponCode: '',
    useStoreCredit: false,
    paymentMethod: '',
    coin: '',
    network: '',
    notes: '',
    ...overrides,
  });
}

function line(productId = 12, quantity = 2): LocalLine {
  return {
    productId,
    displayName: 'Widget Blue',
    sku: 'WID-BLU',
    unitPrice: 40,
    basePrice: 40,
    pricingTiers: [],
    quantity,
    isPreorder: false,
    excludedFromFreeShipping: false,
    imageProductId: null,
  };
}

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    items: [
      {
        productId: 12,
        name: 'Widget Blue',
        sku: 'WID-BLU',
        quantity: 2,
        unitPrice: 40,
        lineTotal: 80,
        tierApplied: false,
        isPreorder: false,
      },
    ],
    subtotal: 80,
    coupon: null,
    shippingOptions: [
      { id: 3, name: 'Royal Mail Tracked 24', courier: 'Royal Mail', price: 4.99, freeShipping: false },
    ],
    selectedShippingOptionId: null,
    shippingAmount: 0,
    storeCredit: { balance: 0, applied: 0, remaining: 0 },
    grandTotal: 80,
    amountDue: 80,
    paymentMethods: [
      {
        slot: 'card',
        method: 'stripe',
        displayName: 'Stripe',
        type: 'gateway',
        details: null,
        feeType: 'percentage',
        feeValue: 2,
        feeRateText: '+2%',
        feeLabel: 'Stripe fee',
        fee: 1.6,
        chargeTotal: 81.6,
      },
    ],
    contactModes: { emailMode: 'required', phoneMode: 'optional', defaultPhoneCountry: 'GB' },
    ...overrides,
  };
}

let client: QueryClient;

function LocationProbe() {
  const location = useLocation();
  return (
    <>
      <div data-testid="path">{location.pathname}</div>
      <div data-testid="state">{JSON.stringify(location.state)}</div>
    </>
  );
}

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <MantineProvider env="test">
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/checkout']}>
          {children}
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>
  );
}

function mount() {
  return render(
    <Wrapper>
      <CheckoutPage />
    </Wrapper>,
  );
}

/** Run the quote debounce (300 ms in the hook, 350 ms in the guest driver) out. */
async function settle(ms = 600) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function type(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

const continueButton = () => screen.getByRole('button', { name: /^continue$/i });
const placeButton = () => screen.getByRole('button', { name: /place order/i });

/** Inside Telegram the in-page buttons stand down; the MainButton is the store's override. */
function pressPrimary(label: RegExp, fallback: () => HTMLElement) {
  if (!tg.inTelegram) {
    fireEvent.click(fallback());
    return;
  }
  const action = usePrimaryActionStore.getState().override;
  expect(action?.label).toMatch(label);
  act(() => action!.onClick());
}
const pressContinue = () => pressPrimary(/^continue$/i, continueButton);
const pressPlace = () => pressPrimary(/^place order/i, placeButton);

/** Contact → Address → Shipping → Payment → Review, leaving the Review step on screen. */
async function walkToReview() {
  type('First name', 'Ada');
  type('Surname', 'Lovelace');
  type('Email', 'ada@example.com');
  pressContinue();

  type('Address line 1', '1 Main St');
  type('Town / City', 'London');
  type(/postcode/i, 'SW1A 1AA');
  fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'GB' } });
  await walkToReviewFrom('address');
}

/** From a step that is already filled in: Continue through it, then Shipping → Payment → Review. */
async function walkToReviewFrom(step: 'contact' | 'address') {
  if (step === 'contact') pressContinue();
  pressContinue();
  await settle();

  fireEvent.click(screen.getByRole('radio', { name: /Royal Mail Tracked 24/ }));
  await settle();
  pressContinue();
  await settle();

  fireEvent.click(screen.getByRole('radio', { name: /Stripe/ }));
  pressContinue();
  await settle();

  type('Order notes', 'Leave with neighbour');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  turnstile.minted = [];
  tg.inTelegram = false;
  localStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useCartStore.setState({ lines: [line()], mode: 'server' });
  useSessionStore.setState({ token: null, customer: null, returnTo: null });
  quoteMock.mockResolvedValue(makeQuote());
  guestQuoteMock.mockResolvedValue(makeQuote());
  placeOrderMock.mockResolvedValue({
    reference: 'K7M2QP',
    publicUrl: null,
    status: 'pending',
    total: 84.99,
    payment: { type: 'none' },
  });
  placeGuestOrderMock.mockResolvedValue({
    reference: 'G8N3RQ',
    publicUrl: null,
    status: 'pending',
    total: 84.99,
    payment: { type: 'none' },
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('CheckoutPage — signed in', () => {
  beforeEach(() => {
    state.settings = settings(false);
    useSessionStore.setState({ token: 'sess-1', customer: { id: 5, nickname: 'ada' } });
  });

  it('draws the order summary on a phone only on the review step (the class that exempts it from the phone-width hide)', async () => {
    const { container } = mount();
    const aside = () => container.querySelector('aside')!;
    expect(aside().className).not.toMatch(/asideShown/);
    await walkToReview();
    expect(aside().className).toMatch(/asideShown/);
  });

  it('walks Contact → Review and places the order with the collected details', async () => {
    mount();
    await walkToReview();

    expect(screen.getByRole('heading', { name: 'Review your order' })).toBeInTheDocument();
    fireEvent.click(placeButton());
    await settle();

    expect(cart.sync).toHaveBeenCalled();
    expect(placeOrderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        shippingAddress: {
          firstName: 'Ada',
          surname: 'Lovelace',
          addressLine1: '1 Main St',
          addressLine2: null,
          addressLine3: null,
          city: 'London',
          county: null,
          zip: 'SW1A 1AA',
          country: 'GB',
        },
        email: 'ada@example.com',
        shippingOptionId: 3,
        paymentMethod: 'stripe',
        useStoreCredit: false,
        notes: 'Leave with neighbour',
      }),
    );
    expect(useCartStore.getState().lines).toEqual([]);
    expect(localStorage.getItem('sf-checkout-v1')).toBeNull();
  });

  describe('shippable countries', () => {
    const noDefault = { emailMode: 'required', phoneMode: 'optional', defaultPhoneCountry: null } as const;
    const country = () => screen.getByLabelText('Country') as HTMLSelectElement;
    /** Mounts and moves from Contact to Address. */
    async function toAddress() {
      mount();
      await settle();
      type('First name', 'Ada');
      type('Surname', 'Lovelace');
      type('Email', 'ada@example.com');
      pressContinue();
    }

    it('drops a remembered country the shop no longer delivers to', async () => {
      localStorage.setItem('sf-checkout-v1', JSON.stringify({ ...DEFAULT_FORM, country: 'NO' }));
      state.settings = { ...settings(false), contactModes: noDefault, shipping: { countries: ['GB', 'IE'] } };
      await toAddress();
      expect(country().value).toBe('');
      expect(Array.from(country().options).map((o) => o.value).filter(Boolean).sort()).toEqual(['GB', 'IE']);
    });

    it('a single-country shop has the country chosen', async () => {
      state.settings = { ...settings(false), contactModes: noDefault, shipping: { countries: ['IE'] } };
      await toAddress();
      expect(country().value).toBe('IE');
    });

    it('a list that shrinks under an open checkout clears the country', async () => {
      state.settings = { ...settings(false), shipping: { countries: ['GB', 'IE'] } };
      const view = mount();
      await settle();
      type('First name', 'Ada');
      type('Surname', 'Lovelace');
      type('Email', 'ada@example.com');
      pressContinue();
      fireEvent.change(country(), { target: { value: 'GB' } });
      expect(country().value).toBe('GB');
      state.settings = { ...state.settings, shipping: { countries: ['IE', 'FR'] } };
      view.rerender(<Wrapper><CheckoutPage /></Wrapper>);
      await settle();
      expect(country().value).toBe('');
    });

    it('with no list from the backend every country is offered', async () => {
      await toAddress();
      expect(country().options.length).toBeGreaterThan(100);
    });
  });

  describe('collection points', () => {
    const POINT = {
      id: '12345', carrier: 'inpost', name: 'Tesco Express', street: 'Kirkgate', houseNumber: '14', postalCode: 'LS1 6BY',
      city: 'Leeds', country: 'GB', latitude: null, longitude: null, distance: 300,
    };
    const seedCollection = () => localStorage.setItem('sf-checkout-v1', JSON.stringify({
      ...DEFAULT_FORM, firstName: 'Ada', surname: 'Lovelace', email: 'ada@example.com', country: 'GB',
      deliveryMethod: 'collection', servicePoint: POINT,
    }));
    const withCollection = () => {
      state.settings = { ...settings(false), shipping: { countries: ['GB'], collectionCountries: ['GB'] } };
    };

    it('a collection order sends the point, the point’s address and the shopper’s name', async () => {
      withCollection();
      seedCollection();
      mount();
      await settle();
      type(/^phone$/i, '07801 123456');
      await walkToReviewFrom('contact');
      pressPlace();
      await settle();
      expect(placeOrderMock).toHaveBeenCalledTimes(1);
      expect(placeOrderMock.mock.calls[0]![0].shippingAddress).toEqual({
        firstName: 'Ada', surname: 'Lovelace', addressLine1: 'Kirkgate 14', addressLine2: null, addressLine3: null,
        city: 'Leeds', county: null, zip: 'LS1 6BY', country: 'GB',
        servicePointId: '12345', servicePointCarrier: 'inpost', servicePointName: 'Tesco Express',
      });
      expect(quoteMock.mock.calls.at(-1)![0]).toMatchObject({ deliveryMethod: 'collection', servicePointCarrier: 'inpost' });
    });

    it('collection without a chosen point cannot leave the address step', async () => {
      withCollection();
      localStorage.setItem('sf-checkout-v1', JSON.stringify({ ...DEFAULT_FORM, firstName: 'Ada', surname: 'Lovelace', email: 'ada@example.com', phone: '07801 123456', country: 'GB', deliveryMethod: 'collection' }));
      mount();
      await settle();
      pressContinue(); // Contact → Address
      pressContinue(); // refused
      expect(screen.getByText('Choose a collection point')).toBeTruthy();
    });

    it('collection makes the phone required even when the shop has it optional', async () => {
      withCollection();
      seedCollection();
      mount();
      await settle();
      pressContinue(); // Contact, with no phone
      expect(screen.getByText('Required')).toBeTruthy();
    });

    it('a home order is unchanged: no point fields and no delivery fields on the quote', async () => {
      withCollection();
      mount();
      await settle();
      await walkToReview();
      pressPlace();
      await settle();
      const address = placeOrderMock.mock.calls[0]![0].shippingAddress;
      expect(Object.keys(address)).not.toEqual(expect.arrayContaining(['servicePointId']));
      expect(Object.keys(quoteMock.mock.calls.at(-1)![0])).not.toEqual(expect.arrayContaining(['deliveryMethod', 'servicePointCarrier']));
    });
  });

  describe('hosted checkout', () => {
    const hosted = (reference: string) => ({
      reference,
      publicUrl: null,
      status: 'pending',
      total: 84.99,
      payment: { type: 'checkout_url' as const, paymentId: 1, method: 'stripe', amount: 84.99, url: 'https://pay.example/session/1' },
    });

    it.each([false, true])('lands a signed-in shopper on the account order and does not open the gateway (Telegram: %s)', async (inTelegram) => {
      tg.inTelegram = inTelegram;
      placeOrderMock.mockResolvedValue(hosted('K7 M2'));
      mount();
      await walkToReview();
      pressPlace();
      await settle();

      expect(screen.getByTestId('path')).toHaveTextContent('/account/orders/K7%20M2');
      expect(screen.getByTestId('state')).toHaveTextContent('null');
      expect(tg.openLink).not.toHaveBeenCalled();
    });
  });

  it('sends a signed-in shopper to the account order page after an offline-paid order, and saves nothing to this browser', async () => {
    placeOrderMock.mockResolvedValue({
      reference: 'K7M2QP',
      publicUrl: `${window.location.origin}/order/K7M2QP/key123`,
      status: 'pending',
      total: 84.99,
      payment: {
      type: 'manual' as const, paymentId: 3, method: 'bank', displayName: 'Bank transfer', amount: 84.99, instructions: {},
    },
    });
    mount();
    await walkToReview();
    pressPlace();
    await settle();

    expect(screen.getByTestId('path')).toHaveTextContent('/account/orders/K7M2QP');
    expect(localStorage.getItem('sf-orders-v1')).toBeNull();
  });

  it('holds the shopper on the contact step until the required fields are filled', () => {
    mount();
    fireEvent.click(continueButton());
    expect(screen.getAllByText('Required').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('First name')).toBeInTheDocument();
  });

  // Regression: the form outlives any one quote (it is restored from
  // localStorage, and it survives a country change), so it can name a shipping
  // option the current quote no longer offers. The schema only says "a positive
  // integer"; membership is the quote's business.
  it('blocks a restored shipping option the current quote no longer offers', async () => {
    localStorage.setItem('sf-checkout-v1', persistedForm({ shippingOptionId: 99 }));
    mount();

    fireEvent.click(continueButton()); // contact -> address
    fireEvent.click(continueButton()); // address -> shipping
    await settle();

    fireEvent.click(continueButton());

    expect(screen.getByText(/delivery option is no longer available/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Delivery and discounts' })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('sf-checkout-v1')!).shippingOptionId).toBeNull();
    expect(placeOrderMock).not.toHaveBeenCalled();
  });

  // The same check has to run again at submit time: the quote can change while
  // the shopper is still reading the review.
  it('blocks the submit and returns to Payment when the method drops out of the quote', async () => {
    const credit = { balance: 5, applied: 0, remaining: 5 };
    quoteMock.mockResolvedValue(makeQuote({ storeCredit: credit }));
    localStorage.setItem('sf-checkout-v1', persistedForm());
    mount();

    fireEvent.click(continueButton()); // contact -> address
    fireEvent.click(continueButton()); // address -> shipping
    await settle();
    fireEvent.click(screen.getByRole('radio', { name: /Royal Mail Tracked 24/ }));
    await settle();
    fireEvent.click(continueButton()); // shipping -> payment
    await settle();
    fireEvent.click(screen.getByRole('radio', { name: /Stripe/ }));

    // Toggling store credit queues a re-quote; step off to Review before the
    // debounce fires, so the new quote lands with the shopper already there.
    const paypal = { ...makeQuote().paymentMethods[0]!, method: 'paypal', displayName: 'PayPal' };
    quoteMock.mockResolvedValue(makeQuote({ storeCredit: credit, paymentMethods: [paypal] }));
    fireEvent.click(screen.getByLabelText('Use store credit'));
    fireEvent.click(continueButton()); // payment -> review, still on the old quote
    await settle();
    await settle(0); // the re-quote lands with the shopper already on Review

    // The button stops advertising a figure the moment the selection goes stale.
    expect(placeButton()).toHaveTextContent(/^Place order$/);

    fireEvent.click(placeButton());
    await settle();

    expect(placeOrderMock).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'How you’ll pay' })).toBeInTheDocument();
    expect(screen.getByText(/payment method is no longer available/i)).toBeInTheDocument();
  });

  it('restores a saved usdc choice onto the merged stablecoin option and submits its coin', async () => {
    const usdt = {
      coin: 'usdt', network: 'polygon', coinLabel: 'Stablecoin (USDT/USDC)', coinUnit: 'USDT/USDC', acceptedCoins: ['usdt', 'usdc'], networkLabel: 'Polygon',
      feeType: null, feeValue: null, feeRateText: '', feeLabel: '', fee: 0, chargeTotal: 80,
    };
    const crypto = { ...makeQuote().paymentMethods[0]!, method: 'crypto', displayName: 'Crypto', type: 'crypto' as const, cryptoOptions: [usdt] };
    quoteMock.mockResolvedValue(makeQuote({ paymentMethods: [crypto] }));
    localStorage.setItem('sf-checkout-v1', persistedForm({ paymentMethod: 'crypto', coin: 'usdc', network: 'polygon' }));
    mount();

    fireEvent.click(continueButton()); // contact -> address
    fireEvent.click(continueButton()); // address -> shipping
    await settle();
    fireEvent.click(screen.getByRole('radio', { name: /Royal Mail Tracked 24/ }));
    await settle();
    fireEvent.click(continueButton()); // shipping -> payment
    await settle();
    expect(screen.getByRole('radio', { name: /Stablecoin/ })).toBeChecked();
    fireEvent.click(continueButton()); // payment -> review
    await settle();
    fireEvent.click(placeButton());
    await settle();

    expect(placeOrderMock).toHaveBeenCalledTimes(1);
    expect(placeOrderMock.mock.calls[0]![0]).toMatchObject({ paymentMethod: 'crypto', coin: 'usdt', network: 'polygon' });
  });

  it('re-enables the submit button three seconds after a 409', async () => {
    placeOrderMock.mockRejectedValueOnce(new ApiError(409, 'Checkout already in progress'));
    mount();
    await walkToReview();

    fireEvent.click(placeButton());
    await settle(0);

    expect(placeButton()).toBeDisabled();
    expect(notify.show).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Checkout already in progress' }),
    );

    await settle(3000);
    expect(placeButton()).toBeEnabled();
  });
});

// The delivery options belong to a (country, method, point carrier). While the quote for
// the form's current one has not arrived, the previous quote's list must not be offered
// or accepted, and nothing else on screen blanks.
describe('CheckoutPage — delivery options pending', () => {
  const IRISH = { id: 7, name: 'An Post Tracked', courier: 'An Post', price: 6, freeShipping: false };
  const STILL_PRICING = /still pricing your order/i;
  const radios = () => screen.queryAllByRole('radio', { name: /Royal Mail Tracked 24|An Post Tracked/ });

  beforeEach(() => {
    state.settings = settings(false);
    useSessionStore.setState({ token: 'sess-1', customer: { id: 5, nickname: 'ada' } });
    quoteMock.mockImplementation(async (input) =>
      makeQuote(input.country === 'IE' ? { shippingOptions: [IRISH] } : {}),
    );
  });

  /** On the Delivery step for GB, its options on screen. */
  async function toDelivery() {
    localStorage.setItem('sf-checkout-v1', persistedForm());
    const view = mount();
    pressContinue(); // contact -> address
    pressContinue(); // address -> shipping
    await settle();
    expect(radios()).toHaveLength(1);
    return view;
  }

  /** Back to Address, a new country, forward to Delivery — all before any timer runs. */
  function changeCountryToIreland() {
    fireEvent.click(screen.getByRole('button', { name: /^back$/i }));
    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'IE' } });
    pressContinue();
  }

  it('offers no option and refuses Continue until the new country has been priced', async () => {
    await toDelivery();
    changeCountryToIreland();

    expect(screen.getByRole('heading', { name: 'Delivery and discounts' })).toBeInTheDocument();
    expect(radios()).toHaveLength(0);
    expect(screen.getByText(/pricing/i)).toBeInTheDocument();
    pressContinue();
    expect(screen.getByText(STILL_PRICING)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Delivery and discounts' })).toBeInTheDocument();

    await settle(); // the debounce fires and the request goes out
    await settle(); // and the answer lands
    expect(radios().map((r) => r.closest('label')?.textContent)).toEqual([expect.stringContaining('An Post Tracked')]);
    fireEvent.click(radios()[0]!);
    await settle();
    pressContinue();
    expect(screen.getByRole('heading', { name: 'How you’ll pay' })).toBeInTheDocument();
  });

  it('keeps the options on screen while only the coupon or the chosen option re-quotes', async () => {
    await toDelivery();
    quoteMock.mockImplementation(() => new Promise<Quote>(() => undefined)); // every re-quote hangs

    fireEvent.click(radios()[0]!); // the chosen option itself
    type('Coupon code', 'save10');
    fireEvent.click(screen.getByRole('button', { name: /apply/i }));
    expect(radios()).toHaveLength(1);
    await settle();
    expect(quoteMock.mock.calls.at(-1)![0]).toMatchObject({ couponCode: 'SAVE10', shippingOptionId: 3 });
    expect(radios()).toHaveLength(1);
    pressContinue();
    expect(screen.queryByText(STILL_PRICING)).toBeNull();
    expect(screen.getByRole('heading', { name: 'How you’ll pay' })).toBeInTheDocument();
  });

  it('keeps the options and lets Continue through when only the coupon re-quote fails', async () => {
    await toDelivery();
    fireEvent.click(radios()[0]!);
    await settle();
    await settle();
    quoteMock.mockImplementation(async () => { throw new ApiError(404, 'Coupon not found'); });

    type('Coupon code', 'nope');
    fireEvent.click(screen.getByRole('button', { name: /apply/i }));
    await settle();
    await settle();

    expect(screen.getByText('Unknown code')).toBeInTheDocument();
    expect(radios()).toHaveLength(1);
    pressContinue();
    expect(screen.queryByText(STILL_PRICING)).toBeNull();
    expect(screen.getByRole('heading', { name: 'How you’ll pay' })).toBeInTheDocument();
  });

  it('offers no option and refuses Continue when the new country quote fails', async () => {
    await toDelivery();
    quoteMock.mockImplementation(async () => { throw new ApiError(422, 'We do not deliver there'); });
    changeCountryToIreland();
    await settle();
    await settle();

    expect(radios()).toHaveLength(0);
    pressContinue();
    expect(screen.getByText(STILL_PRICING)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Delivery and discounts' })).toBeInTheDocument();
  });

  it('refuses to place an order whose options went pending, and returns to Delivery', async () => {
    state.settings = { ...settings(false), shipping: { countries: ['GB', 'IE'] } };
    const view = mount();
    await walkToReview();
    expect(screen.getByRole('heading', { name: 'Review your order' })).toBeInTheDocument();

    // The shop's list shrinks to Ireland under the open review: the country follows, un-priced.
    state.settings = { ...state.settings, shipping: { countries: ['IE'] } };
    view.rerender(<Wrapper><CheckoutPage /></Wrapper>);
    fireEvent.click(placeButton());
    await settle(0);

    expect(placeOrderMock).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Delivery and discounts' })).toBeInTheDocument();
    expect(screen.getByText(STILL_PRICING)).toBeInTheDocument();
  });
});

describe('CheckoutPage — guest', () => {
  beforeEach(() => {
    state.settings = settings(true);
    useCartStore.setState({ lines: [line()], mode: 'local' });
  });

  // Guest checkout is two switches: the feature flag and a Turnstile site key.
  // With the flag on and no key the widget can never mount, so the form would
  // sit on a token that never comes — and the backend 503s those routes anyway.
  it('offers sign-in instead of the form when guest checkout has no site key', () => {
    state.settings = { ...settings(true), turnstile: null };
    mount();

    expect(screen.getByText(/guest checkout isn't available right now/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute(
      'href',
      '/login?returnTo=%2Fcheckout',
    );
    expect(screen.queryByLabelText('First name')).toBeNull();
    expect(screen.queryByTestId('turnstile')).toBeNull();
  });

  it('quotes and places the order with a fresh Turnstile token each time', async () => {
    mount();
    expect(screen.getByTestId('turnstile')).toBeInTheDocument();

    await walkToReview();

    // Country, then shipping option: two quotes, and neither may reuse a token.
    expect(guestQuoteMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    const quoteTokens = guestQuoteMock.mock.calls.map((c) => c[0].turnstileToken);
    expect(new Set(quoteTokens).size).toBe(quoteTokens.length);

    fireEvent.click(placeButton());
    await settle();

    expect(placeGuestOrderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        turnstileToken: expect.stringMatching(/^tok-\d+$/) as unknown as string,
        items: [{ productId: 12, quantity: 2 }],
        email: 'ada@example.com',
        shippingOptionId: 3,
        paymentMethod: 'stripe',
      }),
    );
    const submitToken = placeGuestOrderMock.mock.calls[0]![0].turnstileToken;
    expect(quoteTokens).not.toContain(submitToken);
  });
  it('Try again on an unavailable payment step asks for the quote again, with a fresh token, though no input changed', async () => {
    guestQuoteMock.mockResolvedValue(makeQuote({ paymentMethods: [], paymentMethodsUnavailable: 'partner_unreachable' }));
    mount();
    type('First name', 'Ada');
    type('Surname', 'Lovelace');
    type('Email', 'ada@example.com');
    pressContinue();
    type('Address line 1', '1 Main St');
    type('Town / City', 'London');
    type(/postcode/i, 'SW1A 1AA');
    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'GB' } });
    pressContinue();
    await settle();
    fireEvent.click(screen.getByRole('radio', { name: /Royal Mail Tracked 24/ }));
    await settle();
    pressContinue();
    await settle();
    expect(screen.getByText(/couldn.t reach the payment service/i)).toBeInTheDocument();

    const before = guestQuoteMock.mock.calls.length;
    guestQuoteMock.mockResolvedValue(makeQuote());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(guestQuoteMock.mock.calls.length).toBe(before + 1);
    const tokens = guestQuoteMock.mock.calls.map((c) => c[0].turnstileToken);
    expect(new Set(tokens).size).toBe(tokens.length);
    expect(screen.getByRole('radio', { name: /Stripe/ })).toBeInTheDocument();
  });

  it('sends a guest to the order-placed screen after an offline-paid order, and saves nothing to this browser', async () => {
    placeGuestOrderMock.mockResolvedValue({
      reference: 'G8N3RQ',
      publicUrl: `${window.location.origin}/order/G8N3RQ/key456`,
      status: 'pending',
      total: 84.99,
      payment: {
      type: 'manual' as const, paymentId: 3, method: 'bank', displayName: 'Bank transfer', amount: 84.99, instructions: {},
    },
    });
    mount();
    await walkToReview();
    pressPlace();
    await settle();

    expect(screen.getByTestId('path')).toHaveTextContent(/^\/order-placed$/);
    expect(localStorage.getItem('sf-orders-v1')).toBeNull();
  });
  describe('hosted checkout for a guest', () => {
    const hosted = (extra: object = {}) => ({
      reference: 'G8N3RQ',
      publicUrl: `${window.location.origin}/order/G8N3RQ/key456`,
      status: 'pending',
      total: 84.99,
      payment: { type: 'checkout_url' as const, paymentId: 2, method: 'stripe', amount: 84.99, url: 'https://pay.example/session/2' },
      ...extra,
    });

    it.each([false, true])('without a session: order-placed with the address in state, not the URL, and no gateway opened (Telegram: %s)', async (inTelegram) => {
      tg.inTelegram = inTelegram;
      placeGuestOrderMock.mockResolvedValue(hosted());
      mount();
      await walkToReview();
      pressPlace();
      await settle();

      expect(screen.getByTestId('path')).toHaveTextContent(/^\/order-placed$/);
      expect(screen.getByTestId('state')).toHaveTextContent(JSON.stringify({ checkoutUrl: 'https://pay.example/session/2' }));
      expect(tg.openLink).not.toHaveBeenCalled();
      expect(useSessionStore.getState().token).toBeNull();
    });

    it('with a session (a brand-new customer): signs them in and lands on their account order page', async () => {
      placeGuestOrderMock.mockResolvedValue(hosted({ session: { token: 'new-token', customer: { id: 77, nickname: null } } }));
      mount();
      await walkToReview();
      pressPlace();
      await settle();

      expect(useSessionStore.getState()).toMatchObject({ token: 'new-token', customer: { id: 77, nickname: null } });
      expect(screen.getByTestId('path')).toHaveTextContent('/account/orders/G8N3RQ');
      expect(screen.getByTestId('state')).toHaveTextContent('null');
      // The order emptied the cart; signing in neither refills it nor merges anything.
      expect(useCartStore.getState().lines).toEqual([]);
      expect(useCartStore.getState().mode).toBe('server');
    });

    it('with a session and an offline method: the account order page too, not the guest screen', async () => {
      placeGuestOrderMock.mockResolvedValue({
        reference: 'G8N3RQ', publicUrl: null, status: 'pending', total: 84.99,
        payment: { type: 'manual', paymentId: 3, method: 'bank', displayName: 'Bank transfer', amount: 84.99, instructions: {} },
        session: { token: 'new-token', customer: { id: 77, nickname: null } },
      });
      mount();
      await walkToReview();
      pressPlace();
      await settle();

      expect(screen.getByTestId('path')).toHaveTextContent('/account/orders/G8N3RQ');
    });

    it('asks for no signed-in quote once the session appears under the placed order', async () => {
      placeGuestOrderMock.mockResolvedValue(hosted({ session: { token: 'new-token', customer: { id: 77, nickname: null } } }));
      mount();
      await walkToReview();
      const before = quoteMock.mock.calls.length;
      pressPlace();
      await settle();

      expect(quoteMock.mock.calls.length).toBe(before);
    });
  });
});

describe('CheckoutPage — Back', () => {
  beforeEach(() => {
    state.settings = settings(false);
    useSessionStore.setState({ token: 'sess-1', customer: { id: 5, nickname: 'ada' } });
    localStorage.setItem('sf-checkout-v1', persistedForm());
    useBackActionStore.setState({ override: null });
  });

  afterEach(() => useBackActionStore.setState({ override: null }));

  it('inside Telegram there is no in-page Back on any step, and Telegram Back steps to the previous step', async () => {
    tg.inTelegram = true;
    mount();
    await settle();
    expect(screen.getByLabelText('First name')).toBeInTheDocument();
    // First step: nothing is claimed, so Back leaves the checkout as before.
    expect(useBackActionStore.getState().override).toBeNull();
    expect(screen.queryByRole('button', { name: /^back$/i })).toBeNull();

    pressContinue();
    await settle();
    expect(screen.getByRole('heading', { name: 'Delivery address' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^back$/i })).toBeNull();

    const claimed = useBackActionStore.getState().override;
    expect(claimed).toBeTypeOf('function');
    act(() => claimed!());
    expect(screen.getByLabelText('First name')).toBeInTheDocument();
    expect(useBackActionStore.getState().override).toBeNull();
    expect(screen.getByTestId('path')).toHaveTextContent('/checkout');
  });

  it('leaves no sticky strip behind inside Telegram, on the first step or after it', async () => {
    tg.inTelegram = true;
    const { container } = mount();
    await settle();
    expect(container.querySelector('[class*="nav"]')).toBeNull();
    pressContinue();
    await settle();
    expect(container.querySelector('[class*="nav"]')).toBeNull();
  });

  it('in a browser the in-page Back and Continue stay, and nothing is claimed', async () => {
    mount();
    await settle();
    expect(screen.queryByRole('button', { name: /^back$/i })).toBeNull();
    fireEvent.click(continueButton());
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^back$/i }));
    expect(screen.getByLabelText('First name')).toBeInTheDocument();
    expect(useBackActionStore.getState().override).toBeNull();
  });

  it('Telegram Back does nothing while the order is being placed', async () => {
    tg.inTelegram = true;
    let release!: () => void;
    placeOrderMock.mockImplementation(() => new Promise((resolve) => { release = () => resolve({ reference: 'K7M2QP', publicUrl: null, status: 'pending', total: 1, payment: { type: 'none' } }); }));
    mount();
    await walkToReviewFrom('contact');
    pressPlace();
    await settle(0);
    expect(usePrimaryActionStore.getState().override?.busy).toBe(true);
    act(() => useBackActionStore.getState().override!());
    expect(screen.getByRole('heading', { name: 'Review your order' })).toBeInTheDocument();
    await act(async () => { release(); });
  });
});

// Web referrals: a stored link or a typed code rides along on the order, never on a quote.
describe('CheckoutPage — referral code', () => {
  const REFERRAL = /^referral code$/i;
  const saved = () => localStorage.setItem('sf-referral-v1', JSON.stringify({ code: 'LINKCODE1', savedAt: Date.now() }));

  /** A restored, complete form: Contact, Address, then the Shipping step where the coupon lives. */
  async function toShipping() {
    localStorage.setItem('sf-checkout-v1', persistedForm());
    mount();
    fireEvent.click(continueButton());
    fireEvent.click(continueButton());
    await settle();
  }
  async function placeFromShipping() {
    fireEvent.click(screen.getByRole('radio', { name: /Royal Mail Tracked 24/ }));
    await settle();
    pressContinue();
    await settle();
    fireEvent.click(screen.getByRole('radio', { name: /Stripe/ }));
    pressContinue();
    await settle();
    fireEvent.click(placeButton());
    await settle();
  }

  describe('guest', () => {
    beforeEach(() => {
      state.settings = settings(true);
      useCartStore.setState({ lines: [line()], mode: 'local' });
    });

    it('shows the field directly under the coupon field when nothing is stored', async () => {
      await toShipping();
      const coupon = screen.getByLabelText('Coupon code');
      const field = screen.getByLabelText(REFERRAL);
      expect(coupon.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(field).toHaveAttribute('maxlength', '32');
      expect(field).toHaveAttribute('autocapitalize', 'characters');
      expect(field).toHaveAttribute('autocomplete', 'off');
      expect(screen.getByText(/if a friend referred you, enter their code/i)).toBeInTheDocument();
    });

    it('hides the field while a link is remembered, sends that code, then forgets it', async () => {
      saved();
      await toShipping();
      expect(screen.queryByLabelText(REFERRAL)).toBeNull();
      await placeFromShipping();
      expect(placeGuestOrderMock.mock.calls[0]![0].referralCode).toBe('LINKCODE1');
      expect(localStorage.getItem('sf-referral-v1')).toBeNull();
    });

    it('sends a typed code trimmed and uppercased', async () => {
      await toShipping();
      type(REFERRAL, '  ab12cd34 ');
      await placeFromShipping();
      expect(placeGuestOrderMock.mock.calls[0]![0].referralCode).toBe('AB12CD34');
    });

    it('omits referralCode when nothing was stored or typed', async () => {
      await toShipping();
      await placeFromShipping();
      expect(placeGuestOrderMock).toHaveBeenCalledTimes(1);
      expect(placeGuestOrderMock.mock.calls[0]![0].referralCode).toBeUndefined();
    });

    it('never puts a referral code on a quote', async () => {
      saved();
      await toShipping();
      type('Coupon code', 'save10');
      const all = [...guestQuoteMock.mock.calls, ...quoteMock.mock.calls].map((c) => c[0]);
      expect(all.length).toBeGreaterThan(0);
      for (const input of all) expect(input).not.toHaveProperty('referralCode');
    });

    it('keeps the remembered code when the order fails', async () => {
      saved();
      placeGuestOrderMock.mockRejectedValue(new ApiError(500, 'boom'));
      await toShipping();
      await placeFromShipping();
      expect(placeGuestOrderMock).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('sf-referral-v1')).not.toBeNull();
    });
  });

  describe('signed in', () => {
    beforeEach(() => {
      state.settings = settings(false);
      useSessionStore.setState({ token: 'sess-1', customer: { id: 5, nickname: 'ada' } });
    });

    it('never shows the field', async () => {
      await toShipping();
      expect(screen.queryByLabelText(REFERRAL)).toBeNull();
    });

    it('sends a remembered code and forgets it afterwards', async () => {
      saved();
      await toShipping();
      await placeFromShipping();
      expect(placeOrderMock.mock.calls[0]![0].referralCode).toBe('LINKCODE1');
      expect(localStorage.getItem('sf-referral-v1')).toBeNull();
    });

    it('omits referralCode with nothing remembered', async () => {
      await toShipping();
      await placeFromShipping();
      expect(placeOrderMock.mock.calls[0]![0].referralCode).toBeUndefined();
    });
  });
});

// Shipping follows the selected warehouse: the country list, the delivery mode and the methods on offer.
describe('CheckoutPage — warehouse shipping', () => {
  const NORTH = { id: 2, name: 'North warehouse', country: null, isDefault: false, shipping: { countries: ['IE', 'FR'], collectionCountries: [] } };
  const SOLO = { id: 3, name: 'Solo warehouse', country: null, isDefault: false, shipping: { countries: ['IE'], collectionCountries: [] } };
  const MAIN = { id: 1, name: 'Main', country: null, isDefault: true, shipping: { countries: ['GB', 'IE'], collectionCountries: ['GB'] } };
  const POINT = {
    id: '12345', carrier: 'inpost', name: 'Tesco Express', street: 'Kirkgate', houseNumber: '14', postalCode: 'LS1 6BY',
    city: 'Leeds', country: 'GB', latitude: null, longitude: null, distance: 300,
  };

  const choose = (warehouseId: number | null, enabled = true, list = [MAIN, NORTH, SOLO]) =>
    act(() => useWarehouseStore.setState({ warehouseId, ctx: { enabled, list, failed: false, groups: null, carried: null } }));
  const country = () => screen.getByLabelText('Country') as HTMLSelectElement;
  const offered = () => Array.from(country().options).map((o) => o.value).filter(Boolean).sort();
  const toAddress = async () => {
    mount();
    await settle();
    pressContinue(); // a restored, complete contact step
    await settle(0);
  };
  const complete = { firstName: 'Ada', surname: 'Lovelace', email: 'ada@example.com' };
  const WAREHOUSE_METHODS: Record<number, Array<{ id: number; name: string; courier: string; price: number; freeShipping: boolean }>> = {
    0: [{ id: 3, name: 'Royal Mail Tracked 24', courier: 'Royal Mail', price: 4.99, freeShipping: false }],
    2: [{ id: 8, name: 'North Standard', courier: 'North Post', price: 5, freeShipping: false }],
    3: [{ id: 8, name: 'North Standard', courier: 'North Post', price: 5, freeShipping: false }],
  };

  beforeEach(() => {
    resetWarehouseStore();
    state.settings = { ...settings(false), shipping: { countries: ['GB', 'IE'], collectionCountries: ['GB'] } };
    useSessionStore.setState({ token: 'sess-1', customer: { id: 5, nickname: 'ada' } });
    // Like the backend: a method outside the active warehouse's own list is refused (422), never silently accepted.
    quoteMock.mockImplementation(async (input) => {
      const list = WAREHOUSE_METHODS[currentWarehouseId() ?? 0] ?? WAREHOUSE_METHODS[0]!;
      if (input.shippingOptionId !== undefined && !list.some((o) => o.id === input.shippingOptionId)) {
        throw new ApiError(422, 'The selected shipping option is not available for this order');
      }
      return makeQuote({ shippingOptions: list });
    });
  });
  afterEach(() => resetWarehouseStore());

  it('lists the selected warehouse\'s countries, not the shop\'s', async () => {
    localStorage.setItem('sf-checkout-v1', JSON.stringify({ ...DEFAULT_FORM, ...complete, country: '' }));
    choose(2);
    await toAddress();
    expect(offered()).toEqual(['FR', 'IE']);
  });

  it('a switch to a warehouse that does not serve the chosen country clears it', async () => {
    localStorage.setItem('sf-checkout-v1', JSON.stringify({ ...DEFAULT_FORM, ...complete, country: 'GB' }));
    choose(null);
    await toAddress();
    expect(country().value).toBe('GB');
    choose(2);
    await settle();
    expect(country().value).toBe('');
    expect(offered()).toEqual(['FR', 'IE']);
  });

  it('a warehouse that serves one country has it chosen', async () => {
    localStorage.setItem('sf-checkout-v1', JSON.stringify({ ...DEFAULT_FORM, ...complete, country: 'GB' }));
    choose(null);
    await toAddress();
    choose(3);
    await settle();
    expect(country().value).toBe('IE');
  });

  it('a switch back to the shop\'s own warehouse offers the shop\'s countries again', async () => {
    localStorage.setItem('sf-checkout-v1', JSON.stringify({ ...DEFAULT_FORM, ...complete, country: '' }));
    choose(2);
    await toAddress();
    choose(null);
    await settle();
    expect(offered()).toEqual(['GB', 'IE']);
  });

  it('leaves collection mode when the new warehouse has no collection countries', async () => {
    localStorage.setItem('sf-checkout-v1', JSON.stringify({ ...DEFAULT_FORM, ...complete, phone: '07801 123456', country: 'IE', deliveryMethod: 'collection', servicePoint: { ...POINT, country: 'IE' } }));
    state.settings = { ...settings(false), shipping: { countries: ['GB', 'IE'], collectionCountries: ['GB', 'IE'] } };
    choose(null);
    mount();
    await settle();
    expect(quoteMock.mock.calls.at(-1)![0]).toMatchObject({ deliveryMethod: 'collection' });
    choose(2);
    await settle();
    expect(Object.keys(quoteMock.mock.calls.at(-1)![0])).not.toContain('deliveryMethod');
    expect(JSON.parse(localStorage.getItem('sf-checkout-v1')!)).toMatchObject({ deliveryMethod: 'home' });
  });

  describe('a warehouse that ships nowhere', () => {
    const NOWHERE = { id: 9, name: 'Nowhere warehouse', country: null, isDefault: false, shipping: { countries: [], collectionCountries: [] } };
    const MESSAGE = /We can.t ship to that country yet/;
    beforeEach(() => {
      localStorage.setItem('sf-checkout-v1', JSON.stringify({ ...DEFAULT_FORM, ...complete, country: 'GB' }));
    });

    it('lists no country, says so before the form is filled in, and keeps Continue on the address step', async () => {
      choose(9, true, [MAIN, NORTH, SOLO, NOWHERE]);
      await toAddress();
      expect(offered()).toEqual([]);
      expect(country().value).toBe('');
      expect(screen.getByText(MESSAGE)).toBeInTheDocument();
      pressContinue();
      await settle();
      expect(screen.getByLabelText('Country')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /Delivery and discounts/ })).toBeNull();
    });

    it('a shop whose own list is empty (unknown) still lists every country and shows no message', async () => {
      state.settings = { ...settings(false), shipping: { countries: [], collectionCountries: [] } };
      choose(null);
      await toAddress();
      expect(offered().length).toBeGreaterThan(100);
      expect(screen.queryByText(MESSAGE)).toBeNull();
    });

    it('is inert while the warehouse feature is off', async () => {
      choose(9, false, [MAIN, NORTH, SOLO, NOWHERE]);
      await toAddress();
      expect(offered()).toEqual(['GB', 'IE']);
      expect(screen.queryByText(MESSAGE)).toBeNull();
    });
  });

  it('ignores the warehouse\'s lists while the warehouse feature is off', async () => {
    localStorage.setItem('sf-checkout-v1', JSON.stringify({ ...DEFAULT_FORM, ...complete, country: '' }));
    choose(2, false);
    await toAddress();
    expect(offered()).toEqual(['GB', 'IE']);
  });

  it('a method the new warehouse does not offer is dropped, and the shopper must choose again', async () => {
    localStorage.setItem('sf-checkout-v1', persistedForm({ country: 'IE', zip: 'D02 X285', shippingOptionId: 3 }));
    choose(null);
    mount();
    await settle();
    // The shop's quote offers method 3; the north warehouse's offers a different method, 8 (WAREHOUSE_METHODS).
    choose(2);
    await settle();
    pressContinue(); // contact -> address
    pressContinue(); // address -> shipping
    await settle();
    expect(screen.getByRole('radio', { name: /North Standard/ })).not.toBeChecked();
    expect(screen.queryByRole('radio', { name: /Royal Mail Tracked 24/ })).toBeNull();
    pressContinue();
    expect(screen.getByText('Choose a shipping method')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('sf-checkout-v1')!).shippingOptionId).toBeNull();
  });
});

// A warehouse only accepts a method of its own list, as the backend does (422); the stale id of another warehouse is the trap.
describe('CheckoutPage — a method chosen at another warehouse', () => {
  const OTHER = { id: 4, name: 'North warehouse', country: null, isDefault: false, shipping: { countries: ['GB', 'IE'], collectionCountries: [] } };
  const SHOP = { id: 1, name: 'Main', country: null, isDefault: true, shipping: { countries: ['GB', 'IE'], collectionCountries: [] } };
  const LISTS: Record<number, Array<{ id: number; name: string; courier: string; price: number; freeShipping: boolean }>> = {
    0: [{ id: 3, name: 'Royal Mail Tracked 24', courier: 'Royal Mail', price: 4.99, freeShipping: false }],
    4: [{ id: 8, name: 'North Standard', courier: 'North Post', price: 5, freeShipping: false }],
  };
  const choose = (warehouseId: number | null) =>
    act(() => useWarehouseStore.setState({ warehouseId, ctx: { enabled: true, list: [SHOP, OTHER], failed: false, groups: null, carried: null } }));

  beforeEach(() => {
    resetWarehouseStore();
    state.settings = { ...settings(false), shipping: { countries: ['GB', 'IE'], collectionCountries: [] } };
    useSessionStore.setState({ token: 'sess-1', customer: { id: 5, nickname: 'ada' } });
    quoteMock.mockImplementation(async (input) => {
      const list = LISTS[currentWarehouseId() ?? 0]!;
      if (input.shippingOptionId !== undefined && !list.some((o) => o.id === input.shippingOptionId)) {
        throw new ApiError(422, 'The selected shipping option is not available for this order');
      }
      return makeQuote({ shippingOptions: list });
    });
  });
  afterEach(() => resetWarehouseStore());

  it('a switch to a warehouse that serves the same country sends no stale method and shows its list', async () => {
    localStorage.setItem('sf-checkout-v1', persistedForm({ country: 'IE', zip: 'D02 X285', shippingOptionId: 3 }));
    choose(null);
    mount();
    await settle();
    expect(quoteMock.mock.calls.at(-1)![0]).toMatchObject({ shippingOptionId: 3 });
    choose(4);
    await settle();
    expect(quoteMock.mock.calls.at(-1)![0].shippingOptionId).toBeUndefined();
    pressContinue(); // contact -> address
    pressContinue(); // address -> shipping
    await settle();
    expect(screen.getByRole('radio', { name: /North Standard/ })).not.toBeChecked();
    expect(screen.queryByRole('radio', { name: /Royal Mail Tracked 24/ })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /North Standard/ }));
    await settle();
    pressContinue();
    await settle();
    expect(screen.getByRole('heading', { name: /How you.ll pay/ })).toBeInTheDocument();
  });

  it('a method chosen for another warehouse before this page opened is not sent', async () => {
    localStorage.setItem('sf-checkout-v1', persistedForm({ country: 'IE', zip: 'D02 X285', shippingOptionId: 3 }));
    choose(4); // switched on the shop front while checkout was closed
    mount();
    await settle();
    expect(quoteMock.mock.calls.every(([input]) => input.shippingOptionId === undefined)).toBe(true);
    pressContinue();
    pressContinue();
    await settle();
    expect(screen.getByRole('radio', { name: /North Standard/ })).toBeInTheDocument();
  });

  it('keeps the method across a reload at the same warehouse', async () => {
    localStorage.setItem('sf-checkout-v1', persistedForm({ country: 'IE', zip: 'D02 X285', shippingOptionId: 8, shippingWarehouse: 4 }));
    choose(4);
    mount();
    await settle();
    expect(quoteMock.mock.calls.at(-1)![0]).toMatchObject({ shippingOptionId: 8 });
  });
});
