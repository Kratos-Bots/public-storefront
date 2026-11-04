import { useEffect, useRef, type ReactNode } from 'react';
import { fetchProfile } from '@/api/profile.ts';
import { ApiError } from '@/lib/errors.ts';
import { banGate, isBanLocked } from '@/app/ban-gate.ts';
import { BannedPage } from '@/features/access/BannedPage.tsx';
import { useSessionStore, selectIsLoggedIn } from '@/stores/session.ts';

/**
 * Re-checks a ban once on load: the ban may have been lifted (or the session revoked) since the
 * last visit. Only a clear answer changes anything: a success means unbanned, a 401 means the
 * backend no longer knows this session (clear both, so the browser is never stuck); a repeated
 * ACCOUNT_BANNED refreshes the reason through the API client; a network error leaves the gate.
 */
async function recheckBan(): Promise<void> {
  try {
    await fetchProfile();
    banGate.getState().clear();
  } catch (err) {
    if (err instanceof ApiError && err.isUnauthorized) banGate.getState().clear();
  }
}

/**
 * Replaces the whole storefront, every route included, with the banned page while the gate is
 * set. Sits above the router (like ClosedGate), so no route can escape it.
 */
export function BanGate({ children }: { children: ReactNode }) {
  const state = banGate();
  const loggedIn = useSessionStore(selectIsLoggedIn);
  const locked = isBanLocked(state, loggedIn);
  const checked = useRef(false);

  useEffect(() => {
    if (!state.banned) return;
    // A token-less marker past its day is stale; drop it so it stops persisting.
    if (!loggedIn && !locked) { banGate.getState().clear(); return; }
    if (loggedIn && !checked.current) {
      checked.current = true;
      void recheckBan();
    }
  }, [state.banned, loggedIn, locked]);

  return locked ? <BannedPage reason={state.reason} /> : <>{children}</>;
}
