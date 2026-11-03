import { ContactLinks } from '@/components/ContactLinks.tsx';
import { orderChatMessage } from '@/lib/chat-links.ts';
import { formatAmountPlain, formatMoney } from '@/lib/format.ts';
import { CopyRow } from '@/features/order-status/CopyRow.tsx';
import type { SettlementQuote } from '@/features/order-status/payment-state.ts';
import { useText } from '@/text/runtime.tsx';
import classes from '@/features/order-status/OrderStatus.module.css';

export interface TransferDetailsProps {
  /** The account details to type into a banking app, label to value. */
  details: Record<string, string> | null | undefined;
  /** The order reference: what the shop matches a transfer against when it sets no message of its own. */
  reference: string;
  settlement: SettlementQuote | null;
  /** The shop's own wording for what to put on the transfer. When set it replaces the reference row and its blurb. */
  referenceMessage?: string | null;
  /** The method's name, for the heading; omitted where the surrounding face already has one. */
  heading?: string;
}

/**
 * A bank transfer's details, shown as copy rows because every one of them has to be typed into a banking app.
 * When the account settles in another currency than the shop's, the amount to send is quoted in that currency:
 * shown with its symbol, copied as the bare number an amount field accepts. A shop-written reference message is
 * plain text (line breaks kept, never HTML) and stands in for the order reference and the line that asks for it.
 */
export function TransferDetails({ details: rawDetails, reference, settlement, referenceMessage, heading }: TransferDetailsProps) {
  const { t } = useText();
  const details = Object.entries(rawDetails ?? {});
  const message = referenceMessage?.trim() ? referenceMessage : null;

  return (
    <>
      {heading ? <p className={classes.drawerHead}>{heading}</p> : null}
      {details.length > 0 ? (
        <>
          {details.map(([label, value]) => (
            <CopyRow key={label} label={label} value={value} />
          ))}
          {settlement ? (
            <CopyRow
              label={t('order.crypto.amountToSend')}
              value={formatMoney(settlement.amount, settlement.currency)}
              copyValue={formatAmountPlain(settlement.amount, settlement.currency)}
            />
          ) : null}
          {message ? (
            <p className={classes.referenceMessage} data-testid="reference-message">{message}</p>
          ) : (
            <>
              <CopyRow label={t('order.method.paymentReference')} value={reference} />
              <p className={classes.txidBlurb}>{t('order.method.transferBlurb')}</p>
            </>
          )}
        </>
      ) : (
        <p className={classes.txidBlurb}>{message ?? t('order.method.noDetails', { reference })}</p>
      )}
      <div className={classes.chatLinks}>
        <ContactLinks prefill={orderChatMessage(reference)} />
      </div>
    </>
  );
}
