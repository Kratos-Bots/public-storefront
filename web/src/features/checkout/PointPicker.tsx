import { useEffect, useId, useRef, useState } from 'react';
import { Field } from '@/features/checkout/Field.tsx';
import { COLISSIMO_DIRECT, carrierLabel, pickNetwork } from '@/features/checkout/networks.ts';
import { usePointSearch } from '@/features/checkout/usePointSearch.ts';
import type { ServicePoint } from '@/types/service-points.ts';
import { useText } from '@/text/runtime.tsx';
import fields from '@/features/checkout/Fields.module.css';

export interface PointPickerProps {
  country: string;
  /** The chosen point, if any. */
  value: ServicePoint | null;
  /** The postcode box, held by the form so it survives leaving the step. */
  postcode: string;
  error?: string;
  /** Fills an empty postcode box once, on mount: the home postcode the shopper has already typed. */
  seedPostcode?: string;
  onPostcodeChange: (postcode: string) => void;
  onChoose: (point: ServicePoint) => void;
  /** Told which networks serve the country once the availability probe answers, so a saved point on a network no longer offered can be dropped. */
  onNetworks?: (carriers: string[]) => void;
}

const pointAddress = (p: ServicePoint) =>
  [[p.street, p.houseNumber].map((s) => s.trim()).filter(Boolean).join(' '), p.city].filter(Boolean).join(', ');

/** One collection point's name, address, carrier and distance. */
function PointLines({ point }: { point: ServicePoint }) {
  const { t } = useText();
  return (
    <>
      <span className={fields.choiceBody}>
        <span className={fields.choiceName}>{point.name}</span>
        <span className={fields.choiceNote}>{pointAddress(point)}</span>
        <span className={fields.choiceNote}>{carrierLabel(point.carrier)}</span>
      </span>
      {point.distance !== null ? (
        <span className={fields.choiceFigure}>{t('checkout.address.pointDistance', { km: (point.distance / 1000).toFixed(1) })}</span>
      ) : null}
    </>
  );
}

/**
 * Find a carrier collection point by postcode and choose one. A postcode search
 * and a list, like the shop's Telegram address form: no map. With a point
 * already chosen it shows that point and a Change action instead of the search.
 */
