import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MantineProvider } from '@mantine/core';

const h = vi.hoisted(() => ({ fetchProfile: vi.fn(), builder: false }));
vi.mock('@/api/profile.ts', () => ({ fetchProfile: h.fetchProfile }));
vi.mock('@/app/builder-gate.ts', async (orig) => ({
  ...(await orig<typeof import('@/app/builder-gate.ts')>()),
  isBuilderMode: () => h.builder,
}));
vi.mock('@/components/Brand.tsx', () => ({ Brand: () => <span>brand</span> }));

import { ApiError } from '@/lib/errors.ts';
import { banGate, isBanLocked, TOKENLESS_BAN_TTL_MS } from '@/app/ban-gate.ts';
import { BanGate } from '@/app/BanGate.tsx';
import { BannedPage } from '@/features/access/BannedPage.tsx';
import { SETTINGS_KEY } from '@/app/settings.ts';
import { useSessionStore } from '@/stores/session.ts';
import type { StorefrontSettings } from '@/types/settings.ts';

const settings = {
  enabled: true,
  brand: { name: 'Example Shop', shortName: 'EXAMPLE', tagline: '', title: 'Example Shop', description: '', logoUrl: null, faviconUrl: null, logoHeight: 28, links: { whatsapp: null, telegram: null } },
  access: { storefront: 'public', registration: true, deniedMessage: '', deniedButtons: [{ label: 'Message us', url: 'https://t.me/example' }] },
} as unknown as StorefrontSettings;

function mount(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(SETTINGS_KEY, settings);
  return render(
    <QueryClientProvider client={client}>
      <MantineProvider env="test">{ui}</MantineProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  h.builder = false;
  h.fetchProfile.mockReset();
  banGate.getState().clear();
  useSessionStore.getState().clear();
});
afterEach(cleanup);

describe('BannedPage', () => {
  it("shows the shop's reason as plain text, the contact buttons, and no way out", () => {
    mount(<BannedPage reason={'<b>Chargebacks</b>'} />);
    expect(screen.getByRole('heading', { name: 'Your account is suspended' })).toBeInTheDocument();
    expect(screen.getByText('<b>Chargebacks</b>')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Message us' })).toHaveAttribute('href', 'https://t.me/example');
    expect(screen.queryByText('The shop hasn’t shared a reason.')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/sign out/i)).toBeNull();
    expect(screen.queryByText(/my orders/i)).toBeNull();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('falls back to generic copy when there is no reason', () => {
    mount(<BannedPage reason={null} />);
    expect(screen.getByText('The shop hasn’t shared a reason.')).toBeInTheDocument();
    expect(screen.queryByText('The shop gave this reason')).toBeNull();
  });
});

describe('isBanLocked', () => {
  const now = 1_000_000_000_000;
  it('is off when not banned and in builder mode', () => {
    expect(isBanLocked({ banned: false, at: now }, true, now)).toBe(false);
    h.builder = true;
    expect(isBanLocked({ banned: true, at: now }, true, now)).toBe(false);
  });
  it('always locks while a session token exists', () => {
    expect(isBanLocked({ banned: true, at: now - 10 * TOKENLESS_BAN_TTL_MS }, true, now)).toBe(true);
  });
  it('expires a token-less marker after 24 hours', () => {
    expect(isBanLocked({ banned: true, at: now - TOKENLESS_BAN_TTL_MS + 1000 }, false, now)).toBe(true);
    expect(isBanLocked({ banned: true, at: now - TOKENLESS_BAN_TTL_MS - 1 }, false, now)).toBe(false);
    expect(isBanLocked({ banned: true, at: null }, false, now)).toBe(false);
  });
});

describe('banGate store', () => {
  it('records the reason and a timestamp, and never activates in builder mode', () => {
    banGate.getState().setBanned('Reason');
    expect(banGate.getState()).toMatchObject({ banned: true, reason: 'Reason' });
    expect(banGate.getState().at).toBeTypeOf('number');
    banGate.getState().clear();
    h.builder = true;
    banGate.getState().setBanned('Reason');
    expect(banGate.getState().banned).toBe(false);
  });
  it('persists to localStorage', () => {
    banGate.getState().setBanned('Persisted');
    expect(JSON.parse(localStorage.getItem('sf-ban-v1')!).state).toMatchObject({ banned: true, reason: 'Persisted' });
  });
});

describe('BanGate', () => {
  it('shows the shop when not banned', () => {
    mount(<BanGate><div>shop</div></BanGate>);
    expect(screen.getByText('shop')).toBeInTheDocument();
    expect(h.fetchProfile).not.toHaveBeenCalled();
  });

  it('replaces the shop at once when banned, and re-checks nothing without a session', () => {
    banGate.getState().setBanned('Because');
    mount(<BanGate><div>shop</div></BanGate>);
    expect(screen.queryByText('shop')).toBeNull();
    expect(screen.getByText('Because')).toBeInTheDocument();
    expect(h.fetchProfile).not.toHaveBeenCalled();
  });

  it('drops a token-less marker older than a day and shows the shop', async () => {
    banGate.getState().setBanned('Old');
    banGate.setState({ at: Date.now() - TOKENLESS_BAN_TTL_MS - 5 });
    mount(<BanGate><div>shop</div></BanGate>);
    expect(screen.getByText('shop')).toBeInTheDocument();
    await waitFor(() => expect(banGate.getState().banned).toBe(false));
  });

  it('with a session, re-checks once; success means unbanned', async () => {
    useSessionStore.getState().setSession('tok', { id: 1, nickname: null });
    banGate.getState().setBanned('Because');
    h.fetchProfile.mockResolvedValue({});
    mount(<BanGate><div>shop</div></BanGate>);
    expect(screen.queryByText('shop')).toBeNull();
    await waitFor(() => expect(screen.getByText('shop')).toBeInTheDocument());
    expect(h.fetchProfile).toHaveBeenCalledTimes(1);
    expect(banGate.getState().banned).toBe(false);
  });

  it('a 401 clears the gate', async () => {
    useSessionStore.getState().setSession('tok', { id: 1, nickname: null });
    banGate.getState().setBanned('Because');
    h.fetchProfile.mockRejectedValue(new ApiError(401, 'Unauthorized'));
    mount(<BanGate><div>shop</div></BanGate>);
    await waitFor(() => expect(screen.getByText('shop')).toBeInTheDocument());
    expect(banGate.getState().banned).toBe(false);
  });

  it('a network error keeps the page', async () => {
    useSessionStore.getState().setSession('tok', { id: 1, nickname: null });
    banGate.getState().setBanned('Because');
    h.fetchProfile.mockRejectedValue(new ApiError(0, 'Network'));
    mount(<BanGate><div>shop</div></BanGate>);
    await waitFor(() => expect(h.fetchProfile).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(banGate.getState().banned).toBe(true);
    expect(screen.getByText('Because')).toBeInTheDocument();
  });

  it('never locks in builder mode', () => {
    banGate.setState({ banned: true, reason: 'x', at: Date.now() });
    h.builder = true;
    mount(<BanGate><div>shop</div></BanGate>);
    expect(screen.getByText('shop')).toBeInTheDocument();
  });
});
