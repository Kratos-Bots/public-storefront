import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { OrderGoneError, submitOrderCryptoTxid } from '@/api/orders.ts';
import { AlertIcon, CheckIcon, ClockIcon } from '@/components/icons.tsx';
import { errorMessage } from '@/lib/errors.ts';
import { formatCoinAmount, formatMoney } from '@/lib/format.ts';
import { coinUnitOf } from '@/features/checkout/crypto-groups.ts';
import { CopyRow } from '@/features/order-status/CopyRow.tsx';
import { invalidateOrderGone } from '@/features/order-status/order-gone.ts';
import { orderPaymentKey } from '@/features/order-status/queries.ts';
import {
  cardState,
  submittedTxidMask,
  type CardState,
  type TxidSubmission,
} from '@/features/order-status/payment-state.ts';
import { FADE } from '@/lib/motion.ts';
import type { CryptoTxidVerification, PublicCryptoPayment } from '@/types/public-order.ts';
import type { StringKey } from '@/text/registry.ts';
import { textKey, useText } from '@/text/runtime.tsx';
import classes from '@/features/order-status/OrderStatus.module.css';

/** A card that is still asking for money needs no pill: the page's status and the card's own title say so. */
const PILL: Record<Exclude<CardState, 'awaiting'>, { label: Extract<StringKey, `order.crypto.pill${string}`>; tone: string | null }> = {
  checking: { label: textKey('order.crypto.pillChecking'), tone: null },
  confirmed: { label: textKey('order.crypto.pillConfirmed'), tone: classes.pillSuccess },
  attention: { label: textKey('order.crypto.pillAttention'), tone: classes.pillWarn },
};

/** The heading once the card has left the form (the awaiting card names the coin instead). */
const TITLE: Record<Exclude<CardState, 'awaiting'>, Extract<StringKey, `order.crypto.title${string}`>> = {
  checking: textKey('order.crypto.titleChecking'),
  confirmed: textKey('order.crypto.titleConfirmed'),
  attention: textKey('order.crypto.titleAttention'),
};

/** The backend accepts 10–120 characters; the form says so before the round trip. */
const TXID_MIN = 10;
const TXID_MAX = 120;

export interface CryptoPaymentCardProps {
  payment: PublicCryptoPayment;
  reference: string;
  currency: string;
  /**
   * How a transaction ID is sent. Omitted: the signed-in account route. A function: that (a guest's access-key route).
   * `null`: no form at all, and `noTxid` is shown in its place (a guest whose order has no public link).
   */
  submitTxid?: ((txid: string) => Promise<CryptoTxidVerification>) | null;
  noTxid?: ReactNode;
  /** Shown under the steps while the payment still awaits money (a guest's wallet links). */
  extra?: ReactNode;
}

/**
 * A static-crypto payment, as three steps in the order they are done: the exact amount, the address it goes
 * to, and the transaction id that lets us find it on-chain. The amount is stated once, in the copyable row.
 * The card leaves the form the instant a txid is accepted — the order refetch then takes over as the source
 * of truth.
 */
