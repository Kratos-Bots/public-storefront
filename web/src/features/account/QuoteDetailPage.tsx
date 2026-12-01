import { Button } from '@mantine/core';
import { Link, useParams } from 'react-router';
import { EmptyState } from '@/components/EmptyState.tsx';
import { Money } from '@/components/Money.tsx';
import { PageSkeleton } from '@/components/PageSkeleton.tsx';
import { ArrowLeftIcon } from '@/components/icons.tsx';
import { QuoteGoneError } from '@/api/quotes.ts';
import { quoteDay } from '@/features/account/QuotesPage.tsx';
import { useQuote } from '@/features/account/quotes-queries.ts';
import { formatDate } from '@/lib/format.ts';
import { useText } from '@/text/runtime.tsx';
import classes from '@/features/account/OrderDetail.module.css';

/** Today as a calendar day in the shopper's own timezone, comparable with a `YYYY-MM-DD` string. */
function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** One quote, read on its own: what was quoted, the totals, the shop's note and how to go ahead. Money is in the quote's own currency. */
export function QuoteDetailPage() {
  const { t, tp } = useText();
  const { ref } = useParams();
  const quote = useQuote(ref);

  if (quote.isPending) return <PageSkeleton inline />;
  if (quote.isError) {
    const gone = quote.error instanceof QuoteGoneError;
    return (
      <EmptyState
        as="h1"
        eyebrow={t('quotes.detail.title')}
        title={gone ? t('quotes.gone.title') : t('quotes.detail.loadFailedTitle')}
        description={gone ? t('quotes.gone.body') : t('quotes.detail.loadFailedBody')}
        action={
          gone ? (
            <Button component={Link} to="/account/orders" variant="default" size="sm">{t('quotes.gone.action')}</Button>
          ) : (
            <Button variant="default" size="sm" onClick={() => void quote.refetch()}>{t('common.actions.tryAgain')}</Button>
          )
        }
      />
    );
  }

  const data = quote.data;
  const expired = data.validUntil !== null && data.validUntil < today();
  return (
    <div className={classes.page} style={{ maxWidth: '40rem' }}>
      <div className={classes.overview}>
        <div className={classes.head}>
          <Link to="/account/quotes" className={classes.back}>
            <ArrowLeftIcon size={14} />
            {t('quotes.detail.back')}
          </Link>
          <header className={classes.heading}>
            <div className={classes.titleRow}>
              <h1 className={classes.title}>{data.reference}</h1>
            </div>
            <p className={classes.meta}>{t('quotes.detail.prepared', { date: formatDate(data.createdAt) })}</p>
            {data.validUntil ? (
              <p className={classes.meta} role={expired ? 'alert' : undefined}>
                {expired
                  ? t('quotes.detail.expired', { date: quoteDay(data.validUntil) })
                  : t('quotes.detail.validUntil', { date: quoteDay(data.validUntil) })}
              </p>
            ) : null}
          </header>
        </div>

        {data.customerMessage ? (
          <section className={classes.card} aria-label={t('quotes.detail.message')} data-sf-part="card">
            <div className={classes.cardHead}>
              <h2 className={classes.cardTitle}>{t('quotes.detail.message')}</h2>
            </div>
            <p className={classes.meta} style={{ whiteSpace: 'pre-line', marginTop: '0.5rem' }}>{data.customerMessage}</p>
          </section>
        ) : null}

        <section className={classes.card} aria-label={t('quotes.detail.items')} data-sf-part="card">
          <div className={classes.cardHead}>
            <h2 className={classes.cardTitle}>{t('quotes.detail.items')}</h2>
            {data.items.length > 1 ? <span className={classes.cardNote}>{tp('quotes.detail.lines', data.items.length)}</span> : null}
          </div>
          <ul className={classes.lines}>
            {data.items.map((item, i) => (
              <li key={`${item.sku}-${i}`} className={classes.line}>
                <span className={classes.lineName}>{item.productName}</span>
                <span className={classes.lineQty}>
                  <span>{item.sku}</span> · {item.quantity} × <Money amount={item.unitPrice} currency={data.currency} />
                </span>
                <span className={classes.lineTotal}><Money amount={item.lineTotal} currency={data.currency} /></span>
              </li>
            ))}
          </ul>
          <div className={classes.totals}>
            <div className={classes.sum}>
              <span className={classes.sumLabel}>{t('common.totals.subtotal')}</span>
              <span className={classes.sumFigure}><Money amount={data.subtotal} currency={data.currency} /></span>
            </div>
            {data.discount > 0 ? (
              <div className={classes.sum}>
                <span className={classes.sumLabel}>{t('common.totals.discount')}</span>
                <span className={classes.sumFigure}>−<Money amount={data.discount} currency={data.currency} /></span>
              </div>
            ) : null}
            <div className={classes.sum}>
              <span className={classes.sumLabel}>{t('common.totals.shipping')}</span>
              <span className={classes.sumFigure}><Money amount={data.shipping} currency={data.currency} /></span>
            </div>
            <div className={`${classes.sum} ${classes.grand}`}>
              <span className={`${classes.sumLabel} ${classes.grandLabel}`}>{t('common.totals.total')}</span>
              <span className={`${classes.sumFigure} ${classes.grandFigure}`}><Money amount={data.total} currency={data.currency} /></span>
            </div>
          </div>
        </section>

        <p className={classes.meta}>{t('quotes.contactToOrder')}</p>
      </div>
    </div>
  );
}
