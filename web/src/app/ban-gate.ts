import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { isBuilderMode } from '@/app/builder-gate.ts';

/**
 * Whether the backend has refused this browser's customer as banned (403 ACCOUNT_BANNED), and the
 * shop's reason. Unlike the access gate this IS persisted: a reload must show the banned page at
 * once, with no flash of the shop, and the session token is deliberately kept so the next load
 * meets the ban again instead of turning into an anonymous guest.
 */

/** A ban marker with no session behind it (a refused sign-in) stops locking this browser after a day. */
export const TOKENLESS_BAN_TTL_MS = 24 * 60 * 60 * 1000;

/** Storage that never throws: a private window or blocked site data just means the gate is per-load. */
const safeStorage: StateStorage = {
  getItem: (name) => { try { return window.localStorage.getItem(name); } catch { return null; } },
  setItem: (name, value) => { try { window.localStorage.setItem(name, value); } catch { /* unavailable */ } },
  removeItem: (name) => { try { window.localStorage.removeItem(name); } catch { /* unavailable */ } },
};

interface BanState {
  banned: boolean;
  /** The shop's words, or null when none was given (or an older backend sent none). */
  reason: string | null;
  /** When the ban was last seen (ms since epoch). */
  at: number | null;
  setBanned: (reason: string | null) => void;
  clear: () => void;
}

export const banGate = create<BanState>()(
  persist(
    (set) => ({
      banned: false,
      reason: null,
      at: null,
      // The page builder frames the storefront for an admin on fixtures; it must never lock up.
      setBanned: (reason) => {
        if (isBuilderMode()) return;
        set({ banned: true, reason: reason && reason.trim() ? reason : null, at: Date.now() });
      },
      clear: () => set({ banned: false, reason: null, at: null }),
    }),
    {
      name: 'sf-ban-v1',
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({ banned: s.banned, reason: s.reason, at: s.at }),
    },
  ),
);

/** Whether the ban should lock the shop now: set, not builder mode, and not an expired token-less marker. */
export function isBanLocked(s: Pick<BanState, 'banned' | 'at'>, hasToken: boolean, now: number = Date.now()): boolean {
  if (!s.banned || isBuilderMode()) return false;
  if (hasToken) return true;
  return s.at !== null && now - s.at < TOKENLESS_BAN_TTL_MS;
}
