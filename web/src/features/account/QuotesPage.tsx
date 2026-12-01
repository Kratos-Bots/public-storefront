import { Button } from '@mantine/core';
import { Link } from 'react-router';
import { EmptyState } from '@/components/EmptyState.tsx';
import { Money } from '@/components/Money.tsx';
import { PageSkeleton } from '@/components/PageSkeleton.tsx';
import { useQuotes } from '@/features/account/quotes-queries.ts';
import { formatDate } from '@/lib/format.ts';
import { rowAnim } from '@/lib/motion.ts';
import { useText } from '@/text/runtime.tsx';
import classes from '@/features/account/Account.module.css';

/** `YYYY-MM-DD` at midday UTC, so a calendar day formats as that day in any timezone. */
export const quoteDay = (day: string): string => formatDate(`${day}T12:00:00Z`);

/**
 * The quotes the shop has sent this customer, newest first: one ruled row each, in the order book's idiom.
 * Read-only — a quote is accepted by talking to the shop, not here.
 */
export function QuotesPage() {
  const { t, tp } = useText();
  const quotes = useQuotes();

  if (quotes.isPending) return <PageSkeleton inline />;
  if (quotes.isError) {
    return (
      <EmptyState
        eyebrow={t('account.nav.quotes')}
        title={t('quotes.list.loadFailedTitle')}
        description={t('quotes.list.loadFailedBody')}
        action={<Button variant="default" size="sm" onClick={() => void quotes.refetch()}>{t('common.actions.tryAgain')}</Button>}
      />
    );
  }
  const rows = quotes.data;
  if (rows.length === 0) {
    return (
      <EmptyState
        eyebrow={t('account.nav.quotes')}
        title={t('quotes.list.emptyTitle')}
        description={t('quotes.list.emptyBody')}
        action={<Button component={Link} to="/account/orders" variant="default" size="sm">{t('account.nav.orders')}</Button>}
      />
    );
  }
  return (
    <div className={classes.body}>
      <div className={classes.sectionHead}>
        <h2 className={classes.sectionTitle}>{t('quotes.list.title')}</h2>
        <span className={classes.sectionNote}>{tp('quotes.list.count', rows.length)}</span>
      </div>
      <ul className={classes.orders}>
        {rows.map((quote, i) => (
          <li key={quote.reference} {...rowAnim(i)}>
            <Link to={`/account/quotes/${encodeURIComponent(quote.reference)}`} className={classes.order}>
              <span className={classes.ref}>{quote.reference}</span>
              <span className={classes.total}><Money amount={quote.total} currency={quote.currency} /></span>
              <span className={classes.date}>
                {quote.validUntil ? t('quotes.list.validUntil', { date: quoteDay(quote.validUntil) }) : t('quotes.list.noExpiry')}
              </span>
              <span className={classes.date} style={{ gridColumn: 2, justifySelf: 'end' }}>
                {tp('quotes.list.items', quote.items.reduce((n, item) => n + item.quantity, 0))}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
