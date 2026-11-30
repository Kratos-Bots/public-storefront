import { useId, type ReactNode } from 'react';
import type { StyleAttrs } from '@/builder/define.ts';
import type { CheckoutForm } from '@/features/checkout/form-state.ts';
import { Field } from '@/features/checkout/Field.tsx';
import { reconcileOfferedNetworks } from '@/features/checkout/collection-mode.ts';
import { PointPicker } from '@/features/checkout/PointPicker.tsx';
import { CountrySelect, countryName } from '@/features/checkout/CountrySelect.tsx';
import { addressLabels } from '@/features/checkout/address-profiles.ts';
import { DIAL_CODES } from '@/lib/dial-codes.ts';
import { useText } from '@/text/runtime.tsx';
import fields from '@/features/checkout/Fields.module.css';
import classes from '@/features/checkout/steps/Steps.module.css';

export interface AddressStepProps {
  form: CheckoutForm;
  patch: (patch: Partial<CheckoutForm>) => void;
  errors: Record<string, string>;
  /** A quote error the address is responsible for — an unserviceable country, say. */
  notice?: string;
  /** Content slots of the step part: before everything, after everything. */
  before?: ReactNode;
  after?: ReactNode;
  rootAttrs?: StyleAttrs;
  /** Where the shop delivers; empty = every country. */
  countries?: readonly string[];
  /** The warehouse delivers nowhere: no country is offered and the step says so. */
  shipsNowhere?: boolean;
  /** What the country offers; omitted = home. */
  mode?: import('@/features/checkout/collection-mode.ts').CountryMode;
}

/**
 * Where the order goes. The country leads the step: it re-prices the order and
 * decides how the fields below it are worded.
 *
 * With a country that offers collection points the shopper can switch to one: the
 * address fields give way to a postcode search and a list (PointPicker). The home
 * fields are kept in the form, so switching back restores them.
 */
export function AddressStep({ form, patch, errors, notice, before, after, rootAttrs, countries, shipsNowhere, mode }: AddressStepProps) {
  const { t } = useText();
  const deliverToId = useId();
  const methodName = useId();
  // The wording of the last three fields follows the delivery country, which is why the country leads the step.
  const labels = addressLabels(form.country);
  const collecting = form.deliveryMethod === 'collection' && (mode === 'choice' || mode === 'collection');
  return (
    <div className={classes.step} {...rootAttrs}>
      {before}
      <p className={classes.blurb}>{t('checkout.address.blurb')}</p>

      <CountrySelect
        allowed={countries}
        none={shipsNowhere}
        value={form.country}
        error={errors.country}
        onChange={(iso) =>
          patch({
            country: iso,
            // Track the delivery country onto the dial-code picker, but never
            // over a prefix the shopper set themselves.
            ...(!form.phonePrefixTouched && DIAL_CODES[iso] ? { phonePrefix: iso } : {}),
          })
        }
      />

      {shipsNowhere ? (
        <p className={classes.note} data-tone="warn">
          {t('checkout.shipping.unserviceable', { country: t('checkout.shipping.thatCountry') })}
        </p>
      ) : null}

      {mode === 'choice' ? (
        <div className={fields.field}>
          <span className={fields.label} id={deliverToId}>{t('checkout.address.deliverTo')}</span>
          <div className={fields.segmented} role="radiogroup" aria-labelledby={deliverToId}>
            {(['home', 'collection'] as const).map((method) => (
              <label className={fields.segment} key={method}>
                <input
                  type="radio"
                  name={methodName}
                  checked={form.deliveryMethod === method}
                  onChange={() => patch({ deliveryMethod: method })}
                />
                <span className={fields.segmentLabel}>{t(method === 'home' ? 'checkout.address.methodHome' : 'checkout.address.methodCollection')}</span>
              </label>
            ))}
          </div>
        </div>
      ) : null}

      {mode === 'collection' ? (
        <p className={classes.note}>{t('checkout.address.collectionOnly', { country: countryName(form.country) })}</p>
      ) : null}

      {collecting ? (
        <PointPicker
          country={form.country}
          value={form.servicePoint}
          postcode={form.pointPostcode}
          seedPostcode={form.zip}
          error={errors.servicePoint}
          onPostcodeChange={(v) => patch({ pointPostcode: v })}
          onChoose={(point) => patch({ servicePoint: point })}
          // A point saved from an earlier visit on a network the shop no longer offers is dropped, never submitted.
          onNetworks={(carriers) => {
            if (reconcileOfferedNetworks(form, carriers) !== form) patch({ servicePoint: null });
          }}
        />
      ) : (
        <>
          <Field
            label={t('checkout.address.line1')}
            value={form.addressLine1}
            onChange={(v) => patch({ addressLine1: v })}
            error={errors.addressLine1}
            autoComplete="address-line1"
            maxLength={255}
          />
          <Field
            label={t('checkout.address.line2')}
            value={form.addressLine2}
            onChange={(v) => patch({ addressLine2: v })}
            optional
            autoComplete="address-line2"
            maxLength={255}
          />
          <Field
            label={t('checkout.address.line3')}
            value={form.addressLine3}
            onChange={(v) => patch({ addressLine3: v })}
            error={errors.addressLine3}
            optional
            autoComplete="address-line3"
            maxLength={255}
          />

          <Field
            label={t(labels.city)}
            value={form.city}
            onChange={(v) => patch({ city: v })}
            error={errors.city}
            autoComplete="address-level2"
            maxLength={100}
          />

          <div className={fields.pair}>
            <Field
              label={t(labels.county)}
              value={form.county}
              onChange={(v) => patch({ county: v })}
              optional
              autoComplete="address-level1"
              maxLength={100}
            />
            <Field
              label={t(labels.zip)}
              value={form.zip}
              onChange={(v) => patch({ zip: v })}
              error={errors.zip}
              autoComplete="postal-code"
              maxLength={20}
            />
          </div>
        </>
      )}

      {notice ? (
        <p className={classes.note} data-tone="danger">
          {notice}
        </p>
      ) : null}
      {after}
    </div>
  );
}
