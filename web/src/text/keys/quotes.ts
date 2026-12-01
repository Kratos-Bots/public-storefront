import { defineTextArea } from '@/text/define.ts';

/** Area `quotes`: the quotes the shop has sent a signed-in shopper (/account/quotes). */
export default defineTextArea('quotes', {
  'list.title': { en: 'Quotes', max: 60 },
  'list.count': { en: { one: '{count} quote', other: '{count} quotes' }, max: 40 },
  'list.items': { en: { one: '{count} item', other: '{count} items' }, max: 40 },
  'list.validUntil': { en: 'Valid until {date}', max: 60 },
  'list.noExpiry': { en: 'No expiry date', max: 60 },
  'list.loadFailedTitle': { en: "We couldn't load your quotes", max: 80 },
  'list.loadFailedBody': { en: 'Your quotes are safe — this was a hiccup between your browser and us.' },
  'list.emptyTitle': { en: 'No quotes right now', max: 80 },
  'list.emptyBody': { en: 'When we send you a quote, it appears here.' },
  'detail.title': { en: 'Quote', max: 30 },
  'detail.back': { en: 'All quotes', max: 40 },
  'detail.prepared': { en: 'Prepared {date}', max: 60 },
  'detail.validUntil': { en: 'Valid until {date}', max: 60 },
  'detail.expired': { en: 'This quote expired on {date}. Contact us if you would still like these items.', max: 160 },
  'detail.message': { en: 'Message from us', max: 40 },
  'detail.items': { en: 'Items', max: 40 },
  'detail.lines': { en: { one: '{count} line', other: '{count} lines' }, max: 40 },
  'detail.loadFailedTitle': { en: "We couldn't load that quote", max: 80 },
  'detail.loadFailedBody': { en: 'The quote is safe — this was a hiccup between your browser and us.' },
  'contactToOrder': { en: 'Contact us to place this order', max: 80 },
  'gone.title': { en: 'This quote is no longer available', max: 80 },
  'gone.body': { en: 'It may have been replaced, withdrawn or turned into an order.' },
  'gone.action': { en: 'Go to your orders', max: 40 },
});
