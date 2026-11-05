import { expect, test, type Page } from '@playwright/test';
import { installMocks } from './mocks.ts';
import { FIXED_NOW } from './flows.ts';

/**
 * A signed-out guest lands on /order-placed with the payment details in router state (history.state), never the URL.
 * Fully mocked: the page is reached by pushing that state and letting the router read it, exactly as checkout's own
 * `navigate(to, { state })` leaves it.
 */
const REF = 'E2E1';

async function arrive(page: Page, width: number, state: Record<string, unknown>): Promise<void> {
  await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
  await page.clock.setFixedTime(FIXED_NOW);
  await installMocks(page, { layout: 'storefront', session: false });
  await page.goto('/');
  await page.evaluate(({ s, ref }) => {
    const entry = { usr: s, key: 'e2e-guest', idx: 1 };
    window.history.pushState(entry, '', `/order-placed?order=${ref}`);
    window.dispatchEvent(new PopStateEvent('popstate', { state: entry }));
  }, { s: state, ref: REF });
  await expect(page).toHaveURL(new RegExp(`/order-placed\\?order=${REF}$`));
}

const TRANSFER = {
  displayName: 'Bank transfer', amount: 46.03, currency: 'GBP',
  instructions: { 'Account name': 'Example Trading Ltd', 'Sort code': '04-00-04', 'Account number': '12345678' },
};
const CRYPTO = {
  paymentId: 7, coin: 'usdt', network: 'polygon', coinLabel: 'USDT', networkLabel: 'Polygon', address: '0x0000000000000000000000000000000000fa4e01',
  coinAmount: '46.03', fiatAmount: 46.03, currency: 'GBP', accessKey: 'KEY123',
  walletLinks: [{ label: 'Trust Wallet', url: 'https://link.trustwallet.invalid/send' }],
};

for (const width of [390, 1280]) {
  test.describe(`guest order placed · ${width}px`, () => {
    test('bank transfer: the details are on the page, no sign-in needed, sign-in is the quiet option', async ({ page }) => {
      await arrive(page, width, { transfer: TRANSFER });
      await expect(page.getByText('Send the bank transfer using the details below.')).toBeVisible();
      const card = page.getByTestId('placed-transfer');
      await expect(card.getByText('04-00-04')).toBeVisible();
      await expect(card.getByText('12345678')).toBeVisible();
      await expect(page.getByRole('link', { name: /Pay via/ })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Sign in to view your order' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: test.info().outputPath(`guest-transfer-${width}.png`), fullPage: true });
    });

    test('crypto: amount, address and wallet link are on the page, and the transaction ID goes to the access-key route', async ({ page }) => {
      const posts: { url: string; body: unknown }[] = [];
      await arrive(page, width, { crypto: CRYPTO });
      // After installMocks: the later route wins.
      await page.route('**/api/orders/**', async (route) => {
        posts.push({ url: route.request().url(), body: route.request().postDataJSON() });
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { verificationStatus: 'checking' }, error: null }) });
      });
      await expect(page.getByText('Send the exact amount to the address below.')).toBeVisible();
      await expect(page.getByTestId('placed-crypto').getByText('46.03 USDT')).toBeVisible();
      await expect(page.getByRole('link', { name: /Trust Wallet/ })).toHaveAttribute('href', 'https://link.trustwallet.invalid/send');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: test.info().outputPath(`guest-crypto-${width}.png`), fullPage: true });

      await page.getByLabel(/transaction id/i).fill('0xabcdef0123456789abcdef');
      await page.getByRole('button', { name: /^Submit|^Send|^Confirm/i }).click();
      await expect(page.getByText('Verifying your payment')).toBeVisible();
      expect(posts).toHaveLength(1);
      expect(posts[0]!.url).toContain(`/api/orders/${REF}/KEY123/crypto-txid`);
      expect(posts[0]!.body).toEqual({ paymentId: 7, txid: '0xabcdef0123456789abcdef' });
    });

    test('crypto without an order link: no form, and the page says the shop confirms the payment', async ({ page }) => {
      await arrive(page, width, { crypto: { ...CRYPTO, accessKey: null } });
      await expect(page.getByText(/we confirm the payment on our side/)).toBeVisible();
      await expect(page.getByLabel(/transaction id/i)).toHaveCount(0);
      await page.screenshot({ path: test.info().outputPath(`guest-crypto-nolink-${width}.png`), fullPage: true });
    });
  });
}
