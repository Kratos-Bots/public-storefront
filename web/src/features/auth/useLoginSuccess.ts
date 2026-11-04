import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { fetchCart, putCart } from '@/api/cart.ts';
import { useCartStore } from '@/stores/cart.ts';
import { useSessionStore } from '@/stores/session.ts';
import { resetCartSync } from '@/features/cart/useServerCart.ts';
import { accessGate } from '@/app/access-gate.ts';
import { banGate } from '@/app/ban-gate.ts';
import { ApiError, errorMessage } from '@/lib/errors.ts';
import { textSnapshot } from '@/text/snapshot.ts';
import type { LoginResult } from '@/types/auth.ts';
import type { CartLineInput, ServerCartLine } from '@/types/cart.ts';

/** Where a customer lands when nothing said otherwise. */
export const DEFAULT_LANDING = '/account';

/**
 * A return path is only ever an in-app one. It arrives from a `?returnTo=`
 * query string, so anything that could resolve to another origin — a scheme, a
 * protocol-relative `//host`, the backslash browsers fold into a slash — is
 * refused rather than sanitised: an open redirect out of a shop that has just
 * minted a session token is worth being blunt about.
 */
export function safeReturnTo(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith('/')) return null;
  if (value.startsWith('//') || value.startsWith('/\\')) return null;
  return value;
}

/**
 * The cart the customer ends up with: everything the account already held, plus
 * everything this browser was carrying, quantities summed where they overlap.
 * Neither side loses a line — a phone picked up mid-shop and a laptop cart left
 * open last week are the same order.
 *
 * The server's lines keep their order and the browser-only ones follow, so the
 * cart a returning customer knows doesn't reshuffle at sign-in.
 */
export function unionCartLines(server: ServerCartLine[], local: CartLineInput[]): CartLineInput[] {
  const quantities = new Map<number, number>();
  for (const item of server) quantities.set(item.productId, item.quantity);
  for (const item of local) {
    quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  }
  return [...quantities].map(([productId, quantity]) => ({ productId, quantity }));
}

/**
 * Fold whatever this browser was carrying into the account's server cart and
 * adopt the result. Never fails the sign-in: if the merge breaks, the shopper is
 * told plainly and stays in local mode with every line they picked — adopting
 * the server cart here would quietly discard the lines the merge failed to save.
 */
export async function adoptAccountCart(client?: QueryClient): Promise<void> {
  try {
    const local = useCartStore.getState().mergeForLogin();
    const server = await fetchCart();
    const merged =
      local.length === 0 ? server : await putCart(unionCartLines(server.items, local));
    useCartStore.getState().replaceFromServer(merged);
    await client?.invalidateQueries({ queryKey: ['cart'] });
  } catch (err) {
    // The lockout screen says it better than a red notification would.
    if (err instanceof ApiError && err.isAccessDenied) return;
    notifications.show({
      message: errorMessage(err, textSnapshot().t('auth.login.basketFailed')),
      color: 'red',
    });
  }
}

/**
 * Make a login token the current session, without navigating anywhere or touching the cart's contents.
 * Shared by every sign-in and by guest checkout, which signs a brand-new customer in once their order is placed.
 *
 * The api client reads the token from the store to sign calls, so this has to run before the first of them.
 * A refusal recorded for a previous customer must not follow this one, and a previous session in this tab
 * can have left a debounce timer armed and a stale server cart cached; neither belongs to the new customer.
 */
export function startSession(result: LoginResult): void {
  accessGate.getState().reset();
  // The backend just let this customer in, so a ban noted earlier (an old marker) no longer holds.
  banGate.getState().clear();
  useSessionStore.getState().setSession(result.token, result.customer);
  resetCartSync();
}

/**
 * Everything that happens the moment a login token comes back, whichever
 * provider produced it: store the session, fold the guest cart into the
 * account's, then hand the customer back to whatever they were doing.
 *
 * The cart work is deliberately not allowed to fail the login. A shopper who
 * has just proved who they are is signed in; if the merge breaks they are told
 * plainly and keep every line they picked, in local mode, rather than being
 * dropped back at a sign-in page they have already passed.
 */
export function useLoginSuccess(): (result: LoginResult) => Promise<void> {
  const navigate = useNavigate();
  const client = useQueryClient();

  return useCallback(
    async (result: LoginResult) => {
      // Read where they were headed before writing anything: `setSession` swaps
      // the whole state object, so a snapshot taken before it is stale after it.
      const destination = safeReturnTo(useSessionStore.getState().returnTo) ?? DEFAULT_LANDING;
      // The cart calls below are signed with the token, so the session goes in first.
      startSession(result);

      await adoptAccountCart(client);

      useSessionStore.getState().setReturnTo(null);
      // A customer the shop refused cannot shop: the boundary shows the lockout
      // screen at `/`, which is the honest landing rather than a page that errors.
      navigate(accessGate.getState().denied ? '/' : destination, { replace: true });
    },
    [navigate, client],
  );
}
