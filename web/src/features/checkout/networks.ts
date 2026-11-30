// Pick-up networks: the carriers a collection point can belong to. Pure, so the picker and the
// order page share one set of names.

/** La Poste's own pick-up network (`colissimo` is SendCloud's separate one). */
export const COLISSIMO_DIRECT = 'colissimo_direct';

const NAMES: Record<string, string> = {
  colissimo_direct: 'Colissimo',
  colissimo: 'Colissimo (SendCloud)',
  mondial_relay: 'Mondial Relay',
};

/**
 * What a network is called to a shopper. A carrier code is never shown: known networks have their
 * own name, any other code is read as words (`dhl_parcel` is "Dhl Parcel"). A name that already
 * carries capitals (a parcel's carrier arrives as "Evri") is left alone.
 */
export function carrierLabel(carrier: string): string {
  const c = carrier.trim();
  const known = NAMES[c.toLowerCase()];
  if (known) return known;
  if (/^inpost(_|$)/i.test(c)) return 'InPost';
  if (c !== c.toLowerCase()) return c;
  // A short single-word slug is an acronym (dpd, ups), as the parcels card has always shown it.
  if (/^[a-z]{1,3}$/.test(c)) return c.toUpperCase();
  return c
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase());
}

/** The network to show: `current` while it is still offered, else the first one offered, else none. */
export function pickNetwork(carriers: string[], current: string | null): string | null {
  if (current !== null && carriers.includes(current)) return current;
  return carriers[0] ?? null;
}
