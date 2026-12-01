import { describe, expect, it } from 'vitest';
import { queryClient } from '@/lib/query-client.ts';
import { useSessionStore } from '@/stores/session.ts';
import { QUOTES_KEY } from '@/features/account/quotes-queries.ts';

describe('quotes cache and the session', () => {
  it('drops the quote list and every cached quote when the session changes hands', () => {
    useSessionStore.setState({ token: 'a' });
    queryClient.setQueryData(QUOTES_KEY, [{ reference: 'Q-ABC234' }]);
    queryClient.setQueryData([...QUOTES_KEY, 'Q-ABC234'], { reference: 'Q-ABC234' });
    useSessionStore.setState({ token: 'b' });
    expect(queryClient.getQueriesData({ queryKey: QUOTES_KEY })).toEqual([]);
    useSessionStore.setState({ token: null });
  });

  it('drops them on sign-out too', () => {
    useSessionStore.setState({ token: 'a' });
    queryClient.setQueryData(QUOTES_KEY, [{ reference: 'Q-ABC234' }]);
    useSessionStore.setState({ token: null });
    expect(queryClient.getQueriesData({ queryKey: QUOTES_KEY })).toEqual([]);
  });
});
