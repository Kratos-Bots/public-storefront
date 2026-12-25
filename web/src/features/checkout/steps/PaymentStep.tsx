import { useId, type ReactNode } from 'react';
import type { StyleAttrs } from '@/builder/define.ts';
import type { Quote } from '@/types/checkout.ts';
import type { CheckoutForm } from '@/features/checkout/form-state.ts';
import { Money } from '@/components/Money.tsx';
import { methodName } from '@/lib/method-name.ts';
import { chargedInFor } from '@/lib/charged-in.ts';
import { formatMoney } from '@/lib/format.ts';
import { CryptoComboPicker } from '@/features/checkout/CryptoComboPicker.tsx';
import { findOption } from '@/features/checkout/crypto-groups.ts';
import { useText } from '@/text/runtime.tsx';
import { useSettings } from '@/app/settings.ts';
import fields from '@/features/checkout/Fields.module.css';
import classes from '@/features/checkout/steps/Steps.module.css';

export interface PaymentStepProps {
  quote: Quote | undefined;
  form: CheckoutForm;
  patch: (patch: Partial<CheckoutForm>) => void;
  errors: Record<string, string>;
  /** A guest has no customer row, so no balance to spend. */
  guest: boolean;
  currency: string;
  /** Asks for the quote again; the unavailable message offers it as Try again. */
  onRetryQuote?: () => void;
  /** A quote is in the air. */
  busy?: boolean;
  /** Content slots of the step part: before everything, after everything. */
  before?: ReactNode;
  after?: ReactNode;
  rootAttrs?: StyleAttrs;
}

/**
 * How it gets paid for. Every method carries the shop's own name for it and the
 * total that method would charge — a fee or a discount is part of the figure,
 * never a footnote. Crypto opens its combos underneath, because the network
 * changes the number too.
 */
export function PaymentStep({ quote, form, patch, errors, guest, currency, onRetryQuote, busy, before, after, rootAttrs }: PaymentStepProps) {
  const { t, tn, msg } = useText();
  // Store credit is held in the shop currency whichever warehouse is shown.
  const shopCurrency = useSettings().currency;
  const name = useId();
  const methods = quote?.paymentMethods ?? [];
  const balance = quote?.storeCredit.balance ?? 0;
  const chosen = methods.find((m) => m.method === form.paymentMethod);
  const chosenCombo = findOption(chosen?.cryptoOptions, form.coin, form.network);
  const charged = chargedInFor(chosen, chosenCombo, currency);
  const unavailable = quote?.paymentMethodsUnavailable;

  return (
    <div className={classes.step} {...rootAttrs}>
      {before}
      {!guest && balance > 0 ? (
        <label className={classes.toggle}>
          <input
            type="checkbox"
            checked={form.useStoreCredit}
            onChange={(e) => patch({ useStoreCredit: e.currentTarget.checked })}
            aria-label={t('checkout.payment.useStoreCredit')}
          />
          <span className={classes.toggleBox} aria-hidden />
          <span className={classes.toggleLabel}>{t('checkout.payment.useStoreCredit')}</span>
          <span className={classes.toggleFigure}>
            {tn('checkout.payment.creditAvailable', { amount: <Money amount={balance} currency={shopCurrency} /> })}
          </span>
        </label>
      ) : null}

      {!quote ? (
        <p className={classes.note}>{t('checkout.quote.pricing')}</p>
      ) : quote.amountDue === 0 ? (
        <p className={classes.note} data-tone="success">
          {t('checkout.payment.allCovered')}
        </p>
      ) : unavailable ? (
        <div className={classes.section}>
          <p className={classes.note} data-tone="warn" role="status">
            {unavailable === 'partner_not_ready'
              ? t('checkout.payment.notReady')
              : unavailable === 'rate_unavailable'
                ? t('checkout.payment.rateUnavailable')
                : t('checkout.payment.unreachable')}
          </p>
          {unavailable !== 'partner_not_ready' && onRetryQuote ? (
            <button
              type="button"
              className={classes.retry}
              onClick={onRetryQuote}
              disabled={busy}
              data-sf-part="button"
              data-variant="default"
            >
              {t('checkout.payment.retry')}
            </button>
          ) : null}
        </div>
      ) : methods.length === 0 ? (
        <p className={classes.note} data-tone="warn">
          {t('checkout.payment.noMethods')}
        </p>
      ) : (
        <div className={classes.section}>
          <p className={classes.sectionHead}>
            {t('checkout.payment.methodHeading')}
            <span className={classes.sectionRule} aria-hidden />
          </p>

          <div className={fields.choices}>
            {methods.map((m) => (
              <div key={m.method}>
                <label className={fields.choice}>
                  <input
                    type="radio"
                    name={name}
                    checked={form.paymentMethod === m.method}
                    onChange={() =>
                      patch({
                        paymentMethod: m.method,
                        // A method switch drops any combo picked under the old one.
                        coin: '',
                        network: '',
                      })
                    }
                  />
                  <span className={fields.marker} aria-hidden />
                  <span className={fields.choiceBody}>
                    <span className={fields.choiceName}>{methodName(m)}</span>
                    {m.feeRateText ? (
                      <span className={fields.choiceNote}>
                        {m.feeLabel || t('checkout.payment.fee')} {m.feeRateText}
                      </span>
                    ) : null}
                  </span>
                  <span className={fields.choiceFigure}>
                    <Money amount={m.chargeTotal} currency={currency} />
                  </span>
                </label>

                {m.cryptoOptions && form.paymentMethod === m.method ? (
                  <div className={classes.subPicker}>
                    <CryptoComboPicker
                      options={m.cryptoOptions}
                      value={form.coin && form.network ? { coin: form.coin, network: form.network } : null}
                      onChange={(combo) => patch({ coin: combo.coin, network: combo.network })}
                      currency={currency}
                    />
                  </div>
                ) : null}
              </div>
            ))}
          </div>

          {errors.method ? (
            <p className={classes.note} data-tone="danger">
              {msg(errors.method)}
            </p>
          ) : null}
          {errors.coin ? (
            <p className={classes.note} data-tone="danger">
              {msg(errors.coin)}
            </p>
          ) : null}

          {charged ? (
            <p className={classes.chargedIn} data-testid="charged-in">
              {t('checkout.payment.chargedIn', { currency: charged.currency, amount: formatMoney(charged.amount, charged.currency) })}
            </p>
          ) : null}

          {chosen?.type === 'offline' ? (
            <p className={classes.aside}>
              {t('checkout.payment.offlineNote')}
            </p>
          ) : null}
        </div>
      )}
      {after}
    </div>
  );
}