export function CryptoPaymentCard({ payment, reference, currency, submitTxid, noTxid, extra }: CryptoPaymentCardProps) {
  const queryClient = useQueryClient();
  const [txid, setTxid] = useState('');
  const { t, tn } = useText();

  const submit = useMutation({
    mutationFn: (value: string) => (submitTxid ? submitTxid(value) : submitOrderCryptoTxid(reference, payment.paymentId, value)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orderPaymentKey(reference) });
    },
    // 404: the order is gone for this customer; the page says so, and "not accepted" would be wrong.
    onError: (err: Error) => {
      if (err instanceof OrderGoneError) invalidateOrderGone(queryClient, reference);
    },
  });

  const submission: TxidSubmission | null =
    submit.isSuccess && submit.data && submit.variables
      ? { verification: submit.data, txid: submit.variables }
      : null;
  const state = cardState(payment, submission);
  const masked = submittedTxidMask(payment, submission);

  const amount = formatCoinAmount(payment.coinAmount);
  const unit = coinUnitOf(payment);
  const anyOfSeveral = (payment.acceptedCoins?.length ?? 0) > 1;
  const pill = state === 'awaiting' ? null : PILL[state];
  const trimmed = txid.trim();
  const valid = trimmed.length >= TXID_MIN && trimmed.length <= TXID_MAX;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || submit.isPending) return;
    submit.mutate(trimmed);
  };

  return (
    <section className={`${classes.face} ${FADE}`} aria-label={t('order.crypto.label')}>
      <div className={classes.faceHead}>
        <div className={classes.faceHeadBody}>
          <h3 className={classes.faceTitle} tabIndex={-1} data-face-title>
            {state === 'awaiting' ? t('order.crypto.payTitle', { coin: unit }) : t(TITLE[state])}
          </h3>
          <p className={classes.faceLead}>
            {tn('order.crypto.network', {
              network: payment.networkLabel,
              // The sign belongs to the figure — a line break between them reads as
              // an orphaned symbol.
              fiat: <span className={classes.nowrap}>≈ {formatMoney(payment.fiatAmount, currency)}</span>,
            })}
          </p>
        </div>
        {pill ? <span className={pill.tone ? `${classes.pill} ${pill.tone}` : classes.pill} data-sf-part="badge">{t(pill.label)}</span> : null}
      </div>

      {state === 'awaiting' ? (
        <ol className={classes.steps} role="list">
          <li className={classes.stepItem}>
            <CopyRow
              step={1}
              label={t('order.crypto.amountToSend')}
              value={`${amount} ${unit}`}
              copyValue={amount}
              note={anyOfSeveral ? t('order.crypto.anyCoin') : undefined}
            />
          </li>
          <li className={classes.stepItem}>
            <CopyRow
              step={2}
              label={t('order.crypto.addressLabel', { coin: unit, network: payment.networkLabel })}
              value={payment.address}
              groupBy={4}
            />
            <p className={`${classes.note} ${classes.sendWarning}`} data-tone="warn">
              <AlertIcon size={18} />
              <span>{t('order.crypto.warning', { network: payment.networkLabel })}</span>
            </p>
          </li>

          {submitTxid === null ? (
            <li className={classes.stepItem}>{noTxid}</li>
          ) : (
          <li className={classes.stepItem}>
            <form className={classes.txidForm} onSubmit={onSubmit}>
              <div className={classes.stepHead}>
                <span className={classes.stepNum} aria-hidden>3</span>
                <div className={classes.stepBody}>
                  <label className={classes.stepLabel} htmlFor={`txid-${payment.paymentId}`}>
                    {t('order.crypto.txidLabel')}
                  </label>
                  <p className={classes.txidBlurb}>{t('order.crypto.txidBlurb')}</p>
                </div>
              </div>
              <input
                id={`txid-${payment.paymentId}`}
                className={classes.txidInput}
                type="text"
                value={txid}
                onChange={(e) => setTxid(e.currentTarget.value)}
                placeholder={t('order.crypto.txidPlaceholder')}
                autoComplete="off"
                spellCheck={false}
                maxLength={TXID_MAX}
                aria-invalid={submit.isError || undefined}
                aria-describedby={submit.isError && !(submit.error instanceof OrderGoneError) ? `txid-error-${payment.paymentId}` : undefined}
              />
              <button
                type="submit"
                className={classes.txidSubmit}
                disabled={!valid || submit.isPending}
                data-sf-part="button"
                data-variant={valid ? 'filled' : 'default'}
              >
                {submit.isPending ? t('order.crypto.sending') : t('order.crypto.submit')}
              </button>
              {submit.isError && !(submit.error instanceof OrderGoneError) ? (
                <p id={`txid-error-${payment.paymentId}`} className={classes.note} data-tone="danger" role="alert">
                  {errorMessage(submit.error, t('order.errors.txidRejected'))}
                </p>
              ) : null}
            </form>
          </li>
          )}
        </ol>
      ) : null}

      {state === 'awaiting' ? extra : null}

      {state !== 'awaiting' && masked ? (
        <div className={classes.copyRow}>
          <div className={classes.copyBody}>
            <p className={classes.copyLabel}>{t('order.crypto.txidLabel')}</p>
            <p className={classes.copyValue}>{masked}</p>
          </div>
        </div>
      ) : null}

      {state === 'checking' ? (
        <>
          <p className={classes.waitingNote}>{t('order.crypto.checkingNote')}</p>
          <div className={classes.waiting} aria-hidden />
        </>
      ) : null}

      {state === 'confirmed' ? (
        <p className={classes.note} data-tone="success">
          <CheckIcon size={11} /> {t('order.crypto.receivedInFull')}
        </p>
      ) : null}

      {state === 'attention' ? (
        <p className={classes.waitingNote}>
          <ClockIcon size={13} />
          {t('order.crypto.attentionNote')}
        </p>
      ) : null}
    </section>
  );
}
