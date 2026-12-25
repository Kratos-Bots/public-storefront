import { Fragment, type ReactNode } from 'react';

/**
 * "USDT/USDC/PYUSD" may wrap after a slash and nowhere inside a name. `<wbr>` leaves the text itself untouched, so
 * the accessible name and a hand copy still read it whole.
 */
export function breakAtSlashes(text: string): ReactNode {
  const parts = text.split('/');
  if (parts.length === 1) return text;
  return parts.map((part, i) => (
    <Fragment key={i}>
      {part}
      {i < parts.length - 1 ? <>/<wbr /></> : null}
    </Fragment>
  ));
}
