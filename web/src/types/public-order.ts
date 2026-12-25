// Shape of the order's payment view, as the session route returns it
// (GET /api/v1/storefront/orders/:reference/payment): what is owed, the active payment, the crypto payments
// and the cancel flags. The account order itself (`OrderDetail`, in orders.ts) is a different payload.

export type PublicOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'partially_shipped'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'refunded';

export type ShipmentStatus = 'shipped' | 'in_transit' | 'delivered' | 'returned';

export interface OrderItem {
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  isPreorder: boolean;
  /** Absent from a backend that predates promotions. */
  promotionDiscount?: number;
}

export interface OrderTotals {
  subtotal: number;
  shippingAmount: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  /** Signed provider adjustment included in totalAmount. Optional: absent from older backends. */
  paymentFeeAmount?: number;
  /** Line label, e.g. 'Crypto discount'. Null when there is no adjustment. */
  paymentFeeLabel?: string | null;
  /** The part of `discountAmount` that came from automatic promotions (the order's coupon/other discount is the difference). */
  promotionDiscount?: number;
  promotions?: PublicOrderPromotion[];
}

export interface PublicOrderPromotion { label: string; amount: number }

export interface ShippingAddress {
  firstName: string;
  surname: string;
  addressLine1: string;
  addressLine2: string | null;
  addressLine3: string | null;
  city: string;
  county: string | null;
  zip: string;
  country: string;
  /** The collection point this order goes to; absent on an older backend. */
  servicePoint?: { name: string; carrier: string } | null;
}

export interface Shipment {
  status: ShipmentStatus;
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  trackingStatusDescription: string | null;
  shippedAt: string | null; // ISO 8601
  deliveredAt: string | null; // ISO 8601
}

export interface PublicCryptoPayment {
  paymentId: number;
  paymentStatus: string | null; // 'pending' | 'completed' | 'cancelled' | 'failed' | ...
  coin: string;
  network: string;
  coinLabel: string; // e.g. 'USDT', or 'Stablecoin (USDT/USDC)' for a merged option
  /** Every coin this option takes. Absent or null: `coin` alone (BTC, LTC, or an older backend). */
  acceptedCoins?: string[] | null;
  /** Short form of `coinLabel`, for beside an amount: "USDT/USDC". Absent on an older backend. */
  coinUnit?: string;
  networkLabel: string; // e.g. 'Polygon'
  address: string; // static deposit address
  coinAmount: string | number; // exact amount to send, already display-rounded
  fiatAmount: number;
  verificationStatus: string; // 'pending' | 'checking' | 'confirmed' | 'needs_review'
  needsAttention: boolean; // true when needs_review
  txidMasked: string | null; // '1a2b3c…d4e5f6' once submitted
}

export type PaymentKind = 'gateway' | 'crypto' | 'other';

export interface ActivePayment {
  paymentId: number;
  method: string; // backend gateway name
  kind: PaymentKind;
  status: string; // 'pending' | 'completed' | 'failed' | 'refunded'
  checkoutUrl: string | null; // gateway payments only
  canChange: boolean; // false once a crypto txid is submitted
  /** What to actually send when the gateway settles in another currency than
   *  the store's (e.g. GBP for a UK bank transfer from a USD store), quoted once
   *  when the payment was created. Null when no conversion applies; absent from
   *  backends that predate the quote. */
  settlementAmount?: number | null;
  settlementCurrency?: string | null;
  /** Manual bank payments only: the account details (label to value) and the shop's wording for the transfer
   *  reference. Null or absent otherwise, and on a backend that predates them. */
  instructions?: Record<string, string> | null;
  referenceMessage?: string | null;
}

export type CancelBlockedBy = 'paid' | 'bank_transfer' | 'crypto_submitted';

export interface OrderPaymentState {
  canPay: boolean;
  /** Absent on a backend that predates customer cancel. */
  canCancel?: boolean;
  cancelBlockedBy?: CancelBlockedBy | null;
  payBy: string | null; // ISO 8601 auto-cancel deadline
  activePayment: ActivePayment | null;
  /** True while a payment the shopper chose is still being created with a dropship partner (then `activePayment` is null). Absent otherwise. */
  partnerPending?: true;
}

export interface PublicOrder {
  reference: string;
  status: PublicOrderStatus;
  createdAt: string; // ISO 8601
  deliveredAt: string | null; // ISO 8601
  isPreorder: boolean;
  currency: string; // ISO 4217, e.g. "GBP"
  items: OrderItem[];
  totals: OrderTotals;
  shippingAddress: ShippingAddress | null;
  shipments: Shipment[];
  /** Static-crypto payments on this order. Optional: absent from older backends. */
  cryptoPayments?: PublicCryptoPayment[];
  /** Payment state + deadline. Optional: absent from older backends. */
  payment?: OrderPaymentState;
}

export type CryptoTxidVerification = 'confirmed' | 'checking' | 'needs_review';
export interface SelectPaymentResult {
  paymentId: number; method: string; kind: 'gateway' | 'crypto' | 'other'; status: string; checkoutUrl: string | null;
  crypto: { coin: string; acceptedCoins?: string[] | null; coinUnit?: string; network: string; coinLabel: string; networkLabel: string; address: string; coinAmount: string; fiatAmount: number; verificationStatus: string } | null;
  /** A manual bank payment (`kind: 'other'`) only; null/absent otherwise. */
  instructions?: Record<string, string> | null;
  referenceMessage?: string | null;
  settlementAmount?: number | null;
  settlementCurrency?: string | null;
}
