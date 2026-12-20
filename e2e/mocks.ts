import { readFileSync } from 'node:fs';
import type { Page, Route } from '@playwright/test';
import type { Catalog, Product } from '../web/src/types/catalog.ts';
import type { CheckoutPayment, CheckoutResult, LastCheckoutDetails, PaymentMethod, PaymentMethodsUnavailable, Quote, ShippingOption } from '../web/src/types/checkout.ts';
import type { ServerCart, ServerCartLine, CartLineInput } from '../web/src/types/cart.ts';
import type { OrderDetail, OrderSummary, PageMeta, UnpaidOrder } from '../web/src/types/orders.ts';
import type { OrderReviewRecord, PublicReview, ReviewableOrder } from '../web/src/types/reviews.ts';
import type { FaqSection } from '../web/src/types/faq.ts';
import type { CustomerMessage, CustomerTicketDetail, CustomerTicketSummary } from '../web/src/api/support.ts';
import type { Profile, RedeemOptions } from '../web/src/types/profile.ts';
import type { PublicOrder, SelectPaymentResult, Shipment } from '../web/src/types/public-order.ts';
import type { ServicePoint } from '../web/src/types/service-points.ts';
import type { StorefrontSettings } from '../web/src/types/settings.ts';
import type { TrackingLookup } from '../web/src/types/tracking.ts';
import type { LoginResult, ResetCheck, WhatsappStart } from '../web/src/types/auth.ts';
import type { ProfilePassword } from '../web/src/types/profile.ts';
import type { PageSet } from '../web/src/builder/types.ts';
import { FIXED_NOW } from './flows.ts';

/** The dev server the suite starts (see playwright.config.ts). Route globs are
 *  anchored to it: a bare `**\/api\/**` also matches Vite's own module URLs
 *  (`/src/api/cart.ts`) and kills the boot. */
export const ORIGIN = 'http://localhost:5199';

export const ORDER_REF = 'E2E1';
export const ORDER_KEY = 'KEY1';

const read = <T>(name: string): T =>
  JSON.parse(readFileSync(fileUrl(`./fixtures/${name}`), 'utf8')) as T;

function fileUrl(relative: string): URL {
  return new URL(relative, import.meta.url);
}

interface ProfileFixture {
  profile: Profile;
  redeemOptions: RedeemOptions;
  orders: OrderSummary[];
  orderDetail: OrderDetail;
}

interface TrackingFixture {
  lookup: TrackingLookup;
  verification: { createdAt: string; expiryDate: string };
}

const TURNSTILE_SHIM = readFileSync(fileUrl('./turnstile-shim.js'), 'utf8');

/** 1×1 fully transparent PNG: every `<img>` loads cleanly (no broken-image
 *  branch) and the well's own plate shows through, which is what a catalogue
 *  with no photo on file looks like. */
const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=',
  'base64',
);

export type Layout = 'storefront' | 'menu' | 'webapp';

/**
 * Public-order variants, selectable per test (`installMocks(page, { order: publicOrderVariant(...) })`).
 * - `crypto`:   awaiting payment, a USDT payment open with its address and txid form (the default fixture)
 * - `choose`:   awaiting payment, no method chosen yet — the picker shows
 * - `shipped`:  paid and on its way — one parcel, nothing owed
 * - `paid`:     paid, nothing shipped yet, nothing owed (every payment and tracking part is silent)
 * - `legacy`:   an older backend's body — no `payment` block, no `cryptoPayments`
 * - `collection`: paid, going to a collection point (`shippingAddress.servicePoint`: Corner News, Evri)
 */
export type OrderVariant = 'crypto' | 'choose' | 'shipped' | 'paid' | 'legacy' | 'collection';

export function publicOrderVariant(kind: OrderVariant): PublicOrder {
  const o = read<PublicOrder>('public-order.json');
  const owed = { canPay: false, payBy: null, activePayment: { paymentId: 9001, method: 'crypto_static', kind: 'crypto' as const, status: 'completed', checkoutUrl: null, canChange: false } };
  switch (kind) {
    case 'crypto':
      return o;
    case 'choose':
      return { ...o, cryptoPayments: [], payment: { canPay: true, payBy: o.payment!.payBy, activePayment: null } };
    case 'paid':
      return { ...o, status: 'confirmed', cryptoPayments: [], payment: owed };
    case 'shipped':
      return {
        ...o, status: 'shipped', cryptoPayments: [], payment: owed,
        shipments: [{ status: 'shipped', carrier: 'Royal Mail', trackingNumber: 'NB000977GB', trackingUrl: 'https://track.example.invalid/NB000977GB', trackingStatusDescription: 'Handed to the courier', shippedAt: '2026-08-25T09:00:00.000Z', deliveredAt: null }],
      };
    case 'collection':
      return { ...o, status: 'confirmed', cryptoPayments: [], payment: owed, shippingAddress: { ...o.shippingAddress!, servicePoint: { name: 'Corner News', carrier: 'evri' } } };
    case 'legacy': {
      const { payment: _payment, cryptoPayments: _crypto, ...rest } = o;
      return rest;
    }
  }
}

/**
 * Named orders for the account order page, selectable per test (`installMocks(page, { orderFixture: 'hosted' })`).
 * Each is the order as the customer's session sees it: `detail` is `GET storefront/orders/:ref`, `payment` is
 * `GET storefront/orders/:ref/payment`, and the two agree on status, money and what can still be cancelled.
 * - `unpaid`:     awaiting payment, no method chosen yet: the picker shows
 * - `hosted`:     awaiting payment, a hosted checkout already open (Click here to Pay)
 * - `crypto`:     awaiting payment, a USDT payment open with its address and txid form
 * - `shipped`:    paid and on its way in two parcels, with a delivery address
 * - `collection`: paid, going to a collection point (Corner News, Evri)
 * - `cancelled`:  cancelled, nothing owed
 */
export type OrderFixtureName = 'unpaid' | 'hosted' | 'crypto' | 'shipped' | 'collection' | 'cancelled';

export interface OrderFixture { detail: OrderDetail; payment: PublicOrder }

const ORDER_TOTAL = 46.03;

export function orderFixture(name: OrderFixtureName, reference: string = ORDER_REF): OrderFixture {
  const base = publicOrderVariant('crypto');
  const address = base.shippingAddress!;
  const detail: OrderDetail = {
    reference,
    status: 'pending',
    createdAt: '2026-08-24T09:05:00.000Z',
    items: [{ name: 'Alpine Extract 10ml', quantity: 1, unitPrice: 42.5, lineTotal: 42.5 }],
    subtotal: 42.5, shippingAmount: 4.95, discountAmount: 0, totalAmount: ORDER_TOTAL,
    payments: [],
    outstandingBalance: ORDER_TOTAL,
    shipments: [],
    canCancel: true,
    cancelBlockedBy: null,
    shippingAddress: address,
  };
  const paidPayment = { method: 'crypto_static', methodLabel: 'Pay with crypto', amount: ORDER_TOTAL, status: 'completed', createdAt: '2026-08-24T09:10:00.000Z' };
  const parcels: Shipment[] = [
    { status: 'shipped', carrier: 'Royal Mail', trackingNumber: 'NB000977GB', trackingUrl: 'https://track.example.invalid/NB000977GB', trackingStatusDescription: 'Handed to the courier', shippedAt: '2026-08-25T09:00:00.000Z', deliveredAt: null },
    { status: 'delivered', carrier: 'Evri', trackingNumber: 'EV123456789', trackingUrl: 'https://track.example.invalid/EV123456789', trackingStatusDescription: 'Delivered', shippedAt: '2026-08-25T09:30:00.000Z', deliveredAt: '2026-08-26T11:12:00.000Z' },
  ];
  // The payment view of an order nothing more can be paid on.
  const settled = (status: PublicOrder['status'], over: Partial<PublicOrder> = {}): PublicOrder => ({
    ...publicOrderVariant('paid'), status, payment: { canPay: false, canCancel: false, cancelBlockedBy: 'paid', payBy: null, activePayment: null }, ...over,
  });
  const withCancel = (o: PublicOrder): PublicOrder => ({ ...o, payment: { ...o.payment!, canCancel: true, cancelBlockedBy: null } });
  switch (name) {
    case 'unpaid':
      return { detail, payment: { ...withCancel(publicOrderVariant('choose')), reference } };
    case 'hosted': {
      const payment = withCancel(publicOrderVariant('choose'));
      payment.payment!.activePayment = { paymentId: 9003, method: 'sushipp', kind: 'gateway', status: 'pending', checkoutUrl: `https://pay.example.invalid/checkout/${reference}`, canChange: true };
      detail.payments = [{ method: 'sushipp', methodLabel: 'Card payment', amount: ORDER_TOTAL, status: 'pending', createdAt: '2026-08-24T09:10:00.000Z' }];
      return { detail, payment: { ...payment, reference } };
    }
    case 'crypto':
      detail.payments = [{ method: 'crypto_static', methodLabel: 'Pay with crypto', amount: ORDER_TOTAL, status: 'pending', createdAt: '2026-08-24T09:10:00.000Z' }];
      return { detail, payment: { ...withCancel(base), reference } };
    case 'shipped':
      return {
        detail: { ...detail, status: 'shipped', payments: [paidPayment], shipments: parcels, outstandingBalance: 0, canCancel: false, cancelBlockedBy: 'paid' },
        payment: settled('shipped', { reference, shipments: parcels }),
      };
    case 'collection': {
      const point = { name: 'Corner News', carrier: 'evri' };
      return {
        detail: { ...detail, status: 'confirmed', payments: [paidPayment], outstandingBalance: 0, canCancel: false, cancelBlockedBy: 'paid', servicePoint: point, shippingAddress: { ...address, servicePoint: point } },
        payment: settled('confirmed', { reference, shippingAddress: { ...address, servicePoint: point } }),
      };
    }
    case 'cancelled':
      return {
        detail: { ...detail, status: 'cancelled', outstandingBalance: 0, canCancel: false, cancelBlockedBy: null },
        payment: settled('cancelled', { reference, payment: { canPay: false, canCancel: false, cancelBlockedBy: null, payBy: null, activePayment: null } }),
      };
  }
}

/** What the stub hands the app as `Telegram.WebApp.initData`, verbatim. */
export const TELEGRAM_INIT_DATA =
  'query_id=AAE&user=%7B%22id%22%3A777000111%2C%22first_name%22%3A%22Ada%22%7D&auth_date=1790000000&hash=' + 'a'.repeat(64);

const TELEGRAM_STUB = readFileSync(fileUrl('./telegram-stub.js'), 'utf8');

/** Makes the page a Telegram Mini App launch. Call before navigating. */
export async function installTelegramStub(page: Page, version = '8.0'): Promise<void> {
  await page.addInitScript(`window.__TG_INIT_DATA__ = ${JSON.stringify(TELEGRAM_INIT_DATA)}; window.__TG_VERSION__ = ${JSON.stringify(version)};`);
  await page.addInitScript(TELEGRAM_STUB);
}

