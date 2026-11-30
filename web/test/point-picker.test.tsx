import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { ApiError } from '@/lib/errors.ts';
import type { ServicePoint, ServicePointSearch } from '@/types/service-points.ts';

vi.mock('@/api/service-points.ts', () => ({ searchServicePoints: vi.fn() }));
import { searchServicePoints } from '@/api/service-points.ts';
import { clearPointSearchCache } from '@/features/checkout/usePointSearch.ts';
import { PointPicker } from '@/features/checkout/PointPicker.tsx';

const postcodeMock = vi.fn();
const point = (over: Partial<ServicePoint> = {}): ServicePoint => ({
  id: '1', carrier: 'inpost', name: 'Tesco Express', street: 'Kirkgate', houseNumber: '14', postalCode: 'LS1 6BY', city: 'Leeds',
  country: 'GB', latitude: null, longitude: null, distance: 340, ...over,
});

const mount = (over: Partial<Parameters<typeof PointPicker>[0]> = {}) => {
  const props = { country: 'GB', value: null, postcode: '', onPostcodeChange: vi.fn(), onChoose: vi.fn(), ...over };
  render(<MantineProvider env="test"><PointPicker {...props} /></MantineProvider>);
  return props;
};
const search = async () => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Search' })); }); };

/** The availability probe (no postcode) answers one network by default, so no tabs; a postcode search goes to `postcodeMock`. */
let probe: ServicePointSearch = { available: true, carriers: ['inpost'], points: [] };
beforeEach(() => {
  postcodeMock.mockReset();
  clearPointSearchCache();
  probe = { available: true, carriers: ['inpost'], points: [] };
  vi.mocked(searchServicePoints).mockImplementation(((c: string, p?: string, car?: string, s?: AbortSignal) => (p ? postcodeMock(c, p, car, s) : Promise.resolve(probe))) as typeof searchServicePoints);
});
afterEach(cleanup);

