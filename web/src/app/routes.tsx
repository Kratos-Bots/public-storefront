import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Outlet, ScrollRestoration, useParams, type RouteObject } from 'react-router';
import { useMediaQuery } from '@mantine/hooks';
import { useEffectiveLayout } from '@/app/layout.ts';
import { Guard } from '@/app/guards.tsx';
import { AccessBoundary, AuthOnlyFrame } from '@/app/AccessBoundary.tsx';
import { WarehouseGate } from '@/features/warehouses/WarehouseGate.tsx';
import { TelegramCallbackPage } from '@/features/auth/TelegramCallbackPage.tsx';
import { ReferralLinkRoute } from '@/features/referrals/capture.tsx';
import { OrderLinkRedirect } from '@/app/OrderLinkRedirect.tsx';
import { BuilderRoute } from '@/app/builder-route.tsx';
import { PuckPage, PuckShell } from '@/builder/runtime.tsx';
import { customPageKey, type FixedRouteKey } from '@/builder/types.ts';
import { AccountLayout } from '@/features/account/AccountLayout.tsx';
import { PageSkeleton } from '@/components/PageSkeleton.tsx';
import { useUiStore } from '@/stores/ui.ts';

const ReviewsPage = lazy(() => import('@/features/reviews/ReviewsPage.tsx').then((m) => ({ default: m.ReviewsPage })));
const QuotesPage = lazy(() => import('@/features/account/QuotesPage.tsx').then((m) => ({ default: m.QuotesPage })));
const QuoteDetailPage = lazy(() => import('@/features/account/QuoteDetailPage.tsx').then((m) => ({ default: m.QuoteDetailPage })));
const HelpPage = lazy(() => import('@/features/support/HelpPage.tsx').then((m) => ({ default: m.HelpPage })));
const NewTicketPage = lazy(() => import('@/features/support/NewTicketPage.tsx').then((m) => ({ default: m.NewTicketPage })));
const TicketPage = lazy(() => import('@/features/support/TicketPage.tsx').then((m) => ({ default: m.TicketPage })));

/** Mantine's `md` breakpoint — the point at which the cart becomes a drawer instead of a page. */
const DESKTOP = '(min-width: 62em)';

/** In the list layouts (menu, web app) a product opens as a bottom sheet over the list, so /p/:id becomes /?p=id. */
export function ProductRoute() {
  const layout = useEffectiveLayout();
  const { id } = useParams();
  if (layout !== 'storefront') return <Navigate to={`/?p=${encodeURIComponent(id ?? '')}`} replace />;
  return <PuckPage routeKey="product" />;
}

/**
 * The cart is a page on a phone and a drawer on a desktop — /cart hands off to the
 * drawer there. The web app has no drawer at any width: it is phone-first, and its
 * primary action goes to this page.
 */
export function CartRoute() {
  const layout = useEffectiveLayout();
  // Resolve the match synchronously: with the default deferred read the first render
  // is always `false`, so a desktop visitor sees the cart page flash before the redirect.
  const desktop = useMediaQuery(DESKTOP, false, { getInitialValueInEffect: false });
  const drawer = desktop && layout !== 'webapp';
  const openPanel = useUiStore((s) => s.open);
  useEffect(() => {
    if (drawer) openPanel('cartOpen');
  }, [drawer, openPanel]);
  if (drawer) return <Navigate to="/" replace />;
  return <PuckPage routeKey="cart" />;
}

/** `/pages/<slug>`: an owner's page if the published set has it; anything else goes home, like the catch-all. */
export function CustomPageRoute() {
  const { slug } = useParams();
  const key = customPageKey(slug);
  return key ? <PuckPage routeKey={key} /> : <Navigate to="/" replace />;
}

const page = (routeKey: FixedRouteKey) => ({ handle: { routeKey }, element: <PuckPage routeKey={routeKey} /> });

/**
 * Every page is a page-builder document (spec §5.1). PuckShell reads the deepest `handle.routeKey`
 * to pick the frame; the guards stay at route level exactly as v0.6.0 had them. The page builder's
 * `/__builder` route comes first, outside the shell.
 */