/** Four methods under the shop's own names, in the admin's list order, as the backend answers them: crypto first, a card gateway, a fee-bearing wallet, an offline bank transfer. Totals match the default quote's amount due. */
export const FOUR_METHODS: PaymentMethod[] = [
  { method: 'crypto', displayName: 'Pay with crypto', type: 'crypto', details: null, feeType: 'percent', feeValue: -3, feeRateText: '\u22123%', feeLabel: 'Pay with crypto discount', fee: -1.42, chargeTotal: 46.03,
    cryptoOptions: [
      { coin: 'btc', network: 'bitcoin', coinLabel: 'BTC', networkLabel: 'Bitcoin', feeType: 'percent', feeValue: -3, feeRateText: '\u22123%', feeLabel: 'Pay with crypto discount', fee: -1.42, chargeTotal: 46.03 },
      { coin: 'usdt', network: 'polygon', coinLabel: 'USDT', networkLabel: 'Polygon', feeType: 'percent', feeValue: -3, feeRateText: '\u22123%', feeLabel: 'Pay with crypto discount', fee: -1.42, chargeTotal: 46.03 },
    ] },
  { method: 'stripe', displayName: 'Pay by card', type: 'gateway', details: null, feeType: null, feeValue: null, feeRateText: '', feeLabel: '', fee: 0, chargeTotal: 47.45 },
  { method: 'paypal', displayName: 'PayPal balance', type: 'gateway', details: null, feeType: 'percent', feeValue: 2, feeRateText: '+2%', feeLabel: 'PayPal balance fee', fee: 0.95, chargeTotal: 48.4 },
  { method: 'uk_bank_transfer', displayName: 'Bank transfer (UK)', type: 'offline', details: { 'Account Name': 'Example Shop Ltd', 'Sort Code': '00-00-00', 'Account Number': '00000000' }, feeType: null, feeValue: null, feeRateText: '', feeLabel: '', fee: 0, chargeTotal: 47.45 },
];

/**
 * Partner scope, synthetic: the store sells in USD, the warehouse's partner takes payment in EUR. `fee` / `chargeTotal`
 * stay in the store currency; `chargeCurrency` / `settlementTotal` are what the shopper is charged. Pair with
 * `tweakSettings: (s) => { s.currency = 'USD'; }`.
 */
export const PARTNER_EUR_METHODS: PaymentMethod[] = [
  { method: 'crypto', displayName: 'Pay with crypto', type: 'crypto', details: null, feeType: null, feeValue: null, feeRateText: '', feeLabel: '', fee: 0, chargeTotal: 47.45, chargeCurrency: 'EUR', settlementTotal: 43.65,
    cryptoOptions: [
      { coin: 'usdt', network: 'polygon', coinLabel: 'USDT', networkLabel: 'Polygon', feeType: null, feeValue: null, feeRateText: '', feeLabel: '', fee: 0, chargeTotal: 47.45, chargeCurrency: 'EUR', settlementTotal: 42.3 },
    ] },
  { method: 'stripe', displayName: 'Pay by card', type: 'gateway', details: null, feeType: null, feeValue: null, feeRateText: '', feeLabel: '', fee: 0, chargeTotal: 47.45, chargeCurrency: 'EUR', settlementTotal: 43.65 },
];

/** Synthetic FAQ sections: the shop's default three, the last one an extra the owner added. */
export const DEFAULT_FAQ: FaqSection[] = [
  { id: 'ordering', title: 'Ordering Process', body: 'Add what you want to your cart, then check out.\nYou will get an order number by email.' },
  { id: 'shipping', title: 'Shipping Info', body: 'Orders leave within two working days. Track yours at https://example.com/track.' },
  { id: 'x3f9k2abq', title: 'Payment', body: 'We take cards and bank transfer.' },
];

export interface InstallMocksOptions {
  /** Which settings fixture to serve. Ignored when `settings` is given outright. */
  layout?: Layout;
  settings?: StorefrontSettings;
  catalog?: Catalog;
  quote?: Quote;
  /**
   * The payment methods, exactly as given and in that order: the quote answers (signed in and guest) and the
   * order page's `payment-options` all return this list, and the account order's payments gain `methodLabel`
   * from the matching entry's `displayName`. Omitted (the default): every answer is the fixture's, untouched.
   */
  paymentMethods?: PaymentMethod[];
  /** The order's `payment-method` route answers 422 "That payment method is not available for this order". */
  refuseMethodSelection?: boolean;
  /** The order's `payment-method` route answers 409: another payment got there first (the page refetches and shows what is current). */
  conflictMethodSelection?: boolean;
  /** Every pay route (`payment`, `payment-options`, `payment-method`, `crypto-txid`) answers 404 "Order not found" from the start; see `MockState.payGone` to flip it mid-test. */
  payRoutesGone?: boolean;
  order?: PublicOrder;
  profile?: Profile;
  /** Seed `sf-session-v1` so the app boots signed in. */
  session?: boolean;
  /** The shop-wide cap on total units per order (`settings.limits.maxOrderUnits`); omitted = the fixture, which carries no `limits`. */
  maxOrderUnits?: number | null;
  /** `features.variationPicker`: one card per product family, with the option picker on the product page and sheet. Omitted: the fixture (off). */
  variationPicker?: boolean;
  /** Mutate the settings fixture before it is served (flags, theme, kill switch). */
  tweakSettings?: (settings: StorefrontSettings) => void;
  /** Switch email/phone + password sign-in on (`login.password.available`); an object also sets the reset routes. */
  passwordLogin?: boolean | { resetByEmail?: boolean; resetByWhatsapp?: boolean; /** Sign-in answers 429, as for a throttled identifier. */ throttled?: boolean };
  /**
   * Sign in by code. Setting this adds `login.phone` and `login.email` (omit it for an older backend). The mock
   * accepts the code 123456 as `{ status: 'signed_in', ... }` and answers any other with a 200 `{ status: 'incorrect', attemptsRemaining }` (3, then 2, 1, 0). The
   * password account (PASSWORD_ACCOUNT.email) answers `{ next: 'password' }`; every other identity is new.
   */
  codeLogin?: {
    phone?: 'verify' | 'whatsapp' | 'off';
    email?: 'verify' | 'email' | 'off';
    /** Channels the number's country plan lacks: sending on one answers 400 CODE_CHANNEL_UNAVAILABLE. */
    unavailableChannels?: Array<'whatsapp' | 'sms'>;
    /** Every send answers 503 CODE_SERVICE_UNAVAILABLE. */
    down?: boolean;
    /** Verifying answers 400 CODE_EXPIRED. */
    expired?: boolean;
    /** Verifying answers 400 CODE_TOO_MANY_TRIES (the attempt is gone) or 429 CODE_RATE_LIMITED (wait). */
    verifyError?: 'tooManyTries' | 'rateLimited';
    /** The shop's serviceable countries, served as `login.phone.countries` (default: none). */
    countries?: string[];
  };
  /** Mutate the profile fixture before it is served (identities, password block). */
  tweakProfile?: (profile: Profile) => void;
  /** Mutate the account order detail (`GET storefront/orders/:ref`) before it is served. */
  tweakOrderDetail?: (detail: OrderDetail) => void;
  /**
   * Serve this named order (see `orderFixture`) as the account order and its payment view, under `orderReference`
   * (default E2E1). Overrides the profile fixture's delivered K4M2QP order; `tweakOrderDetail` / `tweakOrder` then apply.
   */
  orderFixture?: OrderFixtureName;
  orderReference?: string;
  /** Mutate the payment view (`GET storefront/orders/:ref/payment`) before it is served. */
  tweakOrder?: (order: PublicOrder) => void;
  /** `GET storefront/orders/unpaid` answers these (a signed-in customer only; at most five), minus any order already cancelled. Default: none. */
  unpaidOrders?: UnpaidOrder[];
  /**
   * Storefront reviews on. `settings.reviews` is `{ enabled: true, maxLength }`; `reviewable` is what `GET storefront/orders/reviewable`
   * answers (a number answers that status instead, as an older backend's 404); `list` the approved reviews `GET storefront/reviews`
   * pages through; `submit` what `POST storefront/orders/:ref/review` answers: `'ok'` (201, a pending review that the order then
   * carries as `existing`) or an HTTP status with `submitError` as its message. The account order carries
   * `review: { canReview: true, existing: null }` unless `canReview` is false or an `existing` review is given. Omitted: reviews are off.
   */
  reviews?: {
    maxLength?: number;
    reviewable?: ReviewableOrder[] | number;
    list?: PublicReview[];
    submit?: 'ok' | number;
    submitError?: string;
    canReview?: boolean;
    existing?: OrderReviewRecord;
  };
  /**
   * The shop's FAQ (`settings.faq` and `GET storefront/faq`). Default: available, with three synthetic sections (`DEFAULT_FAQ`), so
   * the phone bottom bar carries FAQ in place of Support. `available: false` is a shop with no FAQ (the route answers an empty list);
   * `older: true` is a backend that predates the FAQ (no `faq` in the settings, and the route is a 404); `status` makes the route
   * answer that HTTP status with `message` (e.g. 401 LOGIN_REQUIRED). `sections` are served as given.
   */
  faq?: { available?: boolean; older?: boolean; sections?: FaqSection[]; status?: number; message?: string };
  /**
   * Support tickets (STOREFRONT.md 3.13). Given, `settings.support` is `{ enabled }` (default true) and every customer support route
   * answers from `tickets` (default: the `support-tickets.json` fixture: an open thread and a closed one still inside its reopen
   * window, both about K4M2QP); a new ticket or message is added to that list as the backend would. `refuseMessages` makes a reply
   * answer that error and take the ticket past its reopen window (`canReply` false), as a stale tab meets it; `holdMessages` keeps
   * every reply request waiting until `MockState.support.releaseMessages()`, so a spec can look at the message still sending.
   * Omitted: no `support` in the settings and no support routes, as on an older backend.
   */
  support?: {
    enabled?: boolean;
    tickets?: CustomerTicketDetail[];
    refuseMessages?: { status: number; error: string };
    holdMessages?: boolean;
  };
  /** `GET storefront/checkout/last-details` (signed in only) answers `{ details }` with this; `null` answers no details. Omitted: the route is not there (404), as on an older backend. */
  lastDetails?: LastCheckoutDetails | null;
  /** What both cancel routes answer. `'ok'` (default) cancels; a number answers that status with 409 `ORDER_NOT_CANCELLABLE:bank_transfer` (any other status answers a plain error) and marks the order as blocked. */
  cancelAnswers?: number | 'ok';
  /** What `GET storefront/service-points` answers with a postcode (default: three synthetic GB points). A number answers with that HTTP status instead. */
  servicePoints?: ServicePoint[] | number;
  /** The networks the availability probe (no postcode) reports. Default: just the first point's network, so one list of mixed points shows no tabs; give several to get the network tabs. With several networks a search with `carrier` answers only that network's points; with one, the carrier is sent (as the picker always names it) but every point is answered. */
  servicePointNetworks?: string[];
  /** Every quote (signed in or guest) answers `paymentMethods: []` with this `paymentMethodsUnavailable`, until a test sets `MockState.quoteUnavailable` to null. */
  partnerQuoteUnavailable?: PaymentMethodsUnavailable;
  /**
   * The order's payment view says `partnerPending` (no active payment) until its `resolveOnRead`th read, which answers a hosted
   * EUR checkout; `null` never resolves.
   */
  partnerPending?: { resolveOnRead: number | null };
  /** What the checkout routes answer with as `payment` (default: a crypto address). */
  checkoutPayment?: CheckoutPayment;
  /** The reference the checkout routes answer with (default `E2E1`). */
  checkoutReference?: string;
  /** The Mini App sign-in answers 401, as it does for stale or forged initData. */
  telegramAuthFails?: boolean;
  /**
   * Telegram sign-in over OpenID Connect (`login.telegram.oidc: true`). `start` answers Telegram's https URL, which the
   * mock redirects straight back to the callback with a code and state, standing in for the trip to Telegram;
   * `completeFails` makes `complete` answer that status and error code instead of a session.
   */
  telegramOidc?: boolean | { completeFails?: { status: number; error: string } };
  /** Published page set per layout (`GET storefront/pages/:layout`). Omitted = `null` = no published set. */
  pages?: Partial<Record<Layout, PageSet | null>>;
  /** Make the pages route fail (503 or 404) so specs can exercise the built-in fallback. */
  pagesFail?: 503 | 404;
  /** Published site text served alongside the page set. Omitted = today's body
   *  exactly (`null`, or `{ version: 1, data: set }`) with no `text` field. */
  text?: MockText;
  /** Serve the text-era body with `text: null` (nothing published yet) instead of a text object. */
  textNull?: boolean;
  /** Shop access. `denied` answers ACCESS_DENIED on catalogue, cart and checkout for the seeded session. */
  access?: { storefront?: 'public' | 'login' | 'restricted'; registration?: boolean; deniedMessage?: string;
    deniedButtons?: { label: string; url: string }[]; denied?: boolean };
  /**
   * Warehouse selection (STOREFRONT.md 3.8b). Given, the mocked shop has `features.warehouseSelect` on and
   * `storefront/warehouses` lists `list`; `carries` maps a NON-default warehouse id to the product ids it
   * stocks. `?warehouse=<id>` then narrows the catalogue and product reads to those products and flags
   * uncarried cart lines `inactive`; an unknown or default id is the default catalogue. Omitted: the
   * feature is off and every answer is exactly what it always was.
   */
  warehouses?: {
    list: Array<{ id: number; name: string; country: string | null; isDefault: boolean; groupId?: number | null; description?: string | null; orderingEnabled?: boolean; orderingMessage?: string | null; shipping?: { countries: string[]; collectionCountries: string[] }; faq?: { available: boolean } | null }>;
    carries: Record<number, number[]>;
    /** Picker groups (`groups` beside `warehouses` in the list answer); a row joins one with `groupId`. Omitted: no groups. */
    groups?: Array<{ id: number; name: string; description: string | null }>;
    /**
     * Warehouses with their own FAQ: warehouse id -> the sections `GET storefront/faq?warehouse=<id>` answers instead of the shop's
     * (give that row `faq: { available: true }`; a row with `faq: { available: false }` is never asked for).
     * A warehouse not listed here answers the shop FAQ, as the backend does for one on `faqMode: 'shop'`.
     */
    faqs?: Record<number, FaqSection[]>;
    /** `features.warehousePrompt`: ask which warehouse before showing the catalogue. Default off. */
    prompt?: boolean;
    /**
     * Per-warehouse prices: warehouse id -> product id -> the `price` and `pricingTiers` that warehouse serves instead of the
     * fixture's. Catalogue and product reads (`?warehouse=`) and checkout quotes (`warehouseId` in the body) answer from it;
     * a warehouse or product not listed keeps the fixture's figures.
     */
    /**
     * Per-warehouse shipping methods: warehouse id -> the `shippingOptions` its checkout quote offers instead of the fixture's.
     * A warehouse not listed (the default) keeps the fixture's. The quote refuses (422) a `shippingOptionId` outside the asked
     * warehouse's list, and its shipping amount is the chosen method's price. The countries come from `list[].shipping`.
     */
    quoteShipping?: Record<number, ShippingOption[]>;
    prices?: Record<number, Record<number, { price: number; pricingTiers?: Array<{ id: number; minQuantity: number; price: number }> }>>;
  };
}