describe('PointPicker', () => {
  it('prompts before any search', () => {
    mount();
    expect(screen.getByText('Enter a postcode to find collection points near you.')).toBeTruthy();
  });

  it('searches the typed postcode and lists the points with address, carrier and distance', async () => {
    postcodeMock.mockResolvedValueOnce({ available: true, carriers: ['inpost'], points: [point(), point({ id: '2', name: 'News Plus', distance: null })] });
    mount({ postcode: 'LS1 6BY' });
    await search();
    expect(postcodeMock).toHaveBeenCalledWith('GB', 'LS1 6BY', 'inpost', expect.any(AbortSignal));
    const rows = screen.getAllByRole('radio');
    expect(rows).toHaveLength(2);
    expect(screen.getByText('Tesco Express')).toBeTruthy();
    expect(screen.getAllByText('Kirkgate 14, Leeds')).toHaveLength(2);
    expect(screen.getByText('0.3 km')).toBeTruthy();
    expect(screen.getAllByText('InPost')).toHaveLength(2);
  });

  it('Enter in the postcode box searches', async () => {
    postcodeMock.mockResolvedValueOnce({ available: true, carriers: [], points: [point()] });
    mount({ postcode: 'LS1' });
    await act(async () => { fireEvent.keyDown(screen.getByLabelText('Postcode'), { key: 'Enter' }); });
    expect(postcodeMock).toHaveBeenCalledTimes(1);
  });

  it('choosing a row reports the point', async () => {
    postcodeMock.mockResolvedValueOnce({ available: true, carriers: [], points: [point(), point({ id: '2', name: 'News Plus' })] });
    const props = mount({ postcode: 'LS1' });
    await search();
    fireEvent.click(screen.getByRole('radio', { name: /News Plus/ }));
    expect(props.onChoose).toHaveBeenCalledWith(point({ id: '2', name: 'News Plus' }));
  });

  it('shows the chosen point with a Change action, and Change brings the search back', () => {
    mount({ value: point(), postcode: 'LS1 6BY' });
    expect(screen.getByText('Your collection point')).toBeTruthy();
    expect(screen.getByText('Tesco Express')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy();
  });

  it('says so when nothing is found, when the lookup fails and when searching too often', async () => {
    postcodeMock.mockResolvedValueOnce({ available: true, carriers: [], points: [] });
    mount({ postcode: 'ZZ1' });
    await search();
    expect(screen.getByText('No collection points found near that postcode. Try another.')).toBeTruthy();
    clearPointSearchCache(); // a repeat of the same postcode is answered from the page session's cache
    postcodeMock.mockRejectedValueOnce(new ApiError(502, 'down'));
    await search();
    expect(screen.getByText("We couldn't load collection points. Please try again.")).toBeTruthy();
    postcodeMock.mockRejectedValueOnce(new ApiError(429, 'slow down'));
    await search();
    expect(screen.getByText('Too many searches. Please wait a minute and try again.')).toBeTruthy();
  });

  it('announces how many points a search found', async () => {
    postcodeMock.mockResolvedValueOnce({ available: true, carriers: [], points: [point(), point({ id: '2' })] });
    mount({ postcode: 'LS1' });
    await search();
    expect(screen.getByText('2 collection points found')).toBeTruthy();
  });

  it('says "1 collection point found" for a single result', async () => {
    postcodeMock.mockResolvedValueOnce({ available: true, carriers: [], points: [point()] });
    mount({ postcode: 'LS1' });
    await search();
    expect(screen.getByText('1 collection point found')).toBeTruthy();
  });

  it('two pickers on one page use different radio group names', async () => {
    postcodeMock.mockResolvedValue({ available: true, carriers: [], points: [point(), point({ id: '2', name: 'News Plus' })] });
    const props = { country: 'GB', value: null, postcode: 'LS1', onPostcodeChange: vi.fn(), onChoose: vi.fn() };
    render(
      <MantineProvider env="test">
        <div data-testid="a"><PointPicker {...props} /></div>
        <div data-testid="b"><PointPicker {...props} /></div>
      </MantineProvider>,
    );
    for (const button of screen.getAllByRole('button', { name: 'Search' })) {
      await act(async () => { fireEvent.click(button); });
    }
    const names = (id: string) => within(screen.getByTestId(id)).getAllByRole('radio').map((r) => (r as HTMLInputElement).name);
    const a = names('a'); const b = names('b');
    expect(a).toHaveLength(2);
    expect(new Set(a).size).toBe(1);
    expect(new Set(b).size).toBe(1);
    expect(a[0]).not.toBe('');
    expect(b[0]).not.toBe('');
    expect(a[0]).not.toBe(b[0]);
  });

  it('Keep returns to the summary without choosing anything', () => {
    const props = mount({ value: point(), postcode: 'LS1 6BY' });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep Tesco Express' }));
    expect(screen.getByText('Your collection point')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull();
    expect(props.onChoose).not.toHaveBeenCalled();
  });

  it('activating the point already chosen closes the search, choosing another reports it once', async () => {
    postcodeMock.mockResolvedValue({ available: true, carriers: [], points: [point(), point({ id: '2', name: 'News Plus' })] });
    const props = mount({ value: point(), postcode: 'LS1' });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await search();
    fireEvent.click(screen.getByRole('radio', { name: /News Plus/ }));
    expect(props.onChoose).toHaveBeenCalledTimes(1);
    expect(props.onChoose).toHaveBeenCalledWith(point({ id: '2', name: 'News Plus' }));
  });

  it('activating the point already chosen brings the summary back without reporting it', async () => {
    postcodeMock.mockResolvedValue({ available: true, carriers: [], points: [point(), point({ id: '2', name: 'News Plus' })] });
    const props = mount({ value: point(), postcode: 'LS1' });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await search();
    expect(screen.queryByText('Your collection point')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Tesco Express/ }));
    expect(screen.getByText('Your collection point')).toBeTruthy();
    expect(props.onChoose).not.toHaveBeenCalled();
  });

  it('seeds an empty postcode once, and only when given a seed', () => {
    const seeded = mount({ postcode: '', seedPostcode: 'LS1 6BY' });
    expect(seeded.onPostcodeChange).toHaveBeenCalledTimes(1);
    expect(seeded.onPostcodeChange).toHaveBeenCalledWith('LS1 6BY');
    cleanup();
    expect(mount({ postcode: '' }).onPostcodeChange).not.toHaveBeenCalled();
    cleanup();
    expect(mount({ postcode: 'AB1', seedPostcode: 'LS1 6BY' }).onPostcodeChange).not.toHaveBeenCalled();
    cleanup();
    expect(mount({ postcode: '', seedPostcode: 'LS1 6BY', value: point() }).onPostcodeChange).not.toHaveBeenCalled();
  });

  it('keeps Search focusable while searching and sends no duplicate request', async () => {
    let resolve!: (v: Awaited<ReturnType<typeof searchServicePoints>>) => void;
    postcodeMock.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    mount({ postcode: 'LS1 6BY' });
    await act(async () => {}); // the availability probe answers
    const button = screen.getByRole('button', { name: 'Search' }) as HTMLButtonElement;
    fireEvent.click(button);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(postcodeMock).toHaveBeenCalledTimes(1);
    await act(async () => { resolve({ available: true, carriers: [], points: [point()] }); });
  });

  it('shows the step’s error', () => {
    mount({ error: 'Choose a collection point' });
    expect(screen.getByText('Choose a collection point')).toBeTruthy();
  });
});

