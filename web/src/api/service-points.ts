import { api, unwrap } from '@/api/client.ts';
import type { ServicePointSearch } from '@/types/service-points.ts';

/**
 * Collection points near a postcode, or, with no postcode, which networks serve the country (`points` is then
 * empty). `carrier` narrows the search to one network. The backend limits this to 60 requests per
 * 15 minutes per shopper and answers `429` beyond that, and `502` when the
 * carrier lookup is down; both arrive as an `ApiError` carrying that status.
 * Never retried: a retry would spend the shopper's allowance twice.
 */
export const searchServicePoints = (country: string, postalCode?: string, carrier?: string, signal?: AbortSignal) => {
  const searchParams: Record<string, string> = { country };
  if (postalCode) searchParams.postalCode = postalCode;
  if (carrier) searchParams.carrier = carrier;
  return unwrap<ServicePointSearch>(api.get('storefront/service-points', { searchParams, signal, retry: 0 }));
};
