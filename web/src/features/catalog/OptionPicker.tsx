import { useId, useState } from 'react';
import type { StyleAttrs } from '@/builder/define.ts';
import type { PickerAxis } from '@/features/catalog/option-picker.ts';
import { useCurrency } from '@/features/warehouses/use-currency.ts';
import { deriveStockStatus, formatMoney } from '@/lib/format.ts';
import { useText } from '@/text/runtime.tsx';
import type { Product } from '@/types/catalog.ts';
import fields from '@/features/checkout/Fields.module.css';
import classes from '@/features/catalog/OptionPicker.module.css';

export interface OptionPickerProps {
  axes: PickerAxis[];
  /** Goes to the product a value leads to; never called for the value that is already chosen. */
  choose: (productId: number) => void;
  /** The product on show: read aloud after a choice. */
  product: Product;
  /** The sheet's footer: axes side by side where they fit, wrapping. */
  compact?: boolean;
  /** A page-builder part's style attributes, spread on the root; undefined adds nothing. */
  rootAttrs?: StyleAttrs;
}

/**
 * The variation picker: a dropdown axis is a labelled native select, a buttons axis native radios. A
 * value that no variation has is disabled; a sold-out one stays selectable and says so in words, so the
 * shopper can still open it. Colour is never the only signal.
 */
export function OptionPicker({ axes, choose, product, compact = false, rootAttrs }: OptionPickerProps) {
  const { t } = useText();
  const currency = useCurrency();
  const id = useId();
  // Nothing is announced until the shopper has chosen: the first render is the page loading, not a change.
  const [chosen, setChosen] = useState(false);
  if (axes.length === 0) return null;

  const pick = (productId: number | null) => {
    if (productId === null) return;
    setChosen(true);
    choose(productId);
  };
  const stock = product.isPreorder && !product.inStock
    ? t('common.product.preorder')
    : t(`product.stock.${deriveStockStatus(product.inStock, product.lowStockAlert)}`);
  const announcement = chosen ? t('product.options.chosen', { name: product.displayName, price: formatMoney(product.price, currency), stock }) : '';

  return (
    <div className={`${classes.root} ${compact ? classes.compact : ''}`} data-sf-picker="" {...rootAttrs}>
      <div className={classes.axes}>
        {axes.map((axis, i) => {
          const axisId = `${id}-${i}`;
          const name = axis.name ?? t('product.options.label');
          const current = axis.values.find((v) => v.selected);
          const text = (v: PickerAxis['values'][number]) => (v.outOfStock ? t('product.options.outOfStock', { value: v.label }) : v.label);
          return axis.display === 'buttons' ? (
            <div className={classes.axis} key={axis.key}>
              <span className={fields.label} id={`${axisId}-label`}>{name}</span>
              <div className={classes.choices} role="radiogroup" aria-labelledby={`${axisId}-label`}>
                {axis.values.map((v) => (
                  <label className={classes.choice} key={v.key} data-disabled={v.productId === null ? '' : undefined}>
                    <input
                      type="radio"
                      name={axisId}
                      checked={v.selected}
                      disabled={v.productId === null}
                      onChange={() => { if (!v.selected) pick(v.productId); }}
                    />
                    <span className={classes.choiceLabel}>{text(v)}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : (
            <div className={fields.field} key={axis.key}>
              <label className={fields.label} htmlFor={axisId}>{name}</label>
              <span className={fields.selectWrap}>
                <select
                  id={axisId}
                  className={`${fields.input} ${fields.select}`}
                  data-sf-part="input"
                  value={current?.key ?? ''}
                  onChange={(e) => {
                    const v = axis.values.find((x) => x.key === e.currentTarget.value);
                    if (v && !v.selected) pick(v.productId);
                  }}
                >
                  {axis.values.map((v) => (
                    <option key={v.key} value={v.key} disabled={v.productId === null}>{text(v)}</option>
                  ))}
                </select>
                <span className={fields.caret} aria-hidden />
              </span>
            </div>
          );
        })}
      </div>
      <span className="sf-visually-hidden" aria-live="polite" data-sf-picker-live="">{announcement}</span>
    </div>
  );
}