export function PointPicker({ country, value, postcode, error, seedPostcode, onPostcodeChange, onChoose, onNetworks }: PointPickerProps) {
  const { t, tp, msg } = useText();
  const { state, networks, probeSettled, search, clear } = usePointSearch(country);
  // Several networks serve the country: one tab each, the search covers the tab shown. One network: no tabs, as before.
  const [network, setNetwork] = useState<string | null>(value?.carrier ?? null);
  const tabs = networks !== null && networks.length > 1 ? networks : null;
  // Whenever the probe named a network the search is for one, even when it is the only one: a country served
  // only by Colissimo has nothing to find without it. No answer (probe failed, nothing offered): no carrier.
  const active = networks !== null && networks.length > 0 ? pickNetwork(networks, network) : null;
  const tabList = useRef<HTMLDivElement>(null);
  // Open when there is nothing chosen yet, or when the shopper asked to change it.
  const [changing, setChanging] = useState(false);
  const searching = value === null || changing;
  // Two pickers on one page (the builder canvas stacks the steps) must not share a radio group.
  const groupName = useId();
  const pending = useRef<string | null>(null);
  // A search asked for before the probe answered waits for it, so it is never sent without its network.
  const [queued, setQueued] = useState(false);

  useEffect(() => {
    if (!postcode && value === null && seedPostcode) onPostcodeChange(seedPostcode);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  useEffect(() => {
    if (state.status !== 'searching') pending.current = null;
  }, [state.status]);

  // Never a second request for the postcode already being looked up.
  const runSearch = () => {
    const query = postcode.trim();
    if (state.status === 'searching' && pending.current === query) return;
    if (!probeSettled) {
      setQueued(true);
      return;
    }
    pending.current = query;
    search(postcode, active);
  };

  useEffect(() => {
    if (!queued || !probeSettled) return;
    setQueued(false);
    pending.current = postcode.trim();
    search(postcode, active);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once the probe settles
  }, [queued, probeSettled]);

  useEffect(() => {
    if (networks) onNetworks?.(networks);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per answer
  }, [networks]);

  // Switching tab searches the new network at once when there is a postcode; the chosen point stays until another is picked.
  const chooseNetwork = (carrier: string) => {
    if (carrier === active) return;
    setNetwork(carrier);
    if (postcode.trim().length >= 2) search(postcode, carrier);
    else clear();
  };
  const onTabKey = (e: React.KeyboardEvent) => {
    if (!tabs || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    const at = tabs.indexOf(active ?? tabs[0]!);
    const to = tabs[(at + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]!;
    chooseNetwork(to);
    tabList.current?.querySelector<HTMLElement>('[data-network="' + to + '"]')?.focus();
  };
  const colissimoHint = (value?.carrier === COLISSIMO_DIRECT && !searching) || active === COLISSIMO_DIRECT;

  // Swapping between the summary and the search unmounts whatever had focus, so
  // hand focus to the thing that replaces it: the summary after a choice, the
  // postcode box after Change. Never on first render, so the step does not steal focus.
  const root = useRef<HTMLDivElement>(null);
  const moveFocus = useRef<'summary' | 'search' | null>(null);
  useEffect(() => {
    const target = moveFocus.current;
    if (!target) return;
    moveFocus.current = null;
    const el = target === 'summary' ? root.current?.querySelector<HTMLElement>('[data-point-summary]') : root.current?.querySelector<HTMLElement>('input[type="text"]');
    el?.focus();
  }, [searching]);

  if (!searching && value) {
    return (
      <div className={fields.point} ref={root}>
        <p className={fields.label}>{t('checkout.address.pointChosen')}</p>
        <div className={fields.choices}>
          <div className={fields.pointChosen} data-point-summary tabIndex={-1}>
            <PointLines point={value} />
            <button
              type="button"
              className={fields.pointChange}
              onClick={() => {
                moveFocus.current = 'search';
                setChanging(true);
              }}
            >
              {t('checkout.address.pointChange')}
            </button>
          </div>
        </div>
        {colissimoHint ? <p className={fields.hint}>{t('checkout.contact.colissimoHint')}</p> : null}
      </div>
    );
  }

  return (
    <div className={fields.point} ref={root}>
      {changing && value ? (
        <button
          type="button"
          className={fields.pointKeep}
          onClick={() => {
            moveFocus.current = 'summary';
            setChanging(false);
          }}
        >
          {t('checkout.address.pointKeep', { name: value.name })}
        </button>
      ) : null}

      {tabs ? (
        <div className={fields.networks} role="tablist" aria-label={t('checkout.address.pointNetworks')} ref={tabList} onKeyDown={onTabKey}>
          {tabs.map((carrier) => (
            <button
              type="button"
              role="tab"
              key={carrier}
              data-network={carrier}
              aria-selected={carrier === active}
              tabIndex={carrier === active ? 0 : -1}
              className={fields.network}
              onClick={() => chooseNetwork(carrier)}
            >
              {carrierLabel(carrier)}
            </button>
          ))}
        </div>
      ) : null}

      <div className={fields.pointSearch}>
        <div
          className={fields.pointPostcode}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              runSearch();
            }
          }}
        >
          <Field
            label={t('checkout.address.pointPostcode')}
            value={postcode}
            onChange={onPostcodeChange}
            autoComplete="postal-code"
            maxLength={16}
          />
        </div>
        <button
          type="button"
          className={fields.pointSearchButton}
          data-sf-part="button"
          data-variant="default"
          aria-disabled={state.status === 'searching' || queued ? 'true' : undefined}
          onClick={runSearch}
        >
          {t('checkout.address.pointSearch')}
        </button>
      </div>

      <div aria-live="polite">
        {state.status === 'idle' && !queued ? <p className={fields.hint}>{t('checkout.address.pointPrompt')}</p> : null}
        {state.status === 'searching' || (queued && state.status === 'idle') ? <p className={fields.hint}>{t('checkout.address.pointSearching')}</p> : null}
        {state.status === 'results' ? <p className={fields.hint}>{tp('checkout.address.pointFound', state.points.length)}</p> : null}
        {state.status === 'empty' ? <p className={fields.hint}>{t('checkout.address.pointEmpty')}</p> : null}
        {state.status === 'error' ? (
          <p className={fields.error}>{t(state.kind === 'busy' ? 'checkout.address.pointBusy' : 'checkout.address.pointFailed')}</p>
        ) : null}
      </div>

      {state.status === 'results' ? (
        <div className={`${fields.choices} ${fields.pointList}`} role="radiogroup" aria-label={t('checkout.address.pointList')}>
          {state.points.map((p) => (
            <label className={fields.choice} key={`${p.carrier}-${p.id}`}>
              <input
                type="radio"
                name={groupName}
                checked={value?.id === p.id && value.carrier === p.carrier}
                // A checked radio fires click but not change: activating the current point keeps it.
                onClick={() => {
                  if (value?.id === p.id && value.carrier === p.carrier) {
                    moveFocus.current = 'summary';
                    setChanging(false);
                  }
                }}
                onChange={() => {
                  moveFocus.current = 'summary';
                  setChanging(false);
                  onChoose(p);
                }}
              />
              <span className={fields.marker} aria-hidden />
              <PointLines point={p} />
            </label>
          ))}
        </div>
      ) : null}

      {colissimoHint ? <p className={fields.hint}>{t('checkout.contact.colissimoHint')}</p> : null}
      {error ? <span className={fields.error}>{msg(error)}</span> : null}
    </div>
  );
}
