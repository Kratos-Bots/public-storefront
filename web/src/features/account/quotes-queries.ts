import { useQuery } from '@tanstack/react-query';
import { fetchQuote, fetchQuotes, QuoteGoneError } from '@/api/quotes.ts';
import { queryClient } from '@/lib/query-client.ts';
import { useSessionStore } from '@/stores/session.ts';

export const QUOTES_KEY = ['quotes'] as const;

// Quotes belong to the account that was signed in: any way the session ends (sign-out, a 401) or changes hands
// takes the cached list and every cached quote with it, so the next account never sees the last one's.
useSessionStore.subscribe((s, prev) => {
  if (s.token === prev.token) return;
  queryClient.removeQueries({ queryKey: QUOTES_KEY });
});

/** The customer's open quotes. `[]` also stands for a backend that has none of this feature. */
export function useQuotes(enabled = true) {
  return useQuery({ queryKey: QUOTES_KEY, queryFn: fetchQuotes, staleTime: 60_000, enabled, retry: false });
}

export function useQuote(reference: string | undefined) {
  return useQuery({
    queryKey: [...QUOTES_KEY, reference] as const,
    queryFn: () => fetchQuote(reference as string),
    enabled: !!reference,
    // A gone quote will not come back by asking again.
    retry: (count, err) => !(err instanceof QuoteGoneError) && count < 1,
  });
}
