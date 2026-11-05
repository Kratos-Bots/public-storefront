import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { StorefrontSettings } from '@/types/settings.ts';

const state = vi.hoisted(() => ({
  settings: { brand: { links: { whatsapp: null, telegram: null } }, features: { accounts: true } } as unknown as StorefrontSettings,
}));
vi.mock('@/app/settings.ts', () => ({ useSettings: () => state.settings }));

const tg = vi.hoisted(() => ({ inTelegram: false, openLink: vi.fn() }));
vi.mock('@/lib/telegram-webapp.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/telegram-webapp.ts')>()),
  isTelegramWebApp: () => tg.inTelegram,
  openExternalLink: (url: string) => tg.openLink(url),
}));

import { useSessionStore } from '@/stores/session.ts';
import { useCartStore } from '@/stores/cart.ts';
import { persistForm, DEFAULT_FORM } from '@/features/checkout/form-state.ts';
import { PaymentSuccessPage } from '@/features/payment-redirect/PaymentSuccessPage.tsx';
import { PaymentCancelPage } from '@/features/payment-redirect/PaymentCancelPage.tsx';
import { OrderPlacedPage } from '@/features/payment-redirect/OrderPlacedPage.tsx';

function settings(links: { whatsapp: string | null; telegram: string | null }, accounts = true): StorefrontSettings {
  return { brand: { links }, features: { accounts } } as unknown as StorefrontSettings;
}

const signIn = () => useSessionStore.setState({ token: 't', customer: { id: 1, nickname: null } });
const signOut = () => useSessionStore.setState({ token: null, customer: null });
const features = ({ accounts }: { accounts: boolean }) => { state.settings = settings({ whatsapp: null, telegram: null }, accounts); };

const SIGN_IN = '/login?returnTo=%2Faccount%2Forders%2FREF3';
const signInLink = () => screen.queryByRole('link', { name: 'Sign in to view your order' });

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  localStorage.clear();
  signOut();
  state.settings = settings({ whatsapp: null, telegram: null });
  tg.inTelegram = false;
  tg.openLink.mockClear();
});

afterEach(() => {
  cleanup();
});

type Entry = string | { pathname: string; search: string; state: unknown };

function Wrapper({ children, entry }: { children: ReactNode; entry: Entry }) {
  return (
    <QueryClientProvider client={client}>
      <MantineProvider env="test">
        <MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter>
      </MantineProvider>
    </QueryClientProvider>
  );
}

function OrderStub() {
  return <p>order page {useParams().ref}</p>;
}

function mountSuccess(entry: string) {
  return render(
    <Wrapper entry={entry}>
      <Routes>
        <Route path="/payment/success" element={<PaymentSuccessPage />} />
        <Route path="/account/orders/:ref" element={<OrderStub />} />
      </Routes>
    </Wrapper>,
  );
}

function mountCancel(entry: string) {
  return render(
    <Wrapper entry={entry}>
      <PaymentCancelPage />
    </Wrapper>,
  );
}

function mountOrderPlaced(entry: Entry) {
  return render(
    <Wrapper entry={entry}>
      <OrderPlacedPage />
    </Wrapper>,
  );
}