/** The published site text the pages route serves (spec §4.6), active locale only. */
export interface MockText {
  version?: number;                 // default 1
  locale?: string;                  // default 'en'
  formatLocale?: string;            // default ''
  shared?: Record<string, unknown>; // active-locale shared strings
  layout?: Partial<Record<Layout, Record<string, unknown>>>; // per-layout overrides
  /** Shopper languages (default first). When set, the route serves `text.languages` and honours `?locale=` like the
   *  backend: exact tag, then the same primary subtag, then the default; `locale` is the default language. */
  languages?: string[];
  /** Wording per offered language (`shared` / `layout`); a language without an entry serves no overrides. */
  byLocale?: Record<string, { shared?: Record<string, unknown>; layout?: Partial<Record<Layout, Record<string, unknown>>>; formatLocale?: string }>;
}

/** Spec §4.6: the first requested tag with an exact match, else one with the same primary subtag; else the default. */
export function pickLanguage(languages: string[], requested: string): string {
  const tags = requested.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 5);
  const lower = languages.map((l) => l.toLowerCase());
  for (const tag of tags) {
    const i = lower.indexOf(tag.toLowerCase());
    if (i >= 0) return languages[i]!;
    const primary = tag.toLowerCase().split('-')[0];
    const j = lower.findIndex((l) => l.split('-')[0] === primary);
    if (j >= 0) return languages[j]!;
  }
  return languages[0]!;
}

export interface MockState {
  settings: StorefrontSettings;
  catalog: Catalog;
  quote: Quote;
  order: PublicOrder;
  profile: Profile;
  redeemOptions: RedeemOptions;
  orders: OrderSummary[];
  orderDetail: OrderDetail;
  tracking: TrackingLookup;
  verification: { createdAt: string; expiryDate: string };
  cart: ServerCart;
  /** Kill switch: everything but the order routes answers 503 STOREFRONT_DISABLED. */
  disabled: boolean;
  /** How many times the login attempt has been polled — pending ×2, then completed. */
  attemptPolls: number;
  /** Every API path the page has asked for, in order. */
  requests: string[];
  /** The same requests with their query string (`GET catalog?warehouse=2`), for asserting what was sent. */
  urls: string[];
  /** Bodies posted to the checkout routes, for assertions. */
  checkouts: Array<Record<string, unknown>>;
  /** Bodies posted to the guest quote route, for assertions. */
  guestQuotes: Array<Record<string, unknown>>;
  /** Bodies posted to the signed-in quote route, for assertions. */
  quotes: Array<Record<string, unknown>>;
  /** The country and postcode of every collection-point search, in order. */
  servicePointSearches: Array<{ country: string | null; postalCode: string; carrier?: string }>;
  /** How many availability probes (no postcode) the page has made. */
  servicePointProbes: number;
  /** Bodies posted to the order's payment-method route (a method / coin / network selection). */
  methods: Array<Record<string, unknown>>;
  /** Bodies posted to the crypto-txid route, for assertions. */
  txids: Array<Record<string, unknown>>;
  /** Bodies posted to the Mini App sign-in route. */
  webappLogins: Array<Record<string, unknown>>;
  /** Bodies posted to Telegram OpenID Connect `start` / `complete`, in order. */
  oidcCalls: Array<{ route: 'start' | 'complete'; body: Record<string, unknown> }>;
  /** Bodies posted to the classic-bot switch. */
  botModes: Array<Record<string, unknown>>;
  /** Web push: the devices the backend holds (seed it to list some), the bodies POSTed to register, and what was deleted (by endpoint or by id). */
  pushDevices: Array<{ id: number; endpoint: string; deviceLabel: string; createdAt: string }>;
  pushPosts: Array<Record<string, unknown>>;
  pushDeletes: Array<{ id?: number; endpoint?: string }>;
  /** Every password / account-password / email-verification request, with its body and Authorization header. */
  passwordCalls: Array<{ route: string; body: Record<string, unknown>; authorization: string | null }>;
  /** Bodies posted to the sign-in-by-code routes, keyed by the route after auth/code/. */
  codeCalls: Array<{ route: string; body: Record<string, unknown> }>;
  /** What `GET storefront/pages/:layout` serves. */
  pages: Partial<Record<Layout, PageSet | null>>;
  /** When set, the pages route answers this error status instead of the fixture. */
  pagesFail: 503 | 404 | null;
  /** Published site text; `null` = the pages route serves the pre-text body. */
  text: MockText | null;
  /** The pages route answers `{ version, data, text: null }`. */
  textNull: boolean;
  /** The signed-in customer is refused: the personalised routes answer 403 ACCESS_DENIED and the profile says `shopAccess: false`. Flip it mid-test to grant access. */
  denied: boolean;
  /** References cancelled through either cancel route, in order. */
  cancels: string[];
  /** Bodies of the review submissions the page has sent. */
  reviewPosts: Array<Record<string, unknown>>;
  /** The pay routes answer 404 "Order not found". The first such answer also takes the order's own read with it (`orderGone`), as an order that has gone would. */
  /** Reads of the order's payment view so far (for `partnerPending`). */
  paymentReads: number;
  /** What quotes answer as `paymentMethodsUnavailable` now; null = the normal quote. */
  quoteUnavailable: PaymentMethodsUnavailable | null;
  payGone: boolean;
  /** `GET storefront/orders/:ref` answers 404. */
  orderGone: boolean;
  /** How many times the anonymous catalogue (`catalog`, `catalog/products/:id`) was asked for. */
  anonymousCatalogHits: number;
  /** The support mock (`InstallMocksOptions.support`): the tickets as served now, and what the page has posted. */
  support: {
    tickets: CustomerTicketDetail[];
    /** Replies posted: the ticket, the text and the names of the photos sent with it. */
    messagePosts: Array<{ ticketId: number; body: string; files: string[] }>;
    /** Tickets opened: subject, text, the order it is about and the photos' names. */
    ticketPosts: Array<{ subject: string; body: string; orderReference: string | null; files: string[] }>;
    /** Held until `releaseMessages()` when `holdMessages` is set; resolved otherwise. */
    gate: Promise<void>;
    /** Lets the held reply requests through (`holdMessages`); a no-op otherwise. */
    releaseMessages: () => void;
  };
}

/**
 * The customer pays outside the app, as a hosted checkout does: the payment completes, the order is confirmed and
 * nothing is owed. Both views of the order change together, so whichever the page reads next says so.
 */
export function markOrderPaid(state: MockState): void {
  const detail = state.orderDetail;
  if (detail.reference === state.order.reference) {
    detail.status = 'confirmed';
    detail.outstandingBalance = 0;
    detail.canCancel = false;
    detail.cancelBlockedBy = 'paid';
    detail.payments = detail.payments.map((p) => ({ ...p, status: 'completed' }));
  }
  state.order.status = 'confirmed';
  state.order.cryptoPayments = [];
  if (state.order.payment) {
    state.order.payment = {
      canPay: false, canCancel: false, cancelBlockedBy: 'paid', payBy: null,
      activePayment: state.order.payment.activePayment ? { ...state.order.payment.activePayment, status: 'completed', canChange: false } : null,
    };
  }
}

export interface MockHandle {
  state: MockState;
  /** Flip the shop off mid-session, exactly as the backend's kill switch does:
   *  settings answers `enabled: false` and every non-order route 503s. */
  closeShop: () => void;
  /** API paths seen so far (without the `/api/` prefix). */
  requests: () => string[];
}

export const SESSION_TOKEN = 'e2e-session-token';
export const SESSION_CUSTOMER = { id: 4242, nickname: 'Ada' };

/** The one password account the mock knows: sign-in, and the "current password" when changing it. */
export const PASSWORD_ACCOUNT = { email: 'ada@example.invalid', phone: '+447700900123', password: 'correct horse battery' } as const;
/** Reset links the mock understands. Anything else is an unknown token (valid: false). */
export const RESET_TOKENS = { reset: 'RESET-OK', set: 'SET-OK', used: 'RESET-USED' } as const;
/** Verification links the mock understands. Anything else is a 400 VERIFY_LINK_INVALID. */
export const VERIFY_TOKENS = { ok: 'VERIFY-OK', other: 'VERIFY-OTHER' } as const;

const NO_PASSWORD: ProfilePassword = { set: false, loginEmail: null, loginPhone: null, emailVerified: false, phoneVerified: false };

const PENDING_POLLS = 2;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Mirrors the backend/`resolveUnitPrice`: highest `minQuantity` ≤ quantity wins. */
function unitPriceFor(product: Product, quantity: number): number {
  const tier = [...product.pricingTiers]
    .sort((a, b) => b.minQuantity - a.minQuantity)
    .find((t) => quantity >= t.minQuantity);
  return tier ? tier.price : product.price;
}