export const routes: RouteObject[] = [
  // The page builder (spec §6): outside the shell — it renders its own canvas.
  { path: '/__builder/*', element: <BuilderRoute /> },
  // A shopper's referral link: top level, outside the access boundary, so a private shop's redirect cannot run first.
  { path: '/ref/:code', element: <ReferralLinkRoute /> },
  // Telegram sign-in's return page: a bare frame, never a builder page, and an auth path so a private shop shows it.
  {
    path: '/auth/telegram/callback',
    element: (
      <AccessBoundary>
        <AuthOnlyFrame>
          <Outlet />
        </AuthOnlyFrame>
      </AccessBoundary>
    ),
    children: [{ index: true, element: <TelegramCallbackPage /> }],
  },
  {
    path: '/',
    element: (
      <>
        {/* The window is what scrolls (every shell is min-height, none is a scroll container). A new page
            starts at the top, Back/Forward returns to where the shopper was. Mounted here, not in a shell,
            because the page builder's preview renders shells under plain <Routes>, where this would throw.
            In-page query changes (the product sheet's `?p=`) opt out with `preventScrollReset`. */}
        <ScrollRestoration />
        <AccessBoundary>
          {/* Inside the access boundary: a private shop signs the shopper in before it can list warehouses. */}
          <WarehouseGate>
            <PuckShell />
          </WarehouseGate>
        </AccessBoundary>
      </>
    ),
    children: [
      { index: true, ...page('catalog') },
      { path: 'c/:categorySlug', ...page('catalog') },
      { path: 'p/:id', handle: { routeKey: 'product' }, element: <ProductRoute /> },
      {
        path: 'cart',
        handle: { routeKey: 'cart' },
        element: (
          <Guard spec={{ feature: 'ordering' }}>
            <CartRoute />
          </Guard>
        ),
      },
      {
        path: 'checkout',
        handle: { routeKey: 'checkout' },
        element: (
          <Guard spec={{ feature: 'ordering', sessionOrGuest: true }}>
            <PuckPage routeKey="checkout" />
          </Guard>
        ),
      },
      {
        path: 'login',
        handle: { routeKey: 'login' },
        element: (
          <Guard spec={{ feature: 'accounts' }}>
            <PuckPage routeKey="login" />
          </Guard>
        ),
      },
      {
        path: 'reset-password',
        handle: { routeKey: 'reset-password' },
        element: (
          <Guard spec={{ feature: 'accounts' }}>
            <PuckPage routeKey="reset-password" />
          </Guard>
        ),
      },
      {
        path: 'verify-email',
        handle: { routeKey: 'verify-email' },
        element: (
          <Guard spec={{ session: true }}>
            <PuckPage routeKey="verify-email" />
          </Guard>
        ),
      },
      {
        path: 'account',
        element: (
          <Guard spec={{ session: true }}>
            <Outlet />
          </Guard>
        ),
        children: [
          { index: true, element: <Navigate to="/account/orders" replace /> },
          { path: 'orders', ...page('account.orders') },
          { path: 'orders/:ref', ...page('account.order') },
          // Not page-builder documents: plain routes, drawn in the account's own frame so they sit with the other sections.
          {
            path: 'quotes',
            element: (
              <AccountLayout>
                <Suspense fallback={<PageSkeleton inline />}>
                  <QuotesPage />
                </Suspense>
              </AccountLayout>
            ),
          },
          {
            path: 'quotes/:ref',
            element: (
              <AccountLayout>
                <Suspense fallback={<PageSkeleton inline />}>
                  <QuoteDetailPage />
                </Suspense>
              </AccountLayout>
            ),
          },
          { path: 'loyalty', ...page('account.loyalty') },
          { path: 'referrals', ...page('account.referrals') },
          { path: 'profile', ...page('account.profile') },
        ],
      },
      // The old key link, still written into order emails and hosted-payment return addresses.
      { path: 'order/:ref/:accessKey', element: <OrderLinkRedirect /> },
      { path: 'payment/success', ...page('payment-success') },
      { path: 'payment/cancel', ...page('payment-cancel') },
      { path: 'order-placed', ...page('order-placed') },
      {
        path: 'verify',
        handle: { routeKey: 'verify' },
        element: (
          <Guard spec={{ feature: 'verify' }}>
            <PuckPage routeKey="verify" />
          </Guard>
        ),
      },
      {
        path: 'tracking',
        handle: { routeKey: 'tracking' },
        element: (
          <Guard spec={{ feature: 'tracking' }}>
            <PuckPage routeKey="tracking" />
          </Guard>
        ),
      },
      {
        path: 'tracking/:reference',
        handle: { routeKey: 'tracking' },
        element: (
          <Guard spec={{ feature: 'tracking' }}>
            <PuckPage routeKey="tracking" />
          </Guard>
        ),
      },
      // Not a page-builder document: a route key needs the backend's page-set rules to know it. Off, the page is the not-found page.
      {
        path: 'reviews',
        element: (
          <Suspense fallback={<PageSkeleton inline />}>
            <ReviewsPage />
          </Suspense>
        ),
      },
      // Shell page like /reviews: not a page-builder document, in every layout. Tickets, FAQ and contact routes in one;
      // the old /support and /faq links (bookmarks, earlier messages) land on it.
      {
        path: 'help',
        element: (
          <Suspense fallback={<PageSkeleton inline />}>
            <HelpPage />
          </Suspense>
        ),
      },
      { path: 'support', element: <Navigate to="/help" replace /> },
      { path: 'faq', element: <Navigate to="/help#faq" replace /> },
      // A ticket is the signed-in customer's own: both pages send a visitor to sign in and back.
      {
        path: 'support/new',
        element: (
          <Guard spec={{ session: true }}>
            <Suspense fallback={<PageSkeleton inline />}>
              <NewTicketPage />
            </Suspense>
          </Guard>
        ),
      },
      {
        path: 'support/tickets/:id',
        element: (
          <Guard spec={{ session: true }}>
            <Suspense fallback={<PageSkeleton inline />}>
              <TicketPage />
            </Suspense>
          </Guard>
        ),
      },
      { path: 'pages/:slug', handle: { routeKey: 'page' }, element: <CustomPageRoute /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
];