describe('PointPicker with a single network', () => {
  it('sends the only network as the carrier and lists its points, with no tabs', async () => {
    probe = { available: true, carriers: ['colissimo_direct'], points: [] };
    postcodeMock.mockResolvedValueOnce({
      available: true,
      carriers: ['colissimo_direct'],
      points: [point({ carrier: 'colissimo_direct', name: 'Relais du Parc' })],
    });
    mount({ country: 'FR', postcode: '75001' });
    await act(async () => {});
    await search();
    expect(postcodeMock).toHaveBeenCalledTimes(1);
    expect(postcodeMock).toHaveBeenCalledWith('FR', '75001', 'colissimo_direct', expect.any(AbortSignal));
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByText('Relais du Parc')).toBeTruthy();
  });

  it('a search asked for before the probe answers waits for it and is sent once, with the network', async () => {
    let answer!: (v: ServicePointSearch) => void;
    vi.mocked(searchServicePoints).mockImplementation(((c: string, p?: string, car?: string, s?: AbortSignal) =>
      p ? postcodeMock(c, p, car, s) : new Promise((r) => { answer = r; })) as typeof searchServicePoints);
    postcodeMock.mockResolvedValueOnce({ available: true, carriers: ['colissimo_direct'], points: [point({ carrier: 'colissimo_direct' })] });
    mount({ country: 'FR', postcode: '75001' });
    await search();
    expect(postcodeMock).not.toHaveBeenCalled();
    await act(async () => { answer({ available: true, carriers: ['colissimo_direct'], points: [] }); });
    expect(postcodeMock).toHaveBeenCalledTimes(1);
    expect(postcodeMock).toHaveBeenCalledWith('FR', '75001', 'colissimo_direct', expect.any(AbortSignal));
  });

  it('still searches, without a carrier, when the probe fails', async () => {
    vi.mocked(searchServicePoints).mockImplementation(((c: string, p?: string, car?: string, s?: AbortSignal) =>
      p ? postcodeMock(c, p, car, s) : Promise.reject(new Error('down'))) as typeof searchServicePoints);
    postcodeMock.mockResolvedValueOnce({ available: true, carriers: [], points: [point()] });
    mount({ postcode: 'LS1' });
    await act(async () => {});
    await search();
    expect(postcodeMock).toHaveBeenCalledWith('GB', 'LS1', undefined, expect.any(AbortSignal));
  });
});

describe('PointPicker network tabs', () => {
  const two: ServicePointSearch = { available: true, carriers: ['mondial_relay', 'colissimo_direct'], points: [] };
  const inNetwork = (carrier: string) => (_c: string, _p: string, asked?: string) =>
    Promise.resolve({ available: true, carriers: [], points: [point({ id: carrier + '-1', carrier, name: carrier + ' point', country: 'FR' })].filter((p) => !asked || p.carrier === asked) });
  const settle = () => act(async () => { await Promise.resolve(); });

  it('one network shows no tabs', async () => {
    mount();
    await settle();
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('two networks show a tab each, by display name, and a search covers the tab shown', async () => {
    probe = two;
    postcodeMock.mockImplementation(inNetwork('mondial_relay'));
    mount({ country: 'FR', postcode: '75001' });
    await settle();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Mondial Relay', 'Colissimo']);
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
    await search();
    expect(postcodeMock).toHaveBeenLastCalledWith('FR', '75001', 'mondial_relay', expect.any(AbortSignal));
    expect(screen.getByText('mondial_relay point')).toBeTruthy();
  });

  it('switching tab searches that network at once and lists only its points', async () => {
    probe = two;
    postcodeMock.mockImplementation((c: string, p: string, asked?: string) => inNetwork(asked ?? 'mondial_relay')(c, p, asked));
    mount({ country: 'FR', postcode: '75001' });
    await settle();
    await search();
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Colissimo' })); });
    expect(postcodeMock).toHaveBeenLastCalledWith('FR', '75001', 'colissimo_direct', expect.any(AbortSignal));
    expect(screen.getByText('colissimo_direct point')).toBeTruthy();
    expect(screen.queryByText('mondial_relay point')).toBeNull();
    expect(screen.getByText('Colissimo texts and emails the pick-up code — a mobile number is needed')).toBeTruthy();
  });

  it('switching tab with no postcode searches nothing and clears the old list', async () => {
    probe = two;
    postcodeMock.mockImplementation(inNetwork('mondial_relay'));
    mount({ country: 'FR', postcode: '' });
    await settle();
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Colissimo' })); });
    expect(postcodeMock).not.toHaveBeenCalled();
  });

  it('opens on the tab of the chosen point, which stays shown until another is picked', async () => {
    probe = two;
    const props = mount({ country: 'FR', postcode: '75001', value: point({ carrier: 'colissimo_direct', name: 'Relais Test', country: 'FR' }) });
    await settle();
    expect(screen.getByText('Relais Test')).toBeTruthy();
    postcodeMock.mockImplementation(inNetwork('colissimo_direct'));
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('tab', { name: 'Colissimo' }).getAttribute('aria-selected')).toBe('true');
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Mondial Relay' })); });
    expect(screen.getByRole('button', { name: 'Keep Relais Test' })).toBeTruthy();
    expect(props.onChoose).not.toHaveBeenCalled();
  });

  it('reports the offered networks once the probe answers', async () => {
    probe = two;
    const onNetworks = vi.fn();
    mount({ country: 'FR', onNetworks });
    await settle();
    expect(onNetworks).toHaveBeenCalledWith(['mondial_relay', 'colissimo_direct']);
  });
});
