import { Link } from 'react-router';
import { useSettings } from '@/app/settings.ts';
import { accountOrderPath } from '@/features/checkout/outcome.ts';
import { selectIsLoggedIn, useSessionStore } from '@/stores/session.ts';
import { ContactLinks } from '@/components/ContactLinks.tsx';
import { ArrowUpRightIcon, CheckIcon, CloseIcon, TelegramIcon, WhatsAppIcon } from '@/components/icons.tsx';
import { orderChatMessage, orderInquiryMessage } from '@/lib/chat-links.ts';
import { isTelegramWebApp, openExternalLink } from '@/lib/telegram-webapp.ts';
import { CryptoPaymentCard } from '@/features/order-status/CryptoPaymentCard.tsx';
import { submitGuestCryptoTxid } from '@/api/orders.ts';
import { TransferDetails } from '@/features/order-status/TransferDetails.tsx';
import { PushOrderPart } from '@/features/push/PushOptIn.tsx';
import { ReferenceRow } from '@/features/payment-redirect/ReferenceRow.tsx';
import type { PublicCryptoPayment } from '@/types/public-order.ts';
import { PaymentFamily, type PaymentData } from '@/builder/family-payment.ts';
import type { FamilyValue, PartViewProps } from '@/builder/parts.ts';
import type { SlotRender } from '@/builder/define.ts';
import { useText } from '@/text/runtime.tsx';
import classes from '@/features/payment-redirect/PaymentRedirect.module.css';

/** The one slot every payment container renders (spec §5.6). */
export interface PaymentSlots { content: SlotRender }

/** The way to an order for someone who placed it signed out: sign in with the same contact, land on the order. */
export const signInToOrder = (reference: string) => `/login?returnTo=${encodeURIComponent(accountOrderPath(reference))}`;

/** The sign-in link to offer on a payment page, or null when there is nothing to offer (signed in, accounts off, no order). */
export function useSignInTarget(orderRef: string | null): string | null {
  const loggedIn = useSessionStore(selectIsLoggedIn);
  const { features } = useSettings();
  return !loggedIn && features.accounts && orderRef ? signInToOrder(orderRef) : null;
}

// Views of the payment parts: the v0.7.0 JSX of the three pages, branching on `data.kind`.

function MarkView({ styleAttrs }: PartViewProps) {
  const { kind } = PaymentFamily.useData();
  return kind === 'cancel' ? (
    <span className={`${classes.ring} ${classes.ringWarn}`} aria-hidden {...styleAttrs}>
      <CloseIcon size={18} />
    </span>
  ) : (
    <span className={`${classes.ring} ${classes.ringSuccess}`} aria-hidden {...styleAttrs}>
      <CheckIcon size={20} />
    </span>
  );
}

function EyebrowView({ styleAttrs }: PartViewProps) {
  const { kind } = PaymentFamily.useData();
  const { t } = useText();
  const text = kind === 'success' ? t('payment.success.eyebrow') : kind === 'cancel' ? t('payment.cancel.eyebrow') : t('payment.placed.eyebrow');
  return (
    <p className={classes.eyebrow} data-tone={kind === 'cancel' ? 'warn' : 'success'} {...styleAttrs}>
      {text}
    </p>
  );
}

function HeadlineView({ styleAttrs }: PartViewProps) {
  const { kind } = PaymentFamily.useData();
  const { t } = useText();
  const text = kind === 'success' ? t('payment.success.headline') : kind === 'cancel' ? t('payment.cancel.headline') : t('payment.placed.headline');
  return <h1 className={classes.headline} {...styleAttrs}>{text}</h1>;
}

function MessageView({ styleAttrs }: PartViewProps) {
  const { kind, warning, whatsapp, telegram, checkoutUrl, transfer, crypto } = PaymentFamily.useData();
  const { t } = useText();
  if (kind === 'success') return <p className={classes.detail} {...styleAttrs}>{t('payment.success.detail')}</p>;
  if (kind === 'cancel') return <p className={classes.detail} {...styleAttrs}>{t('payment.cancel.detail')}</p>;
  // A hosted checkout is one tap away (the button in Actions): the chat hint would send them the long way round.
  if (checkoutUrl) return <p className={classes.detail} {...styleAttrs}>{t('payment.placed.checkoutHint')}</p>;
  // The transfer details sit below: say what to do with them.
  if (transfer) return <p className={classes.detail} {...styleAttrs}>{t('payment.placed.transferHint')}</p>;
  if (crypto) return <p className={classes.detail} {...styleAttrs}>{t('payment.placed.cryptoHint')}</p>;
  if (warning) {
    return (
      <p className={classes.alert} role="status" {...styleAttrs}>
        {t('payment.placed.warning')}
      </p>
    );
  }
  return whatsapp || telegram ? <p className={classes.detail} {...styleAttrs}>{t('payment.placed.chatHint')}</p> : null;
}

