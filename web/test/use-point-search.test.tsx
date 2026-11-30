import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { ApiError } from '@/lib/errors.ts';
import type { ServicePoint, ServicePointSearch } from '@/types/service-points.ts';

vi.mock('@/api/service-points.ts', () => ({ searchServicePoints: vi.fn() }));
import { searchServicePoints } from '@/api/service-points.ts';
import { clearPointSearchCache } from '@/features/checkout/usePointSearch.ts';
import { usePointSearch } from '@/features/checkout/usePointSearch.ts';

const postcodeMock = vi.fn();
const point = (id: string): ServicePoint => ({
  id, carrier: 'inpost', name: `Point ${id}`, street: 'Kirkgate', houseNumber: '14', postalCode: 'LS1 6BY', city: 'Leeds',
  country: 'GB', latitude: null, longitude: null, distance: 300,
});
const found = (...ids: string[]): ServicePointSearch => ({ available: true, carriers: ['inpost'], points: ids.map(point) });
/** A promise the test settles by hand, to order responses. */
function deferred<T>() {
  let resolve!: (v: T) => void; let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** The availability probe (no postcode) answers one network by default, so no tabs; a postcode search goes to `postcodeMock`. */
let probe: ServicePointSearch = { available: true, carriers: ['inpost'], points: [] };
beforeEach(() => {
  postcodeMock.mockReset();
  clearPointSearchCache();
  probe = { available: true, carriers: ['inpost'], points: [] };
  vi.mocked(searchServicePoints).mockImplementation(((c: string, p?: string, car?: string, s?: AbortSignal) => (p ? postcodeMock(c, p, car, s) : Promise.resolve(probe))) as typeof searchServicePoints);
});
afterEach(cleanup);

describe('usePointSearch', () => {
  it('starts idle, shows searching, then the results', async () => {
    const d = deferred<ServicePointSearch>();
    postcodeMock.mockReturnValueOnce(d.promise);
    const { result } = renderHook(() => usePointSearch('GB'));
    expect(result.current.state).toEqual({ status: 'idle' });
    act(() => result.current.search(' LS1 6BY '));
    expect(result.current.state).toEqual({ status: 'searching' });
    expect(postcodeMock).toHaveBeenCalledWith('GB', 'LS1 6BY', undefined, expect.any(AbortSignal));
    await act(async () => { d.resolve(found('1', '2')); await d.promise; });
    expect(result.current.state).toEqual({ status: 'results', points: [point('1'), point('2')] });
  });

  it('no points, or collection reported unavailable, is the empty state', async () => {
    postcodeMock.mockResolvedValueOnce(found());
    const { result } = renderHook(() => usePointSearch('GB'));
    await act(async () => { result.current.search('LS1'); });
    expect(result.current.state).toEqual({ status: 'empty' });
    postcodeMock.mockResolvedValueOnce({ available: false, carriers: [], points: [] });
    await act(async () => { result.current.search('LS2'); });
    expect(result.current.state).toEqual({ status: 'empty' });
  });

  it('drops points with no city, postcode, id or carrier; none left is empty', async () => {
    const noCity = { ...point('2'), city: '  ' };
    postcodeMock.mockResolvedValueOnce({ available: true, carriers: ['inpost'], points: [point('1'), noCity] });
    const { result } = renderHook(() => usePointSearch('GB'));
    await act(async () => { result.current.search('LS1'); });
    expect(result.current.state).toEqual({ status: 'results', points: [point('1')] });
    postcodeMock.mockResolvedValueOnce({ available: true, carriers: ['inpost'], points: [noCity, { ...point('3'), postalCode: '' }, { ...point('4'), carrier: ' ' }, { ...point('5'), id: '' }] });
    await act(async () => { result.current.search('LS2'); });
    expect(result.current.state).toEqual({ status: 'empty' });
  });

  it('a 429 is "busy"; any other failure is "failed"', async () => {
    const { result } = renderHook(() => usePointSearch('GB'));
    postcodeMock.mockRejectedValueOnce(new ApiError(429, 'Too many requests'));
    await act(async () => { result.current.search('LS1'); });
    expect(result.current.state).toEqual({ status: 'error', kind: 'busy' });
    postcodeMock.mockRejectedValueOnce(new ApiError(502, 'down'));
    await act(async () => { result.current.search('LS1'); });
    expect(result.current.state).toEqual({ status: 'error', kind: 'failed' });
  });

  it('ignores a postcode shorter than two characters and a search with no country', () => {
    const { result, rerender } = renderHook(({ c }) => usePointSearch(c), { initialProps: { c: 'GB' } });
    act(() => result.current.search(' L '));
    rerender({ c: '' });
    act(() => result.current.search('LS1 6BY'));
    expect(postcodeMock).not.toHaveBeenCalled();
    expect(result.current.state).toEqual({ status: 'idle' });
  });

  it('an older response never replaces a newer one', async () => {
    const first = deferred<ServicePointSearch>(); const second = deferred<ServicePointSearch>();
    postcodeMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => usePointSearch('GB'));
    act(() => result.current.search('LS1'));
    act(() => result.current.search('LS2'));
    expect((postcodeMock.mock.calls[0]![3] as AbortSignal).aborted).toBe(true);
    await act(async () => { second.resolve(found('new')); await second.promise; });
    await act(async () => { first.resolve(found('old')); await first.promise; });
    expect(result.current.state).toEqual({ status: 'results', points: [point('new')] });
  });

  it('changing the country drops a search in flight and returns to idle', async () => {
    const d = deferred<ServicePointSearch>();
    postcodeMock.mockReturnValueOnce(d.promise);
    const { result, rerender } = renderHook(({ c }) => usePointSearch(c), { initialProps: { c: 'GB' } });
    act(() => result.current.search('LS1'));
    rerender({ c: 'FR' });
    expect(result.current.state).toEqual({ status: 'idle' });
    await act(async () => { d.resolve(found('gb-point')); await d.promise; });
    expect(result.current.state).toEqual({ status: 'idle' });
  });
});

