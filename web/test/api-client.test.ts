import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, unwrap, ApiError } from '@/api/client.ts';
import { useSessionStore } from '@/stores/session.ts';
import { closedGate } from '@/app/closed-gate.ts';
import { accessGate } from '@/app/access-gate.ts';
import { banGate } from '@/app/ban-gate.ts';
import { queryClient } from '@/lib/query-client.ts';
import { SETTINGS_KEY } from '@/app/settings.ts';

function mockFetch(status: number, body: unknown) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
}

describe('api client', () => {
  beforeEach(() => { useSessionStore.getState().clear(); closedGate.getState().setClosed(false); accessGate.getState().reset(); });
  afterEach(() => vi.restoreAllMocks());

  it('unwraps the envelope', async () => {
    mockFetch(200, { success: true, data: { a: 1 }, error: null });
    await expect(unwrap<{ a: number }>(api.get('storefront/settings'))).resolves.toEqual({ a: 1 });
  });

  it('adds the bearer token when a session exists', async () => {
    useSessionStore.getState().setSession('tok123', { id: 1, nickname: null });
    const spy = mockFetch(200, { success: true, data: null, error: null });
    await unwrap(api.get('storefront/profile'));
    const req = spy.mock.calls[0]![0] as Request;
    expect(req.headers.get('authorization')).toBe('Bearer tok123');
  });

  it('clears the session on 401 and throws ApiError', async () => {
    useSessionStore.getState().setSession('tok', { id: 1, nickname: null });
    mockFetch(401, { success: false, data: null, error: 'Unauthorized' });
    await expect(unwrap(api.get('storefront/cart'))).rejects.toMatchObject({ status: 401 });
    expect(useSessionStore.getState().token).toBeNull();
  });

  it('flips the closed gate on STOREFRONT_DISABLED', async () => {
    mockFetch(503, { success: false, data: null, error: 'STOREFRONT_DISABLED' });
    const err = await unwrap(api.get('storefront/cart')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).isStorefrontDisabled).toBe(true);
    expect(closedGate.getState().closed).toBe(true);
  });

  it('records an ACCESS_DENIED answer on the access gate and keeps the session', async () => {
    useSessionStore.getState().setSession('tok', { id: 1, nickname: 'A' });
    mockFetch(403, { success: false, data: null, error: 'ACCESS_DENIED' });
    await expect(unwrap(api.get('storefront/catalog'))).rejects.toMatchObject({ isAccessDenied: true });
    expect(accessGate.getState().denied).toBe(true);
    expect(useSessionStore.getState().token).toBe('tok');
  });

  it('locks the shop on ACCOUNT_BANNED with the reason, and keeps the session token', async () => {
    banGate.getState().clear();
    useSessionStore.getState().setSession('tok', { id: 1, nickname: 'A' });
    mockFetch(403, { success: false, data: { banReason: 'Chargeback abuse' }, error: 'ACCOUNT_BANNED' });
    const err = await unwrap(api.get('storefront/cart')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).isBanned).toBe(true);
    expect((err as ApiError).banReason).toBe('Chargeback abuse');
    expect(banGate.getState()).toMatchObject({ banned: true, reason: 'Chargeback abuse' });
    expect(useSessionStore.getState().token).toBe('tok');
    banGate.getState().clear();
  });

  it.each([[null], [{ banReason: null }], [{ banReason: '  ' }]])('locks with no reason when the body carries %j', async (data) => {
    banGate.getState().clear();
    mockFetch(403, { success: false, data, error: 'ACCOUNT_BANNED' });
    await expect(unwrap(api.get('storefront/cart'))).rejects.toMatchObject({ isBanned: true, banReason: null });
    expect(banGate.getState()).toMatchObject({ banned: true, reason: null });
    banGate.getState().clear();
  });

  it('does not lock on other 403s', async () => {
    banGate.getState().clear();
    mockFetch(403, { success: false, data: { banReason: 'x' }, error: 'ACCESS_DENIED' });
    await expect(unwrap(api.get('storefront/cart'))).rejects.toMatchObject({ isAccessDenied: true });
    expect(banGate.getState().banned).toBe(false);
  });

  it('invalidates the cached settings on a signed-out LOGIN_REQUIRED, so the boundary sees the new mode', async () => {
    queryClient.setQueryData(SETTINGS_KEY, { enabled: true });
    expect(queryClient.getQueryState(SETTINGS_KEY)?.isInvalidated).toBe(false);
    mockFetch(401, { success: false, data: null, error: 'LOGIN_REQUIRED' });
    await expect(unwrap(api.get('storefront/catalog'))).rejects.toMatchObject({ isLoginRequired: true });
    expect(queryClient.getQueryState(SETTINGS_KEY)?.isInvalidated).toBe(true);
  });

  it('leaves the settings cache alone for an ordinary 401', async () => {
    queryClient.setQueryData(SETTINGS_KEY, { enabled: true });
    mockFetch(401, { success: false, data: null, error: 'Unauthorized' });
    await expect(unwrap(api.get('storefront/cart'))).rejects.toMatchObject({ status: 401 });
    expect(queryClient.getQueryState(SETTINGS_KEY)?.isInvalidated).toBe(false);
  });

  it('does not touch the access gate for any other 403', async () => {
    mockFetch(403, { success: false, data: null, error: 'ACCOUNT_BANNED' });
    await expect(unwrap(api.get('storefront/profile'))).rejects.toBeInstanceOf(ApiError);
    expect(accessGate.getState().denied).toBe(false);
  });

  it('surfaces the backend message on 422', async () => {
    mockFetch(422, { success: false, data: null, error: 'Minimum spend of 50 not met' });
    await expect(unwrap(api.post('storefront/checkout/quote'))).rejects.toMatchObject({ status: 422, message: 'Minimum spend of 50 not met' });
  });
});
