import type { CryptoOption } from '@/types/checkout.ts';
import { textKey, type TextApi } from '@/text/snapshot.ts';

export interface NetworkGroup {
  network: string;
  /** The network's name as the shop labels it (the first row's). */
  label: string;
  options: CryptoOption[];
}

/**
 * One group per network, networks in the order they first appear and rows in the order given: the backend's
 * list is the shop's own order, so grouping must not re-sort it. A coin sent on the wrong network is lost, so
 * the network, not the coin kind, is what the picker is organised around.
 */
export function groupByNetwork(options: CryptoOption[]): NetworkGroup[] {
  const groups = new Map<string, NetworkGroup>();
  for (const o of options) {
    const group = groups.get(o.network);
    if (group) group.options.push(o);
    else groups.set(o.network, { network: o.network, label: o.networkLabel, options: [o] });
  }
  return [...groups.values()];
}

const norm = (s: string) => s.trim().toLowerCase();

/** A native coin whose label is its chain's name ("Litecoin" on Litecoin): "Litecoin on Litecoin" would only stutter. */
export function namesNetworkAsCoin(o: CryptoOption): boolean {
  return norm(o.coinLabel) === norm(o.networkLabel);
}

/**
 * One option in a phrase ("USDT on Polygon"), for the Review line and the order page's Pay button. The button passes
 * the short unit as `coin`.
 */
export function comboPhrase(t: TextApi['t'], o: CryptoOption, coin: string = o.coinLabel): string {
  return namesNetworkAsCoin(o) ? o.coinLabel : t(textKey('checkout.crypto.coinOnNetwork'), { coin, network: o.networkLabel });
}

/**
 * The option a chosen coin and network stand for. The exact coin wins; failing that, the option on that network which
 * accepts it, so a remembered "usdc" still finds the merged stablecoin option. What gets sent is that option's `coin`.
 */
export function findOption(options: readonly CryptoOption[] | undefined, coin: string, network: string): CryptoOption | null {
  const onNetwork = (options ?? []).filter((o) => o.network === network);
  return onNetwork.find((o) => o.coin === coin) ?? onNetwork.find((o) => o.acceptedCoins?.includes(coin)) ?? null;
}

/** The coin as named beside an amount or an address: "USDT/USDC" for a merged option, else its label. */
export const coinUnitOf = (o: { coinLabel: string; coinUnit?: string }): string => o.coinUnit || o.coinLabel;