describe('PaymentSuccessPage', () => {
  it('shows "order reference missing" when ?order is absent', () => {
    mountSuccess('/payment/success');
    expect(screen.getByText(/order reference missing/i)).toBeInTheDocument();
  });

  it('clears the cart and persisted checkout form on mount', () => {
    useCartStore.setState({
      lines: [{ productId: 1, displayName: 'Widget', sku: 'W1', unitPrice: 5, basePrice: 5, pricingTiers: [], quantity: 1, isPreorder: false, excludedFromFreeShipping: false, imageProductId: null }],
      mode: 'local',
    });
    persistForm({ ...DEFAULT_FORM, firstName: 'Ada' });
    expect(localStorage.getItem('sf-checkout-v1')).not.toBeNull();

    mountSuccess('/payment/success?order=REF1');

    expect(useCartStore.getState().lines).toEqual([]);
    expect(localStorage.getItem('sf-checkout-v1')).toBeNull();
  });

  it('redirects a signed-in customer to their order page', () => {
    signIn();
    mountSuccess('/payment/success?order=REF1');
    expect(screen.getByText('order page REF1')).toBeInTheDocument();
  });

  it('redirects on the first commit when the session was already in storage, so the sign-in link is never drawn', async () => {
    // A fresh module graph, so the session store hydrates from storage the way it does on a full page load from the processor.
    localStorage.setItem('sf-session-v1', JSON.stringify({ state: { token: 't', customer: { id: 1, nickname: null } }, version: 0 }));
    vi.resetModules();
    const [react, rtl, mantine, router, query, { PaymentSuccessPage: FreshPage }] = await Promise.all([
      import('react'),
      import('@testing-library/react'),
      import('@mantine/core'),
      import('react-router'),
      import('@tanstack/react-query'),
      import('@/features/payment-redirect/PaymentSuccessPage.tsx'),
    ]);
    // Cleaned up even when an assertion fails, so a failure here cannot leave a mounted tree behind for the next test.
    try {
      const { createElement: h, useLayoutEffect } = react;
      const snapshots: boolean[] = [];
      const Probe = () => {
        useLayoutEffect(() => {
          snapshots.push(rtl.screen.queryByRole('link', { name: 'Sign in to view your order' }) !== null);
        });
        return null;
      };
      const Stub = () => h('p', null, `order page ${router.useParams().ref}`);
      rtl.render(
        h(query.QueryClientProvider, { client: new query.QueryClient() },
          h(mantine.MantineProvider, { env: 'test' },
            h(router.MemoryRouter, { initialEntries: ['/payment/success?order=REF1'] },
              h(Probe),
              h(router.Routes, null,
                h(router.Route, { path: '/payment/success', element: h(FreshPage) }),
                h(router.Route, { path: '/account/orders/:ref', element: h(Stub) }))))),
      );
      expect(snapshots.length).toBeGreaterThan(0);
      expect(snapshots.every((seen) => !seen)).toBe(true);
      expect(rtl.screen.getByText('order page REF1')).toBeInTheDocument();
      expect(rtl.screen.queryByRole('link', { name: 'Sign in to view your order' })).toBeNull();
    } finally {
      rtl.cleanup();
    }
  });

  it('renders a "thanks, being confirmed" screen with the copyable reference when signed out', () => {
    mountSuccess('/payment/success?order=REF2');
    expect(screen.getByText(/thanks/i)).toBeInTheDocument();
    expect(screen.getByText(/being confirmed/i)).toBeInTheDocument();
    expect(screen.getByText('REF2')).toBeInTheDocument();
  });

  it('prefills the chat link with a neutral check-in, not a request to pay', () => {
    state.settings = settings({ whatsapp: 'https://wa.me/447700900000', telegram: null });
    mountSuccess('/payment/success?order=REF2');

    const wa = screen.getByRole('link', { name: /whatsapp/i });
    const href = wa.getAttribute('href') ?? '';
    expect(href).toContain('REF2');
    expect(href).toContain('checking+in');
    expect(href).not.toContain('like+to+pay');
  });
});

describe('the cancel page actions in the editor', () => {
  it('follow the preview data, not the editor session: a signed-out preview shows the sign-in link', async () => {
    signIn();
    const [{ PaymentFamily }, { PAYMENT_VIEWS }] = await Promise.all([
      import('@/builder/family-payment.ts'),
      import('@/features/payment-redirect/payment-parts.tsx'),
    ]);
    const Actions = PAYMENT_VIEWS.PaymentActions!;
    const data = { kind: 'cancel' as const, orderRef: 'REF3', signIn: SIGN_IN, warning: false, whatsapp: null, telegram: null };
    render(
      <QueryClientProvider client={client}>
        <MantineProvider env="test">
          <MemoryRouter>
            <PaymentFamily.Provider value={{ data, views: PAYMENT_VIEWS }}><Actions props={{}} /></PaymentFamily.Provider>
          </MemoryRouter>
        </MantineProvider>
      </QueryClientProvider>,
    );
    expect(signInLink()?.getAttribute('href')).toBe(SIGN_IN);
    expect(screen.queryByRole('link', { name: 'Return to your order' })).toBeNull();
  });
});

