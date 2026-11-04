import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { FIXED_NOW } from './flows.ts';
import { installMocks } from './mocks.ts';

const SHOTS = fileURLToPath(new URL('./screenshots/ban/', import.meta.url));
const REASON = 'Repeated chargebacks on three orders.\nReply to the support chat if you would like this reviewed.';
const BUTTON_URL = 'https://t.me/example';

test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(FIXED_NOW); });

/** Every session-bound call a banned customer makes is refused; a later route wins over installMocks'. */
async function refuseSessionCalls(page: Page, data: { banReason: string | null } | null) {
  await page.route((url) => url.pathname.startsWith('/api/storefront/') && !url.pathname.endsWith('/settings'), (route) => route.fulfill({
    status: 403, contentType: 'application/json',
    body: JSON.stringify({ success: false, data, error: 'ACCOUNT_BANNED' }),
  }));
}

const buttons = [{ label: 'Message us', url: BUTTON_URL }];

test.describe('ban lockout', () => {
  for (const vp of [{ name: 'phone', width: 375, height: 760 }, { name: 'desktop', width: 1280, height: 800 }]) {
    test(`a banned customer sees the reason and no way out (${vp.name})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await installMocks(page, { session: true, access: { storefront: 'public', deniedButtons: buttons } });
      await refuseSessionCalls(page, { banReason: REASON });
      await page.goto('/account/orders');
      await expect(page.getByRole('heading', { name: 'Your account is suspended' })).toBeVisible();
      await expect(page.getByText(/Repeated chargebacks/)).toBeVisible();
      await expect(page.getByRole('link', { name: 'Message us' })).toHaveAttribute('href', BUTTON_URL);
      await expect(page.getByRole('button')).toHaveCount(0);
      await expect(page.getByText(/sign out|my orders/i)).toHaveCount(0);
      await page.screenshot({ path: `${SHOTS}banned-${vp.name}.png` });

      // A reload shows it straight away, and any route is covered.
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Your account is suspended' })).toBeVisible();
    });
  }

  test('without a reason the generic line stands in', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 760 });
    await installMocks(page, { session: true, access: { storefront: 'public', deniedButtons: buttons } });
    await refuseSessionCalls(page, null);
    await page.goto('/');
    await expect(page.getByText('The shop hasn’t shared a reason.')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}banned-no-reason-phone.png` });
  });
});
