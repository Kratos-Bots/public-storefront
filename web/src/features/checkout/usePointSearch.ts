import { useCallback, useEffect, useRef, useState } from 'react';
import { searchServicePoints } from '@/api/service-points.ts';
import { ApiError } from '@/lib/errors.ts';
import type { ServicePoint, ServicePointSearch } from '@/types/service-points.ts';

export type PointSearchState =
  | { status: 'idle' }
  | { status: 'searching' }
  | { status: 'results'; points: ServicePoint[] }
  | { status: 'empty' }
  /** `busy`: the shopper has searched too often (429). `failed`: anything else. */
  | { status: 'error'; kind: 'busy' | 'failed' };

const IDLE: PointSearchState = { status: 'idle' };

/**
 * Answers kept for the page session, keyed by country + postcode + network. The backend allows 60 searches per
 * 15 minutes per shopper, so a repeat (switching back to a tab, reopening the picker) never spends another.
 * Only successful answers are kept; a failure is tried again.
 */
const cache = new Map<string, ServicePointSearch>();
export const clearPointSearchCache = () => cache.clear();
const keyOf = (country: string, postcode: string, carrier: string | null) =>
  `${country}|${postcode.replace(/\s+/g, '').toUpperCase()}|${carrier ?? ''}`;

const usable = (found: ServicePointSearch): ServicePoint[] =>
  // A point the order endpoint would reject (no city, postcode, id or carrier) is never offered.
  found.available ? found.points.filter((p) => [p.id, p.carrier, p.city, p.postalCode].every((v) => typeof v === 'string' && v.trim() !== '')) : [];

/**
 * Collection points near a postcode in `country`, and the networks that serve it (`networks`: one availability
 * probe per country, null until it answers or if it fails). Each search aborts the one
 * before it and carries a sequence number, so a slow earlier answer can never
 * replace a later one, and an answer for a country the shopper has since left
 * is dropped. Results are not kept across a country change.
 */
export function usePointSearch(country: string): {
  state: PointSearchState;
  networks: string[] | null;
  /** True once the availability probe has answered or failed: until then the network to search is not known. */
  probeSettled: boolean;
  search: (postcode: string, carrier?: string | null) => void;
  clear: () => void;
} {
  const [state, setState] = useState<PointSearchState>(IDLE);
  const [probed, setProbed] = useState<{ country: string; carriers: string[] } | null>(null);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const seq = useRef(0);
  const inFlight = useRef<AbortController | null>(null);

  useEffect(() => {
    seq.current += 1;
    inFlight.current?.abort();
    setState(IDLE);
  }, [country]);

  useEffect(() => () => inFlight.current?.abort(), []);

  // The availability probe: a search with no postcode. Once per country per page session.
  useEffect(() => {
    if (!country) return;
    const key = keyOf(country, '', null);
    const hit = cache.get(key);
    if (hit) {
      setProbed({ country, carriers: hit.carriers });
      return;
    }
    const controller = new AbortController();
    searchServicePoints(country, undefined, undefined, controller.signal).then(
      (found) => {
        if (controller.signal.aborted || !found || !Array.isArray(found.carriers)) return;
        cache.set(key, found);
        setProbed({ country, carriers: found.available ? found.carriers : [] });
      },
      () => {
        if (!controller.signal.aborted) setFailedFor(country);
      },
    );
    return () => controller.abort();
  }, [country]);

  const search = useCallback(
    (postcode: string, carrier: string | null = null) => {
      const query = postcode.trim();
      if (query.length < 2 || !country) return;
      inFlight.current?.abort();
      const mine = (seq.current += 1);
      const key = keyOf(country, query, carrier);
      const hit = cache.get(key);
      if (hit) {
        const points = usable(hit);
        setState(points.length > 0 ? { status: 'results', points } : { status: 'empty' });
        return;
      }
      const controller = new AbortController();
      inFlight.current = controller;
      setState({ status: 'searching' });
      searchServicePoints(country, query, carrier ?? undefined, controller.signal).then(
        (found) => {
          if (mine !== seq.current) return;
          cache.set(key, found);
          const points = usable(found);
          setState(points.length > 0 ? { status: 'results', points } : { status: 'empty' });
        },
        (err: unknown) => {
          if (mine !== seq.current) return;
          setState({ status: 'error', kind: err instanceof ApiError && err.status === 429 ? 'busy' : 'failed' });
        },
      );
    },
    [country],
  );

  /** Back to the prompt, dropping any search in flight (a tab switched with no postcode to search). */
  const clear = useCallback(() => {
    seq.current += 1;
    inFlight.current?.abort();
    setState(IDLE);
  }, []);

  const networks = probed && probed.country === country ? probed.carriers : null;
  return { state, networks, probeSettled: networks !== null || failedFor === country, search, clear };
}