describe('PaymentSuccessPage sign-in prompt', () => {
  it('signed out, accounts on: thanks, plus the way to the order', () => {
    features({ accounts: true });
    mountSuccess('/payment/success?order=REF3');
    expect(signInLink()?.getAttribute('href')).toBe(SIGN_IN);
  });

  it('signed out, accounts off: no sign-in link', () => {
    features({ accounts: false });
    mountSuccess('/payment/success?order=REF3');
    expect(signInLink()).toBeNull();
  });
});

describe('PaymentCancelPage', () => {
  it('shows "payment cancelled" and "no charge taken"', () => {
    mountCancel('/payment/cancel?order=REF3');
    expect(screen.getByText(/payment cancelled/i)).toBeInTheDocument();
    expect(screen.getByText(/no charge taken/i)).toBeInTheDocument();
    expect(screen.getByText('REF3')).toBeInTheDocument();
  });

  it('signed in: "Return to your order" goes to the account order page', () => {
    signIn();
    mountCancel('/payment/cancel?order=REF3');
    expect(screen.getByRole('link', { name: 'Return to your order' })).toHaveAttribute('href', '/account/orders/REF3');
    expect(screen.queryByRole('link', { name: /back to shop/i })).toBeNull();
  });

  it('signed out, accounts on: the sign-in link; accounts off: Back to shop', () => {
    features({ accounts: true });
    const a = mountCancel('/payment/cancel?order=REF3');
    expect(signInLink()?.getAttribute('href')).toBe(SIGN_IN);
    expect(screen.queryByRole('link', { name: /back to shop/i })).toBeNull();
    a.unmount();
    features({ accounts: false });
    mountCancel('/payment/cancel?order=REF3');
    expect(screen.getByRole('link', { name: 'Back to shop' })).toHaveAttribute('href', '/');
    expect(signInLink()).toBeNull();
  });
});