describe('usePointSearch networks and cache', () => {
  it('probes the country once with no postcode and reports its networks', async () => {
    probe = { available: true, carriers: ['mondial_relay', 'colissimo_direct'], points: [] };
    const { result } = renderHook(() => usePointSearch('FR'));
    expect(result.current.networks).toBeNull();
    await act(async () => { await Promise.resolve(); });
    expect(result.current.networks).toEqual(['mondial_relay', 'colissimo_direct']);
    expect(vi.mocked(searchServicePoints)).toHaveBeenCalledWith('FR', undefined, undefined, expect.any(AbortSignal));
  });

  it('a second picker on the same country reuses the probe', async () => {
    vi.mocked(searchServicePoints).mockClear();
    renderHook(() => usePointSearch('FR'));
    await act(async () => { await Promise.resolve(); });
    renderHook(() => usePointSearch('FR'));
    await act(async () => { await Promise.resolve(); });
    expect(vi.mocked(searchServicePoints)).toHaveBeenCalledTimes(1);
  });

  it('searches the asked network, and never repeats a country + postcode + network it has answered', async () => {
    postcodeMock.mockResolvedValue(found('1'));
    const { result } = renderHook(() => usePointSearch('FR'));
    await act(async () => { result.current.search('75001', 'colissimo_direct'); });
    expect(postcodeMock).toHaveBeenCalledWith('FR', '75001', 'colissimo_direct', expect.any(AbortSignal));
    await act(async () => { result.current.search('75001', 'mondial_relay'); });
    expect(postcodeMock).toHaveBeenCalledTimes(2);
    // Back to the first tab, with the postcode spelt differently: answered from the cache.
    await act(async () => { result.current.search('75 001', 'colissimo_direct'); });
    expect(postcodeMock).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: 'results', points: [point('1')] });
  });

  it('a failed probe leaves networks unknown (null) rather than empty', async () => {
    vi.mocked(searchServicePoints).mockRejectedValue(new ApiError(502, 'down'));
    const { result } = renderHook(() => usePointSearch('FR'));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.networks).toBeNull();
  });
});
