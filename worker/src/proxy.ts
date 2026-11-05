import type { Env } from './index';

const ALLOWED_PREFIXES = ['storefront/', 'catalog', 'verify/'];
const CACHE_RULES: Array<[RegExp, number]> = [
  [/^storefront\/settings$/, 30],
  // The published page set - same 30 s as settings, so a publish shows within half a minute.
  [/^storefront\/pages\/(?:storefront|menu|webapp)$/, 30],
  // The warehouse list a shopper may pick from. Anonymous reads only (the cache is skipped when an
  // Authorization header is present), and only a 200 is stored: a private shop answers an anonymous
  // visitor 401 LOGIN_REQUIRED, which is never cached. Same 30 s as settings, so a flag flip shows as fast.
  [/^storefront\/warehouses$/, 30],
  // Rules match the path only; the query string stays out of them but IS part of the cache key
  // (the key is the full backend URL), so `catalog?warehouse=2` is cached separately from `catalog`.
  [/^catalog$/, 60],
  [/^catalog\/products\/\d+$/, 60],
];
/** A support ticket photo, read through its signed link. */
const SUPPORT_ATTACHMENT = /^storefront\/support\/attachments\/\d+$/;
// Exact-match strips; any inbound `x-forwarded-*` (host, port, for, proto,
// ...) is additionally wildcard-stripped below alongside `cf-*`, since the
// proxy sets its own X-Forwarded-For/X-Forwarded-Proto and a client-supplied
// value for any of that family must never reach the backend.
const STRIP_REQUEST_HEADERS = ['cookie', 'host', 'x-real-ip'];

/**
 * The one access-key route a guest's order-placed screen needs: submitting a crypto transaction ID. The key is the
 * credential (an HMAC of the reference), the backend rate-limits it per forwarded client IP, and the route takes POST
 * only (see `isAllowedApiRequest`). Every other `orders/...` path stays blocked: the order site has its own deploy.
 */
const PUBLIC_ORDER_TXID = /^orders\/[^/]+\/[^/]+\/crypto-txid$/;

/** Path allowlist plus the one method restriction: the public-order txid route is POST-only. */
export function isAllowedApiRequest(rest: string, method: string): boolean {
  if (PUBLIC_ORDER_TXID.test(rest)) return method === 'POST' && !rest.includes('..');
  return isAllowedApiPath(rest);
}

export function isAllowedApiPath(rest: string): boolean {
  if (!rest || rest.includes('..')) return false;
  return ALLOWED_PREFIXES.some((p) => (p.endsWith('/') ? rest.startsWith(p) : rest === p || rest.startsWith(p + '/')));
}

export function buildBackendUrl(backendUrl: string, rest: string, search: string): URL {
  const base = backendUrl.endsWith('/') ? backendUrl : backendUrl + '/';
  return new URL(`${base}api/v1/public/${rest}${search}`);
}

export function cacheTtlFor(rest: string): number {
  for (const [re, ttl] of CACHE_RULES) if (re.test(rest)) return ttl;
  return 0;
}

function envelope(status: number, error: string): Response {
  return new Response(JSON.stringify({ success: false, data: null, error }), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function forwardHeaders(request: Request): Headers {
  const out = new Headers();
  request.headers.forEach((value, key) => {
    const k = key.toLowerCase();
    if (STRIP_REQUEST_HEADERS.includes(k) || k.startsWith('cf-') || k.startsWith('x-forwarded-')) return;
    out.set(key, value);
  });
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) out.set('X-Forwarded-For', ip);
  out.set('X-Forwarded-Proto', 'https');
  return out;
}

export async function proxyApi(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const rest = url.pathname.replace(/^\/api\//, '');
  if (!isAllowedApiRequest(rest, request.method)) return envelope(404, 'Not found');

  const target = buildBackendUrl(env.BACKEND_URL, rest, url.search);
  const ttl = request.method === 'GET' && !request.headers.has('authorization') ? cacheTtlFor(rest) : 0;
  const cache = caches.default;
  const cacheKey = new Request(target.toString(), { method: 'GET' });

  if (ttl > 0) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const h = new Headers(hit.headers); h.set('X-SF-Cache', 'HIT');
      return new Response(hit.body, { status: hit.status, headers: h });
    }
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      method: request.method,
      headers: forwardHeaders(request),
      body: hasBody ? request.body : undefined,
      redirect: 'manual',
      // Fetch spec requires `duplex: 'half'` whenever the request body is a
      // ReadableStream (workerd throws otherwise); not yet in
      // @cloudflare/workers-types' RequestInit, hence the cast.
      ...(hasBody ? { duplex: 'half' as const } : {}),
    } as RequestInit<RequestInitCfProperties>);
  } catch {
    return envelope(502, 'Backend unavailable');
  }

  const cacheable = ttl > 0 && upstream.status === 200;
  const headers = new Headers(upstream.headers);
  headers.delete('set-cookie');
  headers.set('X-SF-Cache', cacheable ? 'MISS' : 'BYPASS');
  // A support photo link is signed (`?exp=&sig=`) and stable for the hour; the backend's own header
  // (`private, max-age=3600`) lets the browser keep it that long. Never edge-cached: no CACHE_RULES entry matches it.
  const keepUpstreamCache = request.method === 'GET' && !request.headers.has('authorization')
    && SUPPORT_ATTACHMENT.test(rest) && upstream.headers.has('cache-control');
  if (!keepUpstreamCache) headers.set('cache-control', cacheable ? `public, max-age=${ttl}` : 'no-store');
  const response = new Response(upstream.body, { status: upstream.status, headers });
  if (cacheable) ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}