describe('OrderPlacedPage', () => {
  it('clears the cart and persisted checkout form on mount', () => {
    useCartStore.setState({
      lines: [{ productId: 1, displayName: 'Widget', sku: 'W1', unitPrice: 5, basePrice: 5, pricingTiers: [], quantity: 1, isPreorder: false, excludedFromFreeShipping: false, imageProductId: null }],
      mode: 'local',
    });
    persistForm({ ...DEFAULT_FORM, firstName: 'Ada' });

    mountOrderPlaced('/order-placed?order=REF5');

    expect(useCartStore.getState().lines).toEqual([]);
    expect(localStorage.getItem('sf-checkout-v1')).toBeNull();
  });

  it('shows "order placed" with the copyable reference', () => {
    mountOrderPlaced('/order-placed?order=REF5');
    expect(screen.getByText(/order placed/i)).toBeInTheDocument();
    expect(screen.getByText('REF5')).toBeInTheDocument();
  });

  it('shows the payment-setup warning when warning=1', () => {
    mountOrderPlaced('/order-placed?order=REF5&warning=1');
    expect(screen.getByText(/couldn.t set up online payment/i)).toBeInTheDocument();
  });

  it('does not show the warning when warning is absent', () => {
    mountOrderPlaced('/order-placed?order=REF5');
    expect(screen.queryByText(/couldn.t set up online payment/i)).toBeNull();
  });

  it('renders WhatsApp/Telegram buttons prefilled with the order chat message', () => {
    state.settings = settings({ whatsapp: 'https://wa.me/447700900000', telegram: 'https://t.me/shopbot' });
    mountOrderPlaced('/order-placed?order=REF6');

    const wa = screen.getByRole('link', { name: /whatsapp/i });
    expect(wa).toHaveAttribute('href', expect.stringContaining('wa.me/447700900000'));
    expect(wa.getAttribute('href')).toContain('REF6');

    const tg = screen.getByRole('link', { name: /telegram/i });
    expect(tg).toHaveAttribute('href', expect.stringContaining('t.me/shopbot'));
    expect(tg.getAttribute('href')).toContain('REF6');
  });

  it('falls back to plain contact copy when no chat links are configured, and does not name WhatsApp/Telegram', () => {
    mountOrderPlaced('/order-placed?order=REF7');
    expect(screen.queryByRole('link', { name: /whatsapp/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /telegram/i })).toBeNull();
    expect(screen.getByText(/quote your order reference/i)).toBeInTheDocument();
    expect(screen.queryByText(/message us on whatsapp or telegram/i)).toBeNull();
  });

  describe('with a hosted checkout in navigation state', () => {
    const URL = 'https://pay.example/session/9';
    const withCheckout = (extra: Partial<{ search: string }> = {}) => ({ pathname: '/order-placed', search: extra.search ?? '?order=REF9', state: { checkoutUrl: URL } });
    const openCheckout = () => screen.getByRole('link', { name: /click here to pay/i });

    it('renders an Open checkout button that opens in a new tab, and drops the chat arrangement', () => {
      state.settings = settings({ whatsapp: 'https://wa.me/447700900000', telegram: 'https://t.me/shopbot' });
      mountOrderPlaced(withCheckout());

      const button = openCheckout();
      expect(button).toHaveAttribute('href', URL);
      expect(button).toHaveAttribute('target', '_blank');
      expect(button.getAttribute('rel')).toBe('noopener noreferrer');
      expect(screen.getByText(/use the button below to pay securely online/i)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /whatsapp/i })).toBeNull();
      expect(screen.queryByText(/message us on whatsapp or telegram/i)).toBeNull();
      expect(screen.queryByText(/quote your order reference/i)).toBeNull();
    });

    it('keeps the sign-in link after the button when signed out', () => {
      mountOrderPlaced(withCheckout({ search: '?order=REF3' }));
      expect(openCheckout()).toBeInTheDocument();
      expect(signInLink()?.getAttribute('href')).toBe(SIGN_IN);
    });

    it('inside Telegram the tap goes through the system browser opener, not the page', () => {
      tg.inTelegram = true;
      mountOrderPlaced(withCheckout());
      fireEvent.click(openCheckout());
      expect(tg.openLink).toHaveBeenCalledWith(URL);
    });

    it('outside Telegram the tap is left to the browser', () => {
      mountOrderPlaced(withCheckout());
      fireEvent.click(openCheckout());
      expect(tg.openLink).not.toHaveBeenCalled();
    });

    it('ignores an address that is not a web address', () => {
      mountOrderPlaced({ pathname: '/order-placed', search: '?order=REF9', state: { checkoutUrl: 'javascript:alert(1)' } });
      expect(screen.queryByRole('link', { name: /click here to pay/i })).toBeNull();
    });
  });

  describe('with bank transfer details in navigation state', () => {
    const transfer = { displayName: 'Bank transfer', amount: 46.03, currency: 'GBP', instructions: { 'Sort code': '04-00-04', 'Account number': '12345678' } };
    const withTransfer = (search = '?order=REF3') => ({ pathname: '/order-placed', search, state: { transfer } });

    it('shows the details directly, with sign-in as a secondary option and no pay-via-chat buttons', () => {
      state.settings = settings({ whatsapp: 'https://wa.me/447700900000', telegram: 'https://t.me/shopbot' });
      mountOrderPlaced(withTransfer());
      expect(screen.getByText(/send the bank transfer using the details below/i)).toBeInTheDocument();
      expect(screen.getByText('04-00-04')).toBeInTheDocument();
      expect(screen.getByText('12345678')).toBeInTheDocument();
      expect(screen.getByText(/amount to send/i)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /pay via/i })).toBeNull();
      expect(screen.queryByText(/message us on whatsapp or telegram/i)).toBeNull();
      const signIn = signInLink();
      expect(signIn?.getAttribute('href')).toBe(SIGN_IN);
    });

    it('keeps one set of contact links, inside the card, with the reference pre-typed', () => {
      state.settings = settings({ whatsapp: 'https://wa.me/447700900000', telegram: 'https://t.me/shopbot' });
      mountOrderPlaced(withTransfer());
      const links = screen.getAllByRole('link', { name: /whatsapp/i });
      expect(links).toHaveLength(1);
      expect(links[0].getAttribute('href')).toContain('REF3');
      expect(screen.getByTestId('placed-transfer')).toContainElement(links[0]);
    });

    it('ignores malformed details and falls back to the chat arrangement', () => {
      mountOrderPlaced({ pathname: '/order-placed', search: '?order=REF9', state: { transfer: { displayName: 'x', amount: 1, instructions: { a: 1 } } } });
      expect(screen.queryByTestId('placed-transfer')).toBeNull();
    });
  });

  describe('with a crypto payment in navigation state', () => {
    const crypto = {
      paymentId: 7, coin: 'usdt', network: 'polygon', coinLabel: 'USDT', networkLabel: 'Polygon', address: '0xAbCdEf0123456789', coinAmount: '46.03',
      fiatAmount: 46.03, currency: 'GBP', walletLinks: [{ label: 'Trust Wallet', url: 'https://link.example/x' }], accessKey: 'KEY123',
    };
    const withCrypto = (over: Record<string, unknown> = {}) => ({ pathname: '/order-placed', search: '?order=REF3', state: { crypto: { ...crypto, ...over } } });
    afterEach(() => vi.restoreAllMocks());

    it('shows the amount, address and wallet links directly, with sign-in as an optional extra and no pay-via-chat buttons', () => {
      state.settings = settings({ whatsapp: 'https://wa.me/447700900000', telegram: null });
      mountOrderPlaced(withCrypto());
      expect(screen.getByText(/send the exact amount to the address below/i)).toBeInTheDocument();
      expect(screen.getByTestId('placed-crypto')).toBeInTheDocument();
      expect(screen.getAllByText(/46\.03/).length).toBeGreaterThan(0);
      expect(screen.getAllByText('0xAbCdEf0123456789').length).toBeGreaterThan(0);
      expect(screen.getByRole('link', { name: /trust wallet/i })).toHaveAttribute('href', 'https://link.example/x');
      expect(screen.queryByRole('link', { name: /pay via/i })).toBeNull();
      expect(signInLink()?.getAttribute('href')).toBe(SIGN_IN);
      expect(screen.getByLabelText(/transaction id/i)).toBeInTheDocument();
    });

    it('submits the transaction ID to the public access-key route and moves to the checking face', async () => {
      const sent: { url: string; body: unknown }[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const req = input as Request;
        sent.push({ url: req.url, body: await req.clone().json() });
        return new Response(JSON.stringify({ success: true, data: { verificationStatus: 'checking' }, error: null }), { status: 200, headers: { 'content-type': 'application/json' } });
      });
      mountOrderPlaced(withCrypto());
      fireEvent.change(screen.getByLabelText(/transaction id/i), { target: { value: 'abcdefghij1234567890' } });
      fireEvent.submit(screen.getByLabelText(/transaction id/i).closest('form')!);
      await screen.findByText(/verifying your payment/i);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.url).toContain('/orders/REF3/KEY123/crypto-txid');
      expect(sent[0]!.body).toEqual({ paymentId: 7, txid: 'abcdefghij1234567890' });
    });

    it('without an access key there is no form, and the page says the shop confirms the payment', () => {
      mountOrderPlaced(withCrypto({ accessKey: null }));
      expect(screen.queryByLabelText(/transaction id/i)).toBeNull();
      expect(screen.getByText(/we confirm the payment on our side/i)).toBeInTheDocument();
      expect(screen.getAllByText(/46\.03/).length).toBeGreaterThan(0);
    });

    it('ignores a malformed payment and falls back to the chat arrangement', () => {
      mountOrderPlaced(withCrypto({ address: '' }));
      expect(screen.queryByTestId('placed-crypto')).toBeNull();
    });
  });

  it('signed out, accounts on: the sign-in link sits with the chat buttons', () => {
    state.settings = settings({ whatsapp: 'https://wa.me/447700900000', telegram: null });
    mountOrderPlaced('/order-placed?order=REF3');
    expect(signInLink()?.getAttribute('href')).toBe(SIGN_IN);
    expect(screen.getByRole('link', { name: /whatsapp/i })).toBeInTheDocument();
  });

  it('signed out, accounts on, no chat links: the sign-in link above the fallback', () => {
    mountOrderPlaced('/order-placed?order=REF3');
    expect(signInLink()?.getAttribute('href')).toBe(SIGN_IN);
    expect(screen.getByText(/quote your order reference/i)).toBeInTheDocument();
  });

  it('signed in: no sign-in link', () => {
    signIn();
    mountOrderPlaced('/order-placed?order=REF3');
    expect(signInLink()).toBeNull();
  });

  it('shows "order reference missing" when ?order is absent', () => {
    mountOrderPlaced('/order-placed');
    expect(screen.getByText(/order reference missing/i)).toBeInTheDocument();
  });
});