function ReferenceView({ styleAttrs }: PartViewProps) {
  const { orderRef } = PaymentFamily.useData();
  return orderRef ? <ReferenceRow value={orderRef} rootAttrs={styleAttrs} /> : null;
}

function ActionsView({ styleAttrs }: PartViewProps) {
  const { kind, orderRef, signIn, whatsapp, telegram, checkoutUrl, transfer, crypto } = PaymentFamily.useData();
  const loggedIn = useSessionStore(selectIsLoggedIn);
  const { t } = useText();
  const { currency: shopCurrency } = useSettings();
  const signInCta = signIn ? (
    <>
      <Link to={signIn} className={classes.cta} data-sf-part="button" data-variant="filled">
        {t('payment.signIn.action')}
      </Link>
      <p className={classes.detail}>{t('payment.signIn.hint')}</p>
    </>
  ) : null;

  if (kind === 'success') return signIn ? <div className={classes.actions} {...styleAttrs}>{signInCta}</div> : null;

  if (kind === 'cancel') {
    return (
      <div className={classes.actions} {...styleAttrs}>
        {/* The family's data decides, so the editor's "signed out" preview shows the sign-in link whatever session the editor itself has. */}
        {signIn ? (
          signInCta
        ) : loggedIn && orderRef ? (
          <Link to={accountOrderPath(orderRef)} className={classes.cta} data-sf-part="button" data-variant="filled">
            {t('payment.cancel.returnToOrder')}
          </Link>
        ) : (
          <Link to="/" className={classes.cta} data-sf-part="button" data-variant="filled">
            {t('payment.cancel.backToShop')}
          </Link>
        )}
      </div>
    );
  }

  // Placed with a hosted checkout in hand (a guest, straight from checkout): one button that opens it, then the way to sign in.
  // It lives in this part, not a part of its own, so a saved page set that already places Actions shows it with no edit.
  // Same behaviour as the order page's button: a new tab, or inside Telegram its own opener within the tap.
  if (checkoutUrl) {
    return (
      <div className={classes.actions} {...styleAttrs}>
        <a
          href={checkoutUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(event) => {
            if (!isTelegramWebApp()) return;
            event.preventDefault();
            openExternalLink(checkoutUrl);
          }}
          className={classes.cta}
          data-sf-part="button"
          data-variant="filled"
        >
          {t('order.payment.openCheckout')}
          <ArrowUpRightIcon size={14} />
        </a>
        {signInCta}
      </div>
    );
  }

  // Placed with a bank transfer in hand (a guest, straight from checkout, with no order page to read it on): the details
  // here, and signing in as an option rather than the way in. TransferDetails brings the contact links (the default placed arrangement has no Contact part).
  if (transfer && orderRef) {
    const { settlementAmount, settlementCurrency, currency } = transfer;
    const settlement =
      settlementAmount != null && settlementCurrency
        ? { amount: settlementAmount, currency: settlementCurrency }
        : currency ? { amount: transfer.amount, currency } : null;
    return (
      <div className={classes.transferWrap} {...styleAttrs}>
        <section className={classes.transferCard} aria-label={transfer.displayName} data-testid="placed-transfer">
          <TransferDetails
            details={transfer.instructions}
            reference={orderRef}
            settlement={settlement}
            referenceMessage={transfer.referenceMessage}
            heading={transfer.displayName}
          />
        </section>
        {signIn ? (
          <div className={classes.signInAlt}>
            <p className={classes.detail}>{t('payment.signIn.optionalHint')}</p>
            <Link to={signIn} className={classes.cta}>
              {t('payment.signIn.action')}
            </Link>
          </div>
        ) : null}
      </div>
    );
  }

  // Placed with a static-crypto payment in hand: the amount, the address and (when the order has a public link) the
  // transaction-ID form, in the order page's own card. Sign-in is the optional extra, as for a transfer.
  if (crypto && orderRef) {
    const { accessKey, currency, walletLinks } = crypto;
    const payment: PublicCryptoPayment = {
      paymentId: crypto.paymentId, paymentStatus: 'pending', coin: crypto.coin, network: crypto.network, coinLabel: crypto.coinLabel,
      acceptedCoins: crypto.acceptedCoins, coinUnit: crypto.coinUnit, networkLabel: crypto.networkLabel, address: crypto.address, coinAmount: crypto.coinAmount, fiatAmount: crypto.fiatAmount,
      verificationStatus: 'pending', needsAttention: false, txidMasked: null,
    };
    return (
      <div className={classes.transferWrap} {...styleAttrs} data-testid="placed-crypto">
        <CryptoPaymentCard
          payment={payment}
          reference={orderRef}
          currency={currency ?? shopCurrency}
          submitTxid={accessKey ? (txid) => submitGuestCryptoTxid(orderRef, accessKey, crypto.paymentId, txid) : null}
          noTxid={<p className={classes.cryptoNote}>{t('payment.placed.cryptoNoTxid')}</p>}
          extra={
            walletLinks.length > 0 ? (
              <div className={classes.walletLinks}>
                <p className={classes.cryptoNote}>{t('payment.placed.walletLinks')}</p>
                {walletLinks.map((w) => (
                  <a key={w.url} href={w.url} target="_blank" rel="noopener noreferrer" className={classes.walletLink}>
                    {w.label}
                    <ArrowUpRightIcon size={12} />
                  </a>
                ))}
              </div>
            ) : null
          }
        />
        <div className={classes.chatLinksRow}>
          <ContactLinks prefill={orderChatMessage(orderRef)} />
        </div>
        {signIn ? (
          <div className={classes.signInAlt}>
            <p className={classes.detail}>{t('payment.signIn.optionalHint')}</p>
            <Link to={signIn} className={classes.cta}>
              {t('payment.signIn.action')}
            </Link>
          </div>
        ) : null}
      </div>
    );
  }

  // Placed with nothing to pay online: a signed-in customer has an order page, and this is the way to it.
  const viewOrder =
    !signIn && loggedIn && orderRef ? (
      <Link to={accountOrderPath(orderRef)} className={classes.cta} data-sf-part="button" data-variant="filled">
        {t('payment.placed.viewOrder')}
      </Link>
    ) : null;

  return whatsapp || telegram ? (
    <div className={classes.actions} {...styleAttrs}>
      {signInCta}
      {viewOrder}
      {whatsapp ? (
        <a
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className={classes.cta}
          data-sf-part="button"
          data-variant="filled"
        >
          <WhatsAppIcon size={16} />
          {t('payment.placed.payViaWhatsapp')}
        </a>
      ) : null}
      {telegram ? (
        <a
          href={telegram}
          target="_blank"
          rel="noopener noreferrer"
          className={classes.cta}
          data-sf-part="button"
          data-variant="filled"
        >
          <TelegramIcon size={16} />
          {t('payment.placed.payViaTelegram')}
        </a>
      ) : null}
    </div>
  ) : signIn || viewOrder ? (
    <div {...styleAttrs}>
      <div className={classes.actions}>{signInCta}{viewOrder}</div>
      <p className={classes.fallback}>{t('payment.placed.fallback')}</p>
    </div>
  ) : (
    <p className={classes.fallback} {...styleAttrs}>
      {t('payment.placed.fallback')}
    </p>
  );
}