function buildCart(items: CartLineInput[], catalog: Catalog, carried?: ReadonlySet<number>): ServerCart {
  const lines: ServerCartLine[] = [];
  for (const item of items) {
    const product = catalog.products.find((p) => p.id === item.productId);
    if (!product || item.quantity <= 0) continue;
    const unitPrice = unitPriceFor(product, item.quantity);
    // Mirrors the backend's `checkQuantity`: the mock flags rather than
    // rejects, exactly like the real cart write does — a fixture product with
    // no `minOrderQuantity`/`maxOrderQuantity` set is `undefined`, not `null`,
    // so this treats either as "no limit" the same way the real client does.
    const min = product.minOrderQuantity ?? null;
    const max = product.maxOrderQuantity ?? null;
    lines.push({
      productId: product.id,
      name: product.displayName,
      quantity: item.quantity,
      unitPrice,
      lineTotal: Math.round(unitPrice * item.quantity * 100) / 100,
      imageUrl: null,
      isPreorder: product.isPreorder,
      outOfStock: !product.inStock && !product.isPreorder,
      priceChanged: false,
      // A line the chosen warehouse does not carry comes back flagged, never dropped (STOREFRONT.md 3.8b).
      inactive: !product.isActive || (carried !== undefined && !carried.has(product.id)),
      belowMin: min != null && item.quantity < min,
      aboveMax: max != null && item.quantity > max,
      minOrderQuantity: min,
      maxOrderQuantity: max,
    });
  }
  return {
    items: lines,
    subtotal: Math.round(lines.reduce((sum, l) => sum + l.lineTotal, 0) * 100) / 100,
    itemCount: lines.reduce((sum, l) => sum + l.quantity, 0),
  };
}

/** Synthetic collection points (no real shop, carrier account or address). */
export const DEFAULT_SERVICE_POINTS: ServicePoint[] = [
  { id: '9001', carrier: 'inpost', name: 'Northbound Locker A', street: 'Kirkgate', houseNumber: '14', postalCode: 'LS1 6BY', city: 'Leeds', country: 'GB', latitude: null, longitude: null, distance: 320 },
  { id: '9002', carrier: 'evri', name: 'Corner News', street: 'Vicar Lane', houseNumber: '2', postalCode: 'LS1 7JH', city: 'Leeds', country: 'GB', latitude: null, longitude: null, distance: 540 },
  { id: '9003', carrier: 'inpost', name: 'Station Locker', street: 'Station Road', houseNumber: '', postalCode: 'LS1 4DY', city: 'Leeds', country: 'GB', latitude: null, longitude: null, distance: null },
  { id: '9004', carrier: 'evri', name: 'Quayside Parcel Box', street: '', houseNumber: '', postalCode: 'LS1 5AB', city: 'Leeds', country: 'GB', latitude: null, longitude: null, distance: 910 },
];

/** Synthetic French points on two networks, for the network tabs (no real shop or address). Colissimo points carry a `type`. */
export const FR_SERVICE_POINTS: ServicePoint[] = [
  { id: 'R-100', carrier: 'mondial_relay', name: 'Tabac des Tilleuls', street: 'Rue des Tilleuls', houseNumber: '8', postalCode: '75011', city: 'Paris', country: 'FR', latitude: null, longitude: null, distance: 250, type: null },
  { id: 'R-101', carrier: 'mondial_relay', name: 'Boutique du Canal', street: 'Quai du Canal', houseNumber: '3', postalCode: '75010', city: 'Paris', country: 'FR', latitude: null, longitude: null, distance: 600, type: null },
  { id: 'C-200', carrier: 'colissimo_direct', name: 'Bureau de Poste Test', street: 'Rue de la Poste', houseNumber: '1', postalCode: '75011', city: 'Paris', country: 'FR', latitude: null, longitude: null, distance: 400, type: 'BPR' },
  { id: 'C-201', carrier: 'colissimo_direct', name: 'Relais Coin de Rue', street: 'Avenue Test', houseNumber: '22', postalCode: '75012', city: 'Paris', country: 'FR', latitude: null, longitude: null, distance: 800, type: 'A2P' },
];

/** The one discount code the mock knows: 10% off the goods, `NORTH10`. Any other code leaves the quote as served. */
export const COUPON_CODE = 'NORTH10';
export const COUPON_DISCOUNT = 4.25;

/** The quote as the backend would price this request: the code, when it is the known one, takes the discount off every total. */
function quoteFor(base: Quote, asked: Record<string, unknown>): Quote {
  if (String(asked.couponCode ?? '').trim().toUpperCase() !== COUPON_CODE) return base;
  const q = clone(base);
  const take = (n: number) => Math.round((n - COUPON_DISCOUNT) * 100) / 100;
  q.coupon = { code: COUPON_CODE, discountAmount: COUPON_DISCOUNT, shippingDiscount: 0, autoApplied: false };
  q.grandTotal = take(q.grandTotal);
  q.amountDue = take(q.amountDue);
  for (const m of q.paymentMethods) {
    m.chargeTotal = take(m.chargeTotal);
    for (const o of m.cryptoOptions ?? []) o.chargeTotal = take(o.chargeTotal);
  }
  return q;
}

/** A quote whose lines are the asked items priced from `catalog`: subtotal, grand total and every charge move by the same difference. */
function requoteLines(base: Quote, asked: Record<string, unknown>, catalog: Catalog): Quote {
  const q = clone(base);
  const lines = (asked.items ?? []) as CartLineInput[];
  q.items = lines.flatMap((l) => {
    const p = catalog.products.find((x) => x.id === l.productId);
    if (!p) return [];
    const tier = p.pricingTiers.filter((t) => t.minQuantity <= l.quantity).sort((a, b) => b.minQuantity - a.minQuantity)[0];
    const unitPrice = tier ? tier.price : p.price;
    return [{ productId: p.id, name: p.displayName, sku: p.sku, quantity: l.quantity, unitPrice, lineTotal: Math.round(unitPrice * l.quantity * 100) / 100, tierApplied: tier !== undefined, isPreorder: p.isPreorder }];
  });
  q.subtotal = Math.round(q.items.reduce((n, i) => n + i.lineTotal, 0) * 100) / 100;
  const shift = Math.round((q.subtotal - base.subtotal) * 100) / 100;
  const move = (n: number) => Math.round((n + shift) * 100) / 100;
  q.grandTotal = move(q.grandTotal);
  q.amountDue = move(q.amountDue);
  for (const m of q.paymentMethods) {
    m.chargeTotal = move(m.chargeTotal);
    for (const o of m.cryptoOptions ?? []) o.chargeTotal = move(o.chargeTotal);
  }
  return q;
}

function maskTxid(txid: string): string {
  const t = txid.trim();
  return t.length > 14 ? `${t.slice(0, 6)}…${t.slice(-6)}` : t;
}

const GOOGLE_FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

/**
 * What the catch-all route does with a request that leaves the dev server. Default: abort
 * (hermetic). E2E_REAL_FONTS=1 lets the two Google Fonts hosts through so template
 * screenshots and preview images use the real faces; nothing else is ever let out.
 */
export function externalRequestPolicy(url: string, env: Record<string, string | undefined> = process.env): 'continue' | 'abort' {
  return env.E2E_REAL_FONTS === '1' && GOOGLE_FONTS.test(url) ? 'continue' : 'abort';
}

async function envelope(route: Route, data: unknown, meta?: unknown, status = 200): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(meta === undefined ? { success: true, data, error: null } : { success: true, data, error: null, meta }),
  });
}

async function fail(route: Route, status: number, error: string): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify({ success: false, data: null, error }),
  });
}

function body(route: Route): Record<string, unknown> {
  try {
    return (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** The text fields and file names of a multipart body (the support routes' uploads). */
function multipart(route: Route): { fields: Record<string, string>; files: string[] } {
  const raw = route.request().postDataBuffer()?.toString('latin1') ?? '';
  const fields: Record<string, string> = {};
  const files: string[] = [];
  for (const part of raw.split(/--[^\r\n]+\r\n/).slice(1)) {
    const name = /name="([^"]+)"/.exec(part)?.[1];
    if (!name) continue;
    const file = /filename="([^"]*)"/.exec(part)?.[1];
    if (file !== undefined) { files.push(file); continue; }
    fields[name] = part.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n(--.*)?$/, '');
  }
  return { fields, files };
}

const SUPPORT_SIG = '0123456789abcdef0123456789abcdef';
/** A photo link's expiry as the backend signs it (`exp = ceil(now / 1h) * 1h + 1h`, whole hours), from the specs' fixed clock. */
const SUPPORT_HOUR = 3600;
const SUPPORT_EXP = Math.ceil(FIXED_NOW.getTime() / 1000 / SUPPORT_HOUR) * SUPPORT_HOUR + SUPPORT_HOUR;
const PHOTO_SVG = (id: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="hsl(${id * 47} 30% 62%)"/><circle cx="200" cy="200" r="90" fill="hsl(${id * 47} 30% 80%)"/></svg>`;
const lastAt = (t: CustomerTicketDetail) => t.messages.at(-1)?.createdAt ?? t.createdAt;

/** The customer support routes (`storefront/support/*`), answered from `state.support.tickets`. Returns false for a path it does not know. */
async function handleSupport(route: Route, rest: string, method: string, url: URL, state: MockState, o: NonNullable<InstallMocksOptions['support']>): Promise<boolean> {
  const tickets = state.support.tickets;

  // The signed photo links are the credential: no session header on an <img> request.
  const attachment = /^attachments\/(\d+)$/.exec(rest);
  if (attachment && method === 'GET') {
    await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: PHOTO_SVG(Number(attachment[1])) });
    return true;
  }
  if (!route.request().headers()['authorization']) {
    await fail(route, 401, 'Unauthorized');
    return true;
  }
  const photos = (ticketId: number, names: string[]) => names.map((_, i) => {
    const id = 100 * ticketId + i + 1;
    return { id, url: `public/storefront/support/attachments/${id}?exp=${SUPPORT_EXP}&sig=${SUPPORT_SIG}`, width: 400, height: 400 };
  });
  const nextMessageId = () => Math.max(0, ...tickets.flatMap((t) => t.messages.map((m) => m.id))) + 1;
  const now = () => new Date().toISOString();

  if (rest === 'tickets' && method === 'GET') {
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const sorted = [...tickets].sort((a, b) => Date.parse(lastAt(b)) - Date.parse(lastAt(a)));
    const rows: CustomerTicketSummary[] = sorted.slice((page - 1) * limit, page * limit).map((t) => {
      const last = t.messages.at(-1);
      return {
        id: t.id, subject: t.subject, status: t.status, order: t.order ? { reference: t.order.reference } : null, unread: false, createdAt: t.createdAt,
        lastMessage: { preview: last?.body.slice(0, 80) ?? '', fromSupport: last?.fromSupport ?? false, at: lastAt(t) },
      };
    });
    const totalPages = Math.ceil(tickets.length / limit);
    await envelope(route, rows, { page, limit, totalItems: tickets.length, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 });
    return true;
  }

  if (rest === 'tickets' && method === 'POST') {
    const { fields, files } = multipart(route);
    state.support.ticketPosts.push({ subject: fields.subject ?? '', body: fields.body ?? '', orderReference: fields.orderReference ?? null, files });
    const id = Math.max(100, ...tickets.map((t) => t.id)) + 1;
    const at = now();
    const ticket: CustomerTicketDetail = {
      id,
      subject: fields.subject ?? '',
      status: 'needs_reply',
      order: fields.orderReference ? { reference: fields.orderReference, status: 'delivered', createdAt: '2026-08-20T10:00:00Z' } : null,
      timeline: [{ type: 'opened', at }],
      canReply: true,
      reopenUntil: null,
      createdAt: at,
      messages: [{ id: nextMessageId(), fromSupport: false, authorLabel: 'Ada', body: fields.body ?? '', attachments: photos(id, files), createdAt: at }],
    };
    tickets.push(ticket);
    await envelope(route, ticket, undefined, 201);
    return true;
  }

  // Declared before `tickets/:id`, which would read "by-order" as an id.
  const byOrder = /^tickets\/by-order\/([^/]+)$/.exec(rest);
  if (byOrder && method === 'GET') {
    const reference = decodeURIComponent(byOrder[1]!);
    const open = tickets.filter((t) => t.order?.reference === reference && t.status !== 'closed').sort((a, b) => b.id - a.id)[0];
    await envelope(route, { ticketId: open?.id ?? null });
    return true;
  }

  const one = /^tickets\/(\d+)(?:\/(messages|close))?$/.exec(rest);
  if (!one) return false;
  const ticket = tickets.find((t) => t.id === Number(one[1]));
  if (!ticket) {
    await fail(route, 404, 'Ticket not found');
    return true;
  }
  if (!one[2] && method === 'GET') {
    await envelope(route, ticket);
    return true;
  }
  if (one[2] === 'messages' && method === 'POST') {
    await state.support.gate;
    const { fields, files } = multipart(route);
    state.support.messagePosts.push({ ticketId: ticket.id, body: fields.body ?? '', files });
    if (o.refuseMessages) {
      // Closed longer ago than the reopen window: the reply is refused and the ticket takes no more.
      ticket.status = 'closed';
      ticket.canReply = false;
      await fail(route, o.refuseMessages.status, o.refuseMessages.error);
      return true;
    }
    const at = now();
    const message: CustomerMessage = { id: nextMessageId(), fromSupport: false, authorLabel: 'Ada', body: fields.body ?? '', attachments: photos(ticket.id, files), createdAt: at };
    if (ticket.status === 'closed') ticket.timeline.push({ type: 'reopened', at });
    ticket.messages.push(message);
    ticket.status = 'needs_reply';
    await envelope(route, message, undefined, 201);
    return true;
  }
  if (one[2] === 'close' && method === 'POST') {
    ticket.status = 'closed';
    ticket.timeline.push({ type: 'closed', at: now() });
    await envelope(route, ticket);
    return true;
  }
  return false;
}

