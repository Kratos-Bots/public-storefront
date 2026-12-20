import { expect, test, type Locator, type Page } from '@playwright/test';
import { installMocks, variationCatalog } from './mocks.ts';
import { FIXED_NOW } from './flows.ts';

/**
 * The list row's price sits right beside the row's one button. A folded product (chevron) and a plain one that is not in
 * the cart (`+`) share one price edge; only the row whose stepper is showing is wider, and its price gives way to it.
 * Mocked catalogue (`variationCatalog()`): Ridge Tea and Lantern Jar are folded, Alpine Extract 10ml is plain.
 */
const ROW_GAP = 10; // `.row { gap: 0.625rem }`

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.setFixedTime(FIXED_NOW);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installMocks(page, { layout: 'menu', catalog: variationCatalog(), variationPicker: true });
  await page.goto('/');
  await expect(rowOf(page, 'Ridge Tea')).toBeVisible();
}

const rowOf = (page: Page, name: string) => page.locator('[data-sf-part="product-row"]').filter({ hasText: name }).first();
const box = async (loc: Locator) => (await loc.boundingBox())!;
const right = (b: { x: number; width: number }) => b.x + b.width;

/** The row's price, its gutter and its row, as boxes. */
async function parts(row: Locator) {
  return {
    row: await box(row),
    price: await box(row.locator('[data-sf-part="price"]')),
    gutter: await box(row.locator('[class*="gutter"]')),
    name: await box(row.locator('h3')),
  };
}

for (const width of [390, 1280]) {
  test(`${width}px: price hugs the button and folded and plain rows share one price edge`, async ({ page }) => {
    await open(page, width);
    const folded = await parts(rowOf(page, 'Ridge Tea'));
    const folded2 = await parts(rowOf(page, 'Lantern Jar'));
    const plain = await parts(rowOf(page, 'Alpine Extract'));
    for (const r of [folded, folded2, plain]) {
      // The gutter is one button wide, and the price ends exactly one row gap before it.
      expect(r.gutter.width).toBeLessThanOrEqual(44);
      expect(Math.abs(r.gutter.x - right(r.price) - ROW_GAP)).toBeLessThanOrEqual(1);
    }
    expect(Math.abs(right(folded.price) - right(plain.price))).toBeLessThanOrEqual(1);
    expect(Math.abs(right(folded2.price) - right(plain.price))).toBeLessThanOrEqual(1);
    expect(Math.abs(right(folded.gutter) - right(plain.gutter))).toBeLessThanOrEqual(1);
  });

  test(`${width}px: the row in the cart keeps its stepper clear of the price and the buttons on the same edge`, async ({ page }) => {
    await open(page, width);
    const plainRow = rowOf(page, 'Alpine Extract');
    const before = await parts(plainRow);
    await plainRow.getByRole('button', { name: /^Add/ }).click();
    await expect(plainRow.getByText('1', { exact: true })).toBeVisible();
    const inCart = await parts(plainRow);
    const folded = await parts(rowOf(page, 'Ridge Tea'));
    // Wider than a single button, stepper right edge unchanged, price left of it with the row gap between.
    expect(inCart.gutter.width).toBeGreaterThan(before.gutter.width + 40);
    expect(Math.abs(right(inCart.gutter) - right(before.gutter))).toBeLessThanOrEqual(1);
    expect(right(inCart.price)).toBeLessThanOrEqual(inCart.gutter.x - ROW_GAP + 1);
    expect(inCart.price.x).toBeGreaterThanOrEqual(inCart.name.x + inCart.name.width - 1); // never over the name
    // Its neighbours do not move.
    expect(Math.abs(right(folded.gutter) - right(inCart.gutter))).toBeLessThanOrEqual(1);
  });
}