function ContactView({ styleAttrs }: PartViewProps) {
  const { kind, orderRef } = PaymentFamily.useData();
  useText(); // the prefilled message reads the text snapshot: re-render when the owner's copy changes
  const prefill = !orderRef ? undefined : kind === 'success' ? orderInquiryMessage(orderRef) : orderChatMessage(orderRef);
  return (
    <div className={classes.contact} {...styleAttrs}>
      <ContactLinks prefill={prefill} />
    </div>
  );
}

function BackView({ styleAttrs }: PartViewProps) {
  const { t } = useText();
  return (
    <Link to="/" className={classes.back} {...styleAttrs}>
      {t('common.actions.backToShop')}
    </Link>
  );
}

/** "Get notified when your order ships": only on the order-placed page, and only where this device can take push. */
function PushOptInView({ styleAttrs }: PartViewProps) {
  const { kind } = PaymentFamily.useData();
  if (kind !== 'placed') return null;
  return <PushOrderPart wrapperClassName={classes.actions} className={classes.cta} rootAttrs={styleAttrs} />;
}

export const PAYMENT_VIEWS: FamilyValue<PaymentData>['views'] = {
  PaymentMark: MarkView, PaymentEyebrow: EyebrowView, PaymentHeadline: HeadlineView, PaymentMessage: MessageView,
  PaymentReference: ReferenceView, PaymentActions: ActionsView, PaymentContact: ContactView, PaymentBack: BackView, PushOptIn: PushOptInView,
};