/**
 * Every network call the app can make, answered from fixtures. No backend, no
 * Worker: `installMocks` must be awaited before the first navigation, because
 * the session seed is an init script and the settings fetch is the app's very
 * first request.
 */
export async function installMocks(page: Page, options: InstallMocksOptions = {}): Promise<MockHandle> {
  const layout = options.layout ?? 'storefront';
  const profileFixture = read<ProfileFixture>('profile.json');
  const trackingFixture = read<TrackingFixture>('tracking.json');

  const state: MockState = {
    settings: options.settings ?? (() => {
      const s = read<StorefrontSettings>(`settings.${layout === 'webapp' ? 'menu' : layout}.json`);
      s.features.layout = layout;
      return s;
    })(),
    catalog: options.catalog ?? read<Catalog>('catalog.json'),
    quote: options.quote ?? read<Quote>('quote.json'),
    order: options.order ?? read<PublicOrder>('public-order.json'),
    profile: options.profile ?? clone(profileFixture.profile),
    redeemOptions: clone(profileFixture.redeemOptions),
    orders: clone(profileFixture.orders),
    orderDetail: clone(profileFixture.orderDetail),
    tracking: clone(trackingFixture.lookup),
    verification: clone(trackingFixture.verification),
    cart: { items: [], subtotal: 0, itemCount: 0 },
    disabled: false,
    attemptPolls: 0,
    requests: [],
    urls: [],
    checkouts: [],
    guestQuotes: [],
    quotes: [],
    servicePointSearches: [],
    servicePointProbes: 0,
    methods: [],
    txids: [],
    webappLogins: [],
    oidcCalls: [],
    botModes: [],
    pushDevices: [],
    pushPosts: [],
    pushDeletes: [],
    passwordCalls: [],
    codeCalls: [],
    pages: options.pages ?? {},
    pagesFail: options.pagesFail ?? null,
    text: options.text ?? null,
    textNull: options.textNull ?? false,
    denied: options.access?.denied ?? false,
    anonymousCatalogHits: 0,
    cancels: [],
    reviewPosts: [],
    paymentReads: 0,
    quoteUnavailable: options.partnerQuoteUnavailable ?? null,
    payGone: options.payRoutesGone ?? false,
    orderGone: false,
    support: {
      tickets: options.support ? clone(options.support.tickets ?? read<CustomerTicketDetail[]>('support-tickets.json')) : [],
      messagePosts: [],
      ticketPosts: [],
      gate: Promise.resolve(),
      releaseMessages: () => {},
    },
  };
  if (options.support?.holdMessages) state.support.gate = new Promise<void>((resolve) => { state.support.releaseMessages = resolve; });
  if (options.warehouses) state.settings = { ...state.settings, features: { ...state.settings.features, warehouseSelect: true, warehousePrompt: options.warehouses.prompt === true } };
  if (options.orderFixture) {
    const fixture = orderFixture(options.orderFixture, options.orderReference);
    state.orderDetail = fixture.detail;
    if (!options.order) state.order = fixture.payment;
  }
  options.tweakOrder?.(state.order);
  if (options.reviews) {
    state.settings = { ...state.settings, reviews: { enabled: true, maxLength: options.reviews.maxLength ?? 500 } };
    state.orderDetail.review = { canReview: options.reviews.canReview ?? !options.reviews.existing, existing: options.reviews.existing ?? null };
  }

  if (!options.faq?.older) state.settings = { ...state.settings, faq: { available: options.faq?.available ?? true } };

  if (options.maxOrderUnits !== undefined) state.settings = { ...state.settings, limits: { maxOrderUnits: options.maxOrderUnits } };

  // Only with the option: every other spec's settings (and DOM baselines) stay exactly as they were.
  if (options.support) state.settings = { ...state.settings, support: { enabled: options.support.enabled ?? true } };

  if (options.variationPicker !== undefined) state.settings = { ...state.settings, features: { ...state.settings.features, variationPicker: options.variationPicker } };

  options.tweakSettings?.(state.settings);
  options.tweakProfile?.(state.profile);
  options.tweakOrderDetail?.(state.orderDetail);
  if (options.paymentMethods) {
    state.quote = { ...clone(state.quote), paymentMethods: clone(options.paymentMethods) };
    for (const p of state.orderDetail.payments) {
      const named = options.paymentMethods.find((m) => m.method === p.method);
      if (named) p.methodLabel = named.displayName;
    }
  }
  if (options.access) {
    const { denied: _denied, ...asked } = options.access;
    state.settings.access = { ...state.settings.access!, ...asked };
    if (asked.registration === false) state.settings.features.guestCheckout = false;
  }
  const oidcOptions = options.telegramOidc === true ? {} : options.telegramOidc || null;
  if (oidcOptions) {
    state.settings.login.telegram = { available: true, botUsername: state.settings.login.telegram.botUsername ?? 'northbound_bot', oidc: true };
  }
  const passwordOptions: { resetByEmail?: boolean; resetByWhatsapp?: boolean; throttled?: boolean } | null =
    options.passwordLogin === true ? {} : options.passwordLogin || null;
  if (passwordOptions) {
    state.settings.login.password = {
      available: true,
      resetByEmail: passwordOptions.resetByEmail ?? false,
      resetByWhatsapp: passwordOptions.resetByWhatsapp ?? false,
    };
    state.profile.password ??= { ...NO_PASSWORD };
  }
  const codeOptions = options.codeLogin ?? null;
  if (codeOptions) {
    const phone = codeOptions.phone ?? 'verify';
    const email = codeOptions.email ?? 'verify';
    state.settings.login.phone = phone === 'off' ? { available: false, mode: null, channels: [], countries: codeOptions.countries ?? [] }
      : phone === 'whatsapp' ? { available: true, mode: 'whatsapp', channels: [], countries: codeOptions.countries ?? [] }
        : { available: true, mode: 'verify', channels: ['whatsapp', 'sms'], countries: codeOptions.countries ?? [] };
    state.settings.login.email = email === 'off' ? { available: false, mode: null } : { available: true, mode: email };
  }
  /**
   * Whether the order can still be paid or cancelled: pending, with no completed payment. An order the mock holds no
   * state for (the unpaid list's other entries) is open until it is cancelled.
   */
  const orderIsOpen = (reference: string): boolean => {
    if (state.cancels.includes(reference)) return false;
    const completed = (state.order.reference === reference && (state.order.payment?.activePayment?.status === 'completed' || state.order.status !== 'pending'))
      || (state.orderDetail.reference === reference && (state.orderDetail.status !== 'pending' || state.orderDetail.payments.some((p) => p.status === 'completed')));
    return !completed;
  };

  /**
   * What choosing a method does to the order, as the backend's selection does: an open payment for the chosen method
   * (replacing any earlier one), and a total that carries the method's fee. Both views of the order are updated, so a
   * reload shows what the selection left behind.
   */
  const applySelection = (selection: Record<string, unknown>, result: SelectPaymentResult): void => {
    const chosen = state.quote.paymentMethods.find((m) => m.method === selection.method);
    const option = chosen?.cryptoOptions?.find((o) => o.coin === selection.coin && o.network === selection.network);
    const fee = option ?? chosen;
    const detail = state.orderDetail;
    if (detail.reference === state.order.reference) {
      if (fee) {
        const total = Math.round((detail.subtotal + detail.shippingAmount - detail.discountAmount + fee.fee) * 100) / 100;
        detail.totalAmount = total;
        detail.outstandingBalance = total;
        state.order.totals = { ...state.order.totals, totalAmount: total, paymentFeeAmount: fee.fee, paymentFeeLabel: fee.fee ? fee.feeLabel : null };
      }
      detail.payments = [
        ...detail.payments.filter((p) => p.status === 'completed'),
        { method: result.method, methodLabel: chosen?.displayName ?? result.method, amount: detail.totalAmount, status: 'pending', createdAt: new Date().toISOString() },
      ];
    }
    if (!state.order.payment) return;
    state.order.payment.activePayment = {
      paymentId: result.paymentId, method: result.method, kind: result.kind, status: 'pending', checkoutUrl: result.checkoutUrl, canChange: true,
      ...(result.instructions ? { instructions: result.instructions, referenceMessage: result.referenceMessage ?? null, settlementAmount: result.settlementAmount ?? null, settlementCurrency: result.settlementCurrency ?? null } : {}),
    };
    if (result.crypto) {
      state.order.cryptoPayments = [{
        paymentId: result.paymentId, paymentStatus: 'pending', coin: result.crypto.coin, network: result.crypto.network,
        coinLabel: result.crypto.coinLabel, networkLabel: result.crypto.networkLabel, address: result.crypto.address,
        coinAmount: result.crypto.coinAmount, fiatAmount: result.crypto.fiatAmount, verificationStatus: 'pending', needsAttention: false, txidMasked: null,
      }];
    } else {
      state.order.cryptoPayments = [];
    }
  };

  /** Both cancel routes: the backend's `{ reference, status: 'cancelled' }`, or 409 `ORDER_NOT_CANCELLABLE:<reason>`. */
  const answerCancel = async (route: Route, reference: string): Promise<void> => {
    const known = [state.order.reference, state.orderDetail.reference, ...(options.unpaidOrders ?? []).map((o) => o.reference)];
    if (!known.includes(reference)) {
      await fail(route, 404, 'Order not found');
      return;
    }
    if (!orderIsOpen(reference)) {
      await fail(route, 409, 'ORDER_NOT_CANCELLABLE:not_pending');
      return;
    }
    const answer = options.cancelAnswers ?? 'ok';
    if (answer !== 'ok') {
      if (answer === 409) {
        // What the refusal means: money may be on its way, so the order says so from now on.
        if (state.orderDetail.reference === reference) { state.orderDetail.canCancel = false; state.orderDetail.cancelBlockedBy = 'bank_transfer'; }
        if (state.order.reference === reference && state.order.payment) { state.order.payment.canCancel = false; state.order.payment.cancelBlockedBy = 'bank_transfer'; }
        await fail(route, 409, 'ORDER_NOT_CANCELLABLE:bank_transfer');
      } else {
        await fail(route, answer, 'Something went wrong');
      }
      return;
    }
    state.cancels.push(reference);
    if (state.orderDetail.reference === reference) {
      state.orderDetail.status = 'cancelled';
      state.orderDetail.outstandingBalance = 0;
      state.orderDetail.canCancel = false;
      state.orderDetail.cancelBlockedBy = null;
    }
    for (const o of state.orders) if (o.reference === reference) { o.status = 'cancelled'; o.outstandingBalance = 0; }
    if (state.order.reference === reference) {
      state.order.status = 'cancelled';
      state.order.cryptoPayments = [];
      state.order.payment = { canPay: false, canCancel: false, cancelBlockedBy: null, payBy: null, activePayment: null };
    }
    await envelope(route, { reference, status: 'cancelled' });
  };

  const code = { channel: 'whatsapp' as string, masked: '', isNew: true, wrong: 0 };
  state.disabled = !state.settings.enabled;

  if (options.session) {
    await page.addInitScript(
      (seed: { token: string; customer: { id: number; nickname: string } }) => {
        window.localStorage.setItem(
          'sf-session-v1',
          JSON.stringify({ state: { token: seed.token, customer: seed.customer }, version: 0 }),
        );
      },
      { token: SESSION_TOKEN, customer: SESSION_CUSTOMER },
    );
  }

  // Nothing outside the dev server and the (shimmed) challenge script should
  // ever be reached — a real request would hang the run. Only exception: Google
  // Fonts when E2E_REAL_FONTS=1 (see externalRequestPolicy).
  await page.route(/^https?:\/\/(?!localhost:5199|challenges\.cloudflare\.com)/, (route) =>
    externalRequestPolicy(route.request().url()) === 'continue' ? route.continue() : route.abort(),
  );

  if (oidcOptions) {
    // Telegram itself: it approves at once and sends the browser straight back with a code and state.
    await page.route('https://oauth.telegram.org/**', (route) =>
      route.fulfill({ status: 302, headers: { location: `${ORIGIN}/auth/telegram/callback?code=e2e-code&state=e2e-state` }, body: '' }),
    );
  }

  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: TURNSTILE_SHIM }),
  );

  await page.route(`${ORIGIN}/media/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    // No branding logo on file, so the header falls back to the wordmark.
    if (path.startsWith('/media/settings/branding/')) {
      await route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
      return;
    }
    // A product's lab report file (the Worker's private, key-credentialed route).
    if (path.startsWith('/media/coas/')) {
      await route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'cache-control': 'private, max-age=300' }, body: '%PDF-1.4 e2e' });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL_PNG });
  });

  await page.route(`${ORIGIN}/api/**`, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\//, '');
    const method = route.request().method();
    state.requests.push(`${method} ${path}`);
    state.urls.push(`${method} ${path}${url.search}`);

    // The products the asked-for warehouse carries, or `undefined` for the default catalogue (no/unknown/default id).
    const carriedAt = ((): Set<number> | undefined => {
      const asked = Number(url.searchParams.get('warehouse'));
      const w = options.warehouses;
      if (!w || !Number.isInteger(asked) || asked <= 0) return undefined;
      const listed = w.list.find((x) => x.id === asked && !x.isDefault);
      return listed ? new Set(w.carries[asked] ?? []) : undefined;
    })();
    // The catalogue with a warehouse's own prices laid over it (the fixture's, where it lists none).
    const pricedAt = (warehouse: number, catalog: Catalog): Catalog => {
      const own = options.warehouses?.prices?.[warehouse];
      if (!own) return catalog;
      return { ...catalog, products: catalog.products.map((p) => (own[p.id] ? { ...p, price: own[p.id]!.price, pricingTiers: own[p.id]!.pricingTiers ?? [] } : p)) };
    };
    const askedWarehouse = Number(url.searchParams.get('warehouse'));
    const catalogAt = (): Catalog => {
      const narrowed = carriedAt ? { ...state.catalog, products: state.catalog.products.filter((p) => carriedAt.has(p.id)) } : state.catalog;
      return carriedAt ? pricedAt(askedWarehouse, narrowed) : narrowed;
    };

    // The kill switch: everything but the settings 503s.
    if (state.disabled && path !== 'storefront/settings') {
      await fail(route, 503, 'STOREFRONT_DISABLED');
      return;
    }

    if (path === 'storefront/settings' && method === 'GET') {
      await envelope(route, state.settings);
      return;
    }

    const pages = /^storefront\/pages\/(storefront|menu|webapp)$/.exec(path);
    if (pages && method === 'GET') {
      if (state.pagesFail) {
        await fail(route, state.pagesFail, state.pagesFail === 503 ? 'UNAVAILABLE' : 'Not found');
        return;
      }
      const set = state.pages[pages[1] as Layout] ?? null;
      if (state.textNull) {
        await envelope(route, { version: set ? 1 : 0, data: set, text: null });
        return;
      }
      if (!state.text) {
        await envelope(route, set ? { version: 1, data: set } : null);
        return;
      }
      const t = state.text;
      if (t.languages && t.languages.length > 0) {
        const served = pickLanguage(t.languages, url.searchParams.get('locale') ?? '');
        const isDefault = served === t.languages[0];
        const src = isDefault ? { shared: t.shared, layout: t.layout, formatLocale: t.formatLocale } : (t.byLocale?.[served] ?? {});
        await envelope(route, {
          version: set ? 1 : 0,
          data: set,
          text: {
            version: t.version ?? 1,
            locale: served,
            languages: t.languages,
            formatLocale: src.formatLocale ?? '',
            shared: src.shared ?? {},
            layout: src.layout?.[pages[1] as Layout] ?? {},
          },
        });
        return;
      }
      await envelope(route, {
        version: set ? 1 : 0,
        data: set,
        text: {
          version: t.version ?? 1,
          locale: t.locale ?? 'en',
          formatLocale: t.formatLocale ?? '',
          shared: t.shared ?? {},
          layout: t.layout?.[pages[1] as Layout] ?? {},
        },
      });
      return;
    }

    // Shop access: a refused customer is turned away from every personalised route that
    // shops or buys; the anonymous catalogue is closed to everyone unless the shop is public.
    if (state.denied && (/^storefront\/(catalog|cart)(\/|$)/.test(path) || (method === 'POST' && /^storefront\/checkout(\/quote)?$/.test(path)))) {
      await fail(route, 403, 'ACCESS_DENIED');
      return;
    }
    if (/^catalog(\/products\/\d+)?$/.test(path) && method === 'GET') {
      state.anonymousCatalogHits += 1;
      if (state.settings.access?.storefront !== 'public') {
        await fail(route, 401, 'LOGIN_REQUIRED');
        return;
      }
    }

    // The personalised routes (`fetchCatalog`/`fetchProduct` in `web/src/api/catalog.ts`
    // call these first whenever a session is seeded) share the anonymous
    // endpoints' payload shape, so they're served from the same fixture state.
    if ((path === 'catalog' || path === 'storefront/catalog') && method === 'GET') {
      await envelope(route, catalogAt());
      return;
    }

    // The warehouses a shopper may choose between; empty while the feature is off. A private shop
    // answers an anonymous visitor 401, as the backend does.
    if (path === 'storefront/warehouses' && method === 'GET') {
      if (state.settings.access?.storefront && state.settings.access.storefront !== 'public' && !route.request().headers()['authorization']) {
        await fail(route, 401, 'LOGIN_REQUIRED');
        return;
      }
      await envelope(route, options.warehouses?.groups ? { warehouses: options.warehouses.list, groups: options.warehouses.groups } : { warehouses: options.warehouses?.list ?? [] });
      return;
    }

    const product = /^(?:storefront\/)?catalog\/products\/(\d+)$/.exec(path);
    if (product && method === 'GET') {
      const found = catalogAt().products.find((p) => p.id === Number(product[1]));
      if (!found) {
        await fail(route, 404, 'Product not found');
        return;
      }
      await envelope(route, found);
      return;
    }

    if (path === 'storefront/cart') {
      if (method === 'GET') {
        // At a chosen warehouse the same lines are re-read there, uncarried ones flagged.
        await envelope(route, carriedAt ? buildCart(state.cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity })), pricedAt(askedWarehouse, state.catalog), carriedAt) : state.cart);
        return;
      }
      if (method === 'PUT') {
        const items = (body(route).items ?? []) as CartLineInput[];
        state.cart = buildCart(items, state.catalog);
        await envelope(route, carriedAt ? buildCart(items, pricedAt(askedWarehouse, state.catalog), carriedAt) : state.cart);
        return;
      }
      if (method === 'DELETE') {
        state.cart = { items: [], subtotal: 0, itemCount: 0 };
        await envelope(route, state.cart);
        return;
      }
    }

    if (path === 'storefront/service-points' && method === 'GET') {
      const query = new URL(route.request().url()).searchParams;
      const postalCode = query.get('postalCode');
      const country = query.get('country');
      const answer = options.servicePoints ?? DEFAULT_SERVICE_POINTS;
      const carrier = query.get('carrier') ?? undefined;
      if (postalCode) state.servicePointSearches.push({ country, postalCode, carrier });
      else state.servicePointProbes += 1;
      if (typeof answer === 'number') {
        await route.fulfill({ status: answer, contentType: 'application/json', body: JSON.stringify({ success: false, data: null, error: 'Service point search is temporarily unavailable. Please try again.' }) });
        return;
      }
      // Only the asked country's points: a client that searches the wrong country finds nothing.
      const here = answer.filter((p) => p.country === country);
      const networks = options.servicePointNetworks ?? [...new Set(here.map((p) => p.carrier))].slice(0, 1);
      await envelope(route, { available: here.length > 0, carriers: networks, points: postalCode ? here.filter((p) => !carrier || networks.length < 2 || p.carrier === carrier) : [] });
      return;
    }

    if ((path === 'storefront/checkout/quote' || path === 'storefront/checkout/guest/quote') && method === 'POST') {
      const asked = body(route);
      if (path.includes('guest')) state.guestQuotes.push(asked);
      else state.quotes.push(asked);
      if (state.quoteUnavailable) {
        await envelope(route, { ...state.quote, paymentMethods: [], paymentMethodsUnavailable: state.quoteUnavailable });
        return;
      }
      const lined = options.warehouses?.prices ? requoteLines(state.quote, asked, pricedAt(Number(asked.warehouseId), state.catalog)) : state.quote;
      const perWarehouse = options.warehouses?.quoteShipping;
      if (perWarehouse) {
        // Like the backend: only the asked warehouse's own methods (the fixture's at one that lists none), and a method of
        // another list is refused. The shipping amount and the totals follow the method chosen.
        const list = perWarehouse[Number(asked.warehouseId)] ?? lined.shippingOptions;
        const chosen = asked.shippingOptionId == null ? undefined : list.find((o) => o.id === asked.shippingOptionId);
        if (asked.shippingOptionId != null && !chosen) {
          await fail(route, 422, 'The selected shipping option is not available for this order');
          return;
        }
        const shippingAmount = chosen?.price ?? 0;
        const total = Math.round((lined.subtotal + shippingAmount) * 100) / 100;
        await envelope(route, quoteFor({ ...lined, shippingOptions: list, selectedShippingOptionId: chosen?.id ?? null, shippingAmount, grandTotal: total, amountDue: total }, asked));
        return;
      }
      await envelope(route, quoteFor(lined, asked));
      return;
    }

    if ((path === 'storefront/checkout' || path === 'storefront/checkout/guest') && method === 'POST') {
      state.checkouts.push(body(route));
      const result: CheckoutResult = {
        reference: options.checkoutReference ?? ORDER_REF,
        publicUrl: `${ORIGIN}/order/${ORDER_REF}/${ORDER_KEY}`,
        status: 'pending',
        total: 46.03,
        payment: options.checkoutPayment ?? {
          type: 'crypto',
          paymentId: 9001,
          method: 'crypto_static',
          coin: 'usdt',
          network: 'polygon',
          coinLabel: 'USDT',
          networkLabel: 'Polygon',
          address: '0xE2E1a2b3c4d5e6f7089aabbccddeeff0011223344',
          coinAmount: '46.030000',
          fiatAmount: 46.03,
          qrData: 'polygon:0xE2E1a2b3c4d5e6f7089aabbccddeeff0011223344?amount=46.03',
          walletLinks: [],
        },
      };
      await envelope(route, result);
      return;
    }

    if (path === 'storefront/checkout/last-details' && method === 'GET') {
      if (!route.request().headers()['authorization']) {
        await fail(route, 401, 'Unauthorized');
        return;
      }
      if (options.lastDetails === undefined) {
        await fail(route, 404, 'Not found');
        return;
      }
      await envelope(route, { details: options.lastDetails });
      return;
    }

    // Declared before `storefront/orders/:ref`, which would read "unpaid" as a reference.
    if (path === 'storefront/orders/unpaid' && method === 'GET') {
      if (!route.request().headers()['authorization']) {
        await fail(route, 401, 'Unauthorized');
        return;
      }
      await envelope(route, (options.unpaidOrders ?? []).filter((o) => orderIsOpen(o.reference)).slice(0, 5));
      return;
    }

    // The customer's own pay routes: the same payment view the removed key-based routes served, on the session.
    const ownPay = /^storefront\/orders\/([^/]+)\/(payment|payment-options|payment-method|crypto-txid)$/.exec(path);
    if (ownPay) {
      const [, askedRef, tail] = ownPay;
      if (!route.request().headers()['authorization']) {
        await fail(route, 401, 'Unauthorized');
        return;
      }
      if (state.payGone || decodeURIComponent(askedRef!) !== state.order.reference) {
        if (state.payGone) state.orderGone = true;
        await fail(route, 404, 'Order not found');
        return;
      }
      if (tail === 'payment' && method === 'GET') {
        if (options.partnerPending) {
          state.paymentReads += 1;
          const resolveOn = options.partnerPending.resolveOnRead;
          const base = state.order.payment!;
          const view: PublicOrder = resolveOn !== null && state.paymentReads >= resolveOn
            ? { ...state.order, payment: { ...base, canPay: true, activePayment: { paymentId: 9005, method: 'stripe', kind: 'gateway', status: 'pending', checkoutUrl: `https://pay.example.invalid/checkout/${state.order.reference}`, canChange: false, settlementAmount: 43.65, settlementCurrency: 'EUR' } } }
            : { ...state.order, payment: { ...base, canPay: true, activePayment: null, partnerPending: true } };
          await envelope(route, view);
          return;
        }
        await envelope(route, state.order);
        return;
      }
      if (tail === 'payment-options' && method === 'GET') {
        // An order that is no longer open has nothing left to choose.
        const methods: PaymentMethod[] = orderIsOpen(state.order.reference) ? state.quote.paymentMethods : [];
        await envelope(route, methods);
        return;
      }
      if (tail === 'payment-method' && method === 'POST') {
        const selection = body(route);
        state.methods.push(selection);
        if (options.refuseMethodSelection) {
          await fail(route, 422, 'That payment method is not available for this order');
          return;
        }
        if (options.conflictMethodSelection) {
          await fail(route, 409, 'Another payment is already open on this order');
          return;
        }
        const chosen = state.quote.paymentMethods.find((m) => m.method === selection.method);
        if (chosen?.type === 'gateway') {
          // A hosted checkout: the order now has an open gateway payment, as the backend's would.
          const checkoutUrl = `https://pay.example.invalid/checkout/${state.order.reference}`;
          const hosted: SelectPaymentResult = { paymentId: 9003, method: chosen.method, kind: 'gateway', status: 'pending', checkoutUrl, crypto: null };
          applySelection(selection, hosted);
          await envelope(route, hosted);
          return;
        }
        if (chosen?.type === 'offline') {
          // A bank transfer: attached like the rest, answering the account details and the shop's reference wording.
          const bank: SelectPaymentResult = {
            paymentId: 9004, method: chosen.method, kind: 'other', status: 'pending', checkoutUrl: null, crypto: null,
            instructions: chosen.details ?? {}, referenceMessage: chosen.referenceMessage ?? null, settlementAmount: null, settlementCurrency: null,
          };
          applySelection(selection, bank);
          await envelope(route, bank);
          return;
        }
        const result: SelectPaymentResult = {
          paymentId: 9002,
          method: String(selection.method ?? 'crypto_static'),
          kind: 'crypto',
          status: 'pending',
          checkoutUrl: null,
          crypto: {
            coin: String(selection.coin ?? 'usdt'),
            network: String(selection.network ?? 'polygon'),
            coinLabel: 'USDT',
            networkLabel: 'Polygon',
            address: '0xE2E1a2b3c4d5e6f7089aabbccddeeff0011223344',
            coinAmount: '46.030000',
            fiatAmount: 46.03,
            verificationStatus: 'pending',
          },
        };
        applySelection(selection, result);
        await envelope(route, result);
        return;
      }
      if (tail === 'crypto-txid' && method === 'POST') {
        const submitted = body(route);
        state.txids.push(submitted);
        const payment = state.order.cryptoPayments?.[0];
        if (payment) {
          payment.verificationStatus = 'checking';
          payment.txidMasked = maskTxid(String(submitted.txid ?? ''));
        }
        await envelope(route, { verificationStatus: 'checking' });
        return;
      }
    }

    const ownCancel = /^storefront\/orders\/([^/]+)\/cancel$/.exec(path);
    if (ownCancel && method === 'POST') {
      if (!route.request().headers()['authorization']) {
        await fail(route, 401, 'Unauthorized');
        return;
      }
      await answerCancel(route, decodeURIComponent(ownCancel[1]!));
      return;
    }

    if (path === 'storefront/orders' && method === 'GET') {
      const meta: PageMeta = {
        page: 1,
        limit: 10,
        totalItems: state.orders.length,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      };
      await envelope(route, state.orders, meta);
      return;
    }

    // Declared before `storefront/orders/:ref`, which would read "reviewable" as a reference.
    if (path === 'storefront/orders/reviewable' && method === 'GET') {
      if (!route.request().headers()['authorization']) {
        await fail(route, 401, 'Unauthorized');
        return;
      }
      const asked = options.reviews?.reviewable;
      if (typeof asked === 'number') {
        await fail(route, asked, 'Not found');
        return;
      }
      await envelope(route, { orders: asked ?? [] });
      return;
    }

    if (options.support && path.startsWith('storefront/support/')) {
      if (await handleSupport(route, path.slice('storefront/support/'.length), method, url, state, options.support)) return;
    }

    if (path === 'storefront/faq' && method === 'GET') {
      if (options.faq?.older) {
        await fail(route, 404, 'Not found');
        return;
      }
      if (options.faq?.status) {
        await fail(route, options.faq.status, options.faq.message ?? 'Error');
        return;
      }
      // A warehouse with its own FAQ answers its own sections (none at all when that FAQ has nothing readable).
      const own = options.warehouses?.faqs?.[Number(url.searchParams.get('warehouse'))];
      if (own) {
        await envelope(route, { sections: own });
        return;
      }
      const available = options.faq?.available ?? true;
      await envelope(route, { sections: available ? (options.faq?.sections ?? DEFAULT_FAQ) : [] });
      return;
    }

    if (path === 'storefront/reviews' && method === 'GET') {
      const all = options.reviews?.list ?? [];
      const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20));
      const average = all.length ? all.reduce((sum, r) => sum + r.rating, 0) / all.length : null;
      const totalPages = Math.ceil(all.length / limit);
      await envelope(
        route,
        { stats: { average, count: all.length }, reviews: all.slice((page - 1) * limit, page * limit) },
        { page, limit, totalItems: all.length, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
      );
      return;
    }

    const reviewPost = /^storefront\/orders\/([^/]+)\/review$/.exec(path);
    if (reviewPost && method === 'POST') {
      if (!route.request().headers()['authorization']) {
        await fail(route, 401, 'Unauthorized');
        return;
      }
      const sent = body(route);
      state.reviewPosts.push(sent);
      const answer = options.reviews?.submit ?? 'ok';
      if (answer !== 'ok') {
        await fail(route, answer, options.reviews?.submitError ?? 'The review could not be saved');
        return;
      }
      const review: OrderReviewRecord = { rating: Number(sent.rating), comment: typeof sent.comment === 'string' ? sent.comment : null, status: 'pending', createdAt: '2026-08-30T10:00:00.000Z' };
      state.orderDetail.review = { canReview: false, existing: review };
      await envelope(route, { review }, undefined, 201);
      return;
    }

    const orderDetail = /^storefront\/orders\/([^/]+)$/.exec(path);
    if (orderDetail && method === 'GET') {
      if (state.orderGone || orderDetail[1] !== state.orderDetail.reference) {
        await fail(route, 404, 'Order not found');
        return;
      }
      await envelope(route, state.orderDetail);
      return;
    }

    if (path === 'storefront/profile' && method === 'GET') {
      await envelope(route, { ...state.profile, shopAccess: !state.denied });
      return;
    }

    if (path === 'storefront/profile/redeem-options' && method === 'GET') {
      await envelope(route, state.redeemOptions);
      return;
    }

    if (path === 'storefront/profile/redeem' && method === 'POST') {
      await envelope(route, {
        pointsDeducted: 500,
        creditAwarded: 5,
        newPointsBalance: 740,
        newCreditBalance: 17.5,
      });
      return;
    }

    if (path === 'storefront/profile/referral-code' && method === 'POST') {
      await envelope(route, { referrerNickname: 'Bea' });
      return;
    }

    // Web push (STOREFRONT.md 3.14). The list marks the device whose endpoint the page sent as `current`.
    if (path === 'storefront/push/subscriptions') {
      if (method === 'POST') {
        const posted = body(route);
        state.pushPosts.push(posted);
        const id = 100 + state.pushPosts.length;
        state.pushDevices.push({ id, endpoint: String(posted.endpoint), deviceLabel: 'Chrome on Android', createdAt: '2026-08-24T09:00:00.000Z' });
        await envelope(route, { id, deviceLabel: 'Chrome on Android' }, undefined, 201);
        return;
      }
      if (method === 'GET') {
        const endpoint = url.searchParams.get('endpoint');
        await envelope(route, { devices: state.pushDevices.map((d) => ({ id: d.id, deviceLabel: d.deviceLabel, createdAt: d.createdAt, current: endpoint !== null && d.endpoint === endpoint })) });
        return;
      }
      if (method === 'DELETE') {
        const endpoint = String(body(route).endpoint ?? '');
        state.pushDeletes.push({ endpoint });
        state.pushDevices = state.pushDevices.filter((d) => d.endpoint !== endpoint);
        await route.fulfill({ status: 204 });
        return;
      }
    }
    const pushDevice = /^storefront\/push\/subscriptions\/(\d+)$/.exec(path);
    if (pushDevice && method === 'DELETE') {
      const id = Number(pushDevice[1]);
      state.pushDeletes.push({ id });
      state.pushDevices = state.pushDevices.filter((d) => d.id !== id);
      await route.fulfill({ status: 204 });
      return;
    }

    if (path === 'storefront/auth/telegram-webapp' && method === 'POST') {
      state.webappLogins.push(body(route));
      if (options.telegramAuthFails) {
        await fail(route, 401, 'Telegram web app session expired');
        return;
      }
      const result: LoginResult = { token: SESSION_TOKEN, customer: SESSION_CUSTOMER };
      await envelope(route, result);
      return;
    }

    if (path === 'storefront/account/bot-mode' && method === 'POST') {
      state.botModes.push(body(route));
      await envelope(route, { classic: body(route).classic === true });
      return;
    }

    if (path === 'storefront/auth/telegram/oidc/start' && method === 'POST') {
      state.oidcCalls.push({ route: 'start', body: body(route) });
      await envelope(route, { url: 'https://oauth.telegram.org/auth?state=e2e-state' });
      return;
    }

    if (path === 'storefront/auth/telegram/oidc/complete' && method === 'POST') {
      state.oidcCalls.push({ route: 'complete', body: body(route) });
      if (oidcOptions?.completeFails) {
        await fail(route, oidcOptions.completeFails.status, oidcOptions.completeFails.error);
        return;
      }
      const returnTo = state.oidcCalls.find((c) => c.route === 'start')?.body.returnTo ?? null;
      await envelope(route, { token: SESSION_TOKEN, customer: SESSION_CUSTOMER, returnTo });
      return;
    }

    const codeRoute = /^storefront\/auth\/code\/(email\/send|email|phone|resend|verify)$/.exec(path);
    if (codeRoute && method === 'POST' && codeOptions) {
      const asked = body(route);
      const which = codeRoute[1]!;
      state.codeCalls.push({ route: which, body: asked });
      const sends = which !== 'verify';
      if (sends && codeOptions.down) { await fail(route, 503, 'CODE_SERVICE_UNAVAILABLE'); return; }
      const sent = (channel: string, masked: string) => {
        code.channel = channel;
        code.masked = masked;
        code.wrong = 0;
        return { next: 'code', attemptId: 'code-attempt-1', channel, maskedTo: masked, resendAfter: 60 };
      };
      switch (which) {
        case 'email':
        case 'email/send': {
          const address = String(asked.email ?? '');
          code.isNew = address !== PASSWORD_ACCOUNT.email;
          if (which === 'email' && address === PASSWORD_ACCOUNT.email) { await envelope(route, { next: 'password' }); return; }
          await envelope(route, sent('email', `${address.slice(0, 1)}•••@${address.split('@')[1] ?? ''}`));
          return;
        }
        case 'phone': {
          const channel = String(asked.channel ?? '');
          if ((codeOptions.unavailableChannels ?? []).includes(channel as 'whatsapp' | 'sms')) { await fail(route, 400, 'CODE_CHANNEL_UNAVAILABLE'); return; }
          // The backend's normalisePhone (libphonenumber, GB) turns +4407700900123 into +447700900123; mirror it.
          code.isNew = String(asked.phone ?? '').replace(/^\+440/, '+44') !== PASSWORD_ACCOUNT.phone;
          await envelope(route, sent(channel, '+44 ••• ••• 123'));
          return;
        }
        case 'resend': {
          const channel = asked.channel ? String(asked.channel) : code.channel;
          if ((codeOptions.unavailableChannels ?? []).includes(channel as 'whatsapp' | 'sms')) { await fail(route, 400, 'CODE_CHANNEL_UNAVAILABLE'); return; }
          const keep = code.wrong;
          const answer = sent(channel, code.masked);
          code.wrong = keep;
          await envelope(route, answer);
          return;
        }
        default: {
          if (codeOptions.expired) { await fail(route, 400, 'CODE_EXPIRED'); return; }
          if (codeOptions.verifyError === 'tooManyTries') { await fail(route, 400, 'CODE_TOO_MANY_TRIES'); return; }
          if (codeOptions.verifyError === 'rateLimited') { await fail(route, 429, 'CODE_RATE_LIMITED'); return; }
          if (String(asked.code) === '123456') {
            if (code.isNew && state.settings.access?.registration === false) { await fail(route, 403, 'REGISTRATION_CLOSED'); return; }
            await envelope(route, { status: 'signed_in', token: SESSION_TOKEN, customer: SESSION_CUSTOMER, isNew: code.isNew });
            return;
          }
          const remaining = Math.max(0, 3 - code.wrong);
          code.wrong += 1;
          await envelope(route, { status: 'incorrect', attemptsRemaining: remaining });
          return;
        }
      }
    }

    if (path === 'storefront/auth/whatsapp/start' && method === 'POST') {
      state.attemptPolls = 0;
      const start: WhatsappStart = {
        attemptId: 'attempt-e2e-1',
        attemptSecret: 'secret-e2e-1',
        code: 'NB-4417',
        waLink: 'https://wa.me/447700900123?text=NB-4417',
        expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      };
      await envelope(route, start);
      return;
    }

    if (/^storefront\/auth\/attempts\/[^/]+$/.test(path) && method === 'GET') {
      state.attemptPolls += 1;
      await envelope(route, {
        status: state.attemptPolls > PENDING_POLLS ? 'completed' : 'pending',
      });
      return;
    }

    if (path === 'storefront/auth/whatsapp/complete' && method === 'POST') {
      const result: LoginResult = { token: SESSION_TOKEN, customer: SESSION_CUSTOMER };
      await envelope(route, result);
      return;
    }

    const passwordRoute = `${method} ${path}`;
    if (/^(POST storefront\/auth\/(password\/(signup|login|forgot|reset\/check|reset)|email\/(verification|verify))|PUT storefront\/account\/password)$/.test(passwordRoute)) {
      const asked = body(route);
      state.passwordCalls.push({ route: passwordRoute, body: asked, authorization: route.request().headers()['authorization'] ?? null });
      const session: LoginResult = { token: SESSION_TOKEN, customer: SESSION_CUSTOMER };
      // libphonenumber drops the trunk zero after +44; the mock does the same so "07700 900123" under GB matches the account.
      const phone = String(asked.phone ?? '').replace(/^\+440/, '+44');
      const known = asked.email === PASSWORD_ACCOUNT.email || phone === PASSWORD_ACCOUNT.phone;
      switch (passwordRoute) {
        case 'POST storefront/auth/password/signup':
          if (state.settings.access?.registration === false) await fail(route, 403, 'REGISTRATION_CLOSED');
          else if (known) await fail(route, 409, "That email or phone can't be used to create an account. Try signing in or resetting your password.");
          else await envelope(route, session, undefined, 201);
          return;
        case 'POST storefront/auth/password/login':
          if (passwordOptions?.throttled) await fail(route, 429, 'Too many requests');
          else if (known && asked.password === PASSWORD_ACCOUNT.password) await envelope(route, session);
          else await fail(route, 401, 'Invalid credentials');
          return;
        case 'POST storefront/auth/password/forgot':
          await envelope(route, { ok: true });
          return;
        case 'POST storefront/auth/password/reset/check': {
          const check: ResetCheck = asked.token === RESET_TOKENS.reset ? { valid: true, mode: 'reset' }
            : asked.token === RESET_TOKENS.set ? { valid: true, mode: 'set' } : { valid: false, mode: null };
          await envelope(route, check);
          return;
        }
        case 'POST storefront/auth/password/reset':
          if (asked.token === RESET_TOKENS.used || (asked.token !== RESET_TOKENS.reset && asked.token !== RESET_TOKENS.set)) await fail(route, 400, 'RESET_LINK_INVALID');
          else if (String(asked.password ?? '').length < 8) await fail(route, 422, 'Password must be at least 8 characters');
          else await envelope(route, session);
          return;
        case 'PUT storefront/account/password': {
          if (!route.request().headers()['authorization']) {
            await fail(route, 401, 'Unauthorized');
            return;
          }
          const hasIdentity = state.profile.identities.email || state.profile.identities.whatsapp;
          if (hasIdentity && (asked.email || asked.phone)) {
            await fail(route, 422, 'Email and phone cannot be changed here');
            return;
          }
          if (state.profile.password?.set && asked.currentPassword !== PASSWORD_ACCOUNT.password) {
            await fail(route, 422, 'CURRENT_PASSWORD_INCORRECT');
            return;
          }
          state.profile.password = {
            ...(state.profile.password ?? NO_PASSWORD), set: true,
            loginEmail: state.profile.password?.loginEmail ?? (asked.email ? String(asked.email) : null),
          };
          await envelope(route, { ok: true });
          return;
        }
        case 'POST storefront/auth/email/verification':
          await envelope(route, { ok: true });
          return;
        case 'POST storefront/auth/email/verify':
          if (asked.token === VERIFY_TOKENS.ok) {
            state.profile.password = { ...(state.profile.password ?? NO_PASSWORD), emailVerified: true };
            await envelope(route, { ok: true });
          } else if (asked.token === VERIFY_TOKENS.other) {
            await fail(route, 403, 'Forbidden');
          } else {
            await fail(route, 400, 'VERIFY_LINK_INVALID');
          }
          return;
      }
    }

    if (path === 'storefront/auth/logout' && method === 'POST') {
      await envelope(route, null);
      return;
    }

    if (path === 'storefront/tracking' && method === 'POST') {
      const reference = String(body(route).reference ?? '');
      if (reference !== state.tracking.reference) {
        await fail(route, 404, 'Order not found');
        return;
      }
      await envelope(route, state.tracking);
      return;
    }

    const verify = /^verify\/([^/]+)\/(\d+)$/.exec(path);
    if (verify && method === 'GET') {
      if (verify[1] !== 'AB3D-SKU12' || verify[2] !== '123456') {
        await fail(route, 404, 'Not found');
        return;
      }
      await envelope(route, state.verification);
      return;
    }

    await fail(route, 404, `Unmocked route: ${method} ${path}`);
  });

  return {
    state,
    closeShop: () => {
      state.settings = { ...state.settings, enabled: false };
      state.disabled = true;
    },
    requests: () => [...state.requests],
  };
}

/**
 * The fixture catalogue plus two product families (invented), for the variation picker:
 * - Ridge Tea (parent 700): complete, Size (dropdown) × Pack (buttons), ids 201–204. Large + Case of 12 (204) is sold out.
 * - Lantern Jar (parent 710): incomplete, ids 211–213; Large + Triple does not exist.
 * Product 101 (Alpine Extract 10ml) stays the plain, unrelated product.
 */
export function variationCatalog(): Catalog {
  const base = read<Catalog>('catalog.json');
  const template = base.products[0]!;
  const option = (typeId: number, name: string, display: 'dropdown' | 'buttons', value: string) => ({ typeId, name, display, value });
  const member = (id: number, parentId: number, parentName: string, name: string, sortOrder: number, price: number, options: Product['options'], extra: Partial<Product> = {}): Product => ({
    ...template, id, sku: `VAR-${id}`, name, displayName: `${parentName} ${name}`, shortDisplayName: null, description: null, provenance: null,
    sortOrder, price, pricingTiers: [], upsellProductIds: [], imageProductId: null, parentId, parentName, options, ...extra,
  });
  const tea = (id: number, size: string, pack: string, price: number, extra: Partial<Product> = {}) =>
    member(id, 700, 'Ridge Tea', `${size} ${pack}`, 50 + (id - 201), price, [option(1, 'Size', 'dropdown', size), option(2, 'Pack', 'buttons', pack)], extra);
  const jar = (id: number, size: string, pack: string, price: number) =>
    member(id, 710, 'Lantern Jar', `${size} ${pack}`, 60 + (id - 211), price, [option(1, 'Size', 'dropdown', size), option(2, 'Pack', 'buttons', pack)]);
  return {
    ...base,
    products: [
      ...base.products,
      tea(201, 'Small', 'Single', 6), tea(202, 'Small', 'Case of 12', 48), tea(203, 'Large', 'Single', 9), tea(204, 'Large', 'Case of 12', 72, { inStock: false }),
      jar(211, 'Small', 'Single', 14), jar(212, 'Small', 'Triple', 36), jar(213, 'Large', 'Single', 22),
    ],
  };
}
