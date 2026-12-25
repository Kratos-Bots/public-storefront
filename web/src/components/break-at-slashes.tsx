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

/**
 * The same, and each slashed word ("USDT/USDC/PYUSD") moves to the next line whole, so "50.25 USDT/USDC/PYUSD"
 * breaks after the number. It still breaks at a slash where one line cannot hold it.
 */
export function keepSlashedWords(text: string): ReactNode {
  if (!text.includes('/')) return text;
  return text.split(' ').map((word, i) => (
    <Fragment key={i}>
      {i > 0 ? ' ' : null}
      {word.includes('/') ? <span style={{ display: 'inline-block' }}>{breakAtSlashes(word)}</span> : word}
    </Fragment>
  ));
}
