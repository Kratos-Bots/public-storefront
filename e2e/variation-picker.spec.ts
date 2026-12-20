import { expect, test, type Locator, type Page } from '@playwright/test';
import { installMocks, variationCatalog, type InstallMocksOptions, type Layout } from './mocks.ts';
import { FIXED_NOW } from './flows.ts';
import type { Catalog, Product } from '../web/src/types/catalog.ts';

/**
 * The variation picker, as a shopper meets it: one card per product family in the list, a Size dropdown and Pack
 * buttons on the product page and in the menu layout's sheet, and the chosen variation in the cart. All against the
 * mocked catalogue (`variationCatalog()`): Ridge Tea is a complete family (201-204, 204 sold out), Lantern Jar an
 * incomplete one (211-213), Alpine Extract 10ml (101) a plain product.
 */
const STOREFRONT = { layout: 'storefront', width: 1280, height: 900 } as const;
const MENU = { layout: 'menu', width: 390, height: 844 } as const;
type Setup = { layout: Layout; width: number; height: number };

async function open(page: Page, setup: Setup, path: string, options: InstallMocksOptions = {}) {
  await page.setViewportSize({ width: setup.width, height: setup.height });
  await page.clock.setFixedTime(FIXED_NOW);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const mocks = await installMocks(page, { layout: setup.layout, catalog: variationCatalog(), variationPicker: true, ...options });
  await page.goto(path);
  return mocks;
}

const isMenu = (setup: Setup) => setup.layout !== 'storefront';
/** The address of a product: a page in the storefront, `?p=` over the list in the menu. */
const addressOf = (setup: Setup, id: number) => (isMenu(setup) ? `/?p=${id}` : `/p/${id}`);
const urlOf = (setup: Setup, id: number) => (isMenu(setup) ? new RegExp(`[?&]p=${id}$`) : new RegExp(`/p/${id}$`));
/** Where the product's controls are: the page, or the sheet. */
const scopeOf = (page: Page, setup: Setup): Locator => (isMenu(setup) ? page.getByRole('dialog') : page.locator('main'));
const titled = (page: Page, setup: Setup, name: string) =>
  isMenu(setup) ? page.getByRole('dialog', { name }) : page.getByRole('heading', { name, level: 1 });
/** What opens a family: a card link in the storefront grid, a row button in the menu list. */
const cardOf = (page: Page, setup: Setup, name: string) =>
  isMenu(setup) ? page.getByRole('button', { name, exact: true }) : page.getByRole('link', { name, exact: true });

/** The product ids in the guest cart, as the cart store persisted them. */
const cartIds = (page: Page) => page.evaluate(() => {
  const saved = JSON.parse(window.localStorage.getItem('sf-cart-v1') ?? '{"state":{"lines":[]}}') as { state: { lines: Array<{ productId: number; quantity: number }> } };
  return saved.state.lines.map((l) => `${l.productId}x${l.quantity}`);
});

const addButton = (scope: Locator) => scope.getByRole('button', { name: /^Add / }).first();

for (const setup of [STOREFRONT, MENU]) {
  test.describe(`variation picker · ${setup.layout}`, () => {
    test('the list shows one card per family and the plain product as before', async ({ page }) => {
      await open(page, setup, '/');
      await expect(cardOf(page, setup, 'Alpine Extract 10ml')).toBeVisible();
      await expect(cardOf(page, setup, 'Ridge Tea')).toHaveCount(1);
      await expect(cardOf(page, setup, 'Lantern Jar')).toHaveCount(1);
      for (const member of ['Ridge Tea Small Single', 'Ridge Tea Large Case of 12', 'Lantern Jar Small Triple']) await expect(cardOf(page, setup, member)).toHaveCount(0);
      // Members have different prices: the card quotes the lowest.
      await expect(page.getByText('From £6.00', { exact: true }).first()).toBeVisible();
    });

    test('change Size then Pack: the address, the title and the price follow, and Add puts that variation in the cart', async ({ page }) => {
      await open(page, setup, '/');
      await cardOf(page, setup, 'Ridge Tea').click();
      const scope = scopeOf(page, setup);
      await expect(titled(page, setup, 'Ridge Tea Small Single')).toBeVisible();
      await expect(page).toHaveURL(urlOf(setup, 201));
      await expect(scope.getByLabel('Size')).toHaveValue(/small/);
      await expect(scope.getByRole('radio', { name: 'Single' })).toBeChecked();

      await scope.getByLabel('Size').selectOption({ label: 'Large' });
      await expect(titled(page, setup, 'Ridge Tea Large Single')).toBeVisible();
      await expect(page).toHaveURL(urlOf(setup, 203));
      await expect(scope.locator('[data-sf-part="price"]').first()).toContainText('£9.00');

      // Large Case of 12 is sold out: the choice still opens it, in words.
      await scope.getByRole('radio', { name: 'Case of 12 — out of stock' }).click();
      await expect(titled(page, setup, 'Ridge Tea Large Case of 12')).toBeVisible();
      await expect(page).toHaveURL(urlOf(setup, 204));

      await scope.getByLabel('Size').selectOption({ label: 'Small' });
      await expect(titled(page, setup, 'Ridge Tea Small Case of 12')).toBeVisible();
      await expect(page).toHaveURL(urlOf(setup, 202));
      await expect(scope.locator('[data-sf-part="price"]').first()).toContainText('£48.00');

      await addButton(scope).click();
      await expect.poll(() => cartIds(page)).toEqual(['202x1']);
    });

    test('Back after several choices returns to the list, not to each choice', async ({ page }) => {
      await open(page, setup, '/');
      await cardOf(page, setup, 'Ridge Tea').click();
      const scope = scopeOf(page, setup);
      await expect(page).toHaveURL(urlOf(setup, 201));
      await scope.getByLabel('Size').selectOption({ label: 'Large' });
      await expect(page).toHaveURL(urlOf(setup, 203));
      await scope.getByRole('radio', { name: 'Case of 12 — out of stock' }).click();
      await expect(page).toHaveURL(urlOf(setup, 204));
      await scope.getByLabel('Size').selectOption({ label: 'Small' });
      await expect(page).toHaveURL(urlOf(setup, 202));

      await page.goBack();
      await expect(page).toHaveURL(/\/$/);
      await expect(cardOf(page, setup, 'Ridge Tea')).toBeVisible();
      await expect(page.getByRole('radio')).toHaveCount(0);
    });

    test('a second choice made the moment the first lands is not computed from the old product', async ({ page }) => {
      await open(page, setup, addressOf(setup, 201));
      const scope = scopeOf(page, setup);
      await expect(scope.getByLabel('Size')).toBeVisible();
      // The address is replaced synchronously inside the router's own update; the second choice is queued as a
      // microtask there, i.e. after that update returned and before any later task (such as a transition's render).
      await page.evaluate(() => {
        const select = document.querySelector('[data-sf-picker] select') as HTMLSelectElement;
        const large = Array.from(select.options).find((o) => o.text === 'Large')!;
        const replace = history.replaceState.bind(history);
        history.replaceState = (...args: Parameters<History['replaceState']>) => {
          replace(...args);
          history.replaceState = replace;
          queueMicrotask(() => {
            const radio = Array.from(document.querySelectorAll<HTMLInputElement>('[data-sf-picker] input[type=radio]'))
              .find((r) => r.parentElement?.textContent?.startsWith('Case of 12'));
            radio?.click();
          });
        };
        select.value = large.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await expect(page).toHaveURL(urlOf(setup, 204));
      await expect(titled(page, setup, 'Ridge Tea Large Case of 12')).toBeVisible();
      await expect(scope.getByLabel('Size')).toHaveValue(/large/);
      await expect(scope.getByRole('radio', { name: /^Case of 12/ })).toBeChecked();
    });

    test('an old link to a variation opens it selected, and a reload keeps the choice', async ({ page }) => {
      await open(page, setup, addressOf(setup, 213));
      const scope = scopeOf(page, setup);
      await expect(titled(page, setup, 'Lantern Jar Large Single')).toBeVisible();
      await expect(scope.getByLabel('Size')).toHaveValue(/large/);
      await expect(scope.getByRole('radio', { name: 'Single' })).toBeChecked();

      await scope.getByLabel('Size').selectOption({ label: 'Small' });
      await scope.getByRole('radio', { name: 'Triple' }).click();
      await expect(page).toHaveURL(urlOf(setup, 212));
      await page.reload();
      await expect(titled(page, setup, 'Lantern Jar Small Triple')).toBeVisible();
      await expect(scope.getByLabel('Size')).toHaveValue(/small/);
      await expect(scope.getByRole('radio', { name: 'Triple' })).toBeChecked();
    });

    test('an incomplete family disables the combination that does not exist', async ({ page }) => {
      await open(page, setup, addressOf(setup, 213));
      const scope = scopeOf(page, setup);
      await expect(titled(page, setup, 'Lantern Jar Large Single')).toBeVisible();
      // Lantern Jar has no Large Triple.
      await expect(scope.getByRole('radio', { name: 'Triple' })).toBeDisabled();
      await expect(scope.getByRole('radio', { name: 'Single' })).toBeEnabled();
      await scope.getByLabel('Size').selectOption({ label: 'Small' });
      await expect(titled(page, setup, 'Lantern Jar Small Single')).toBeVisible();
      await expect(scope.getByRole('radio', { name: 'Triple' })).toBeEnabled();
    });

    test('a sold-out variation says so and cannot be added', async ({ page }) => {
      await open(page, setup, addressOf(setup, 204));
      const scope = scopeOf(page, setup);
      await expect(titled(page, setup, 'Ridge Tea Large Case of 12')).toBeVisible();
      await expect(scope.getByRole('radio', { name: 'Case of 12 — out of stock' })).toBeChecked();
      await expect(scope.getByText('Out of stock').first()).toBeVisible();
      await expect(addButton(scope)).toHaveCount(0);
      expect(await cartIds(page)).toEqual([]);
      // The same family still sells the other pack.
      await scope.getByRole('radio', { name: 'Single' }).click();
      await expect(titled(page, setup, 'Ridge Tea Large Single')).toBeVisible();
      await expect(addButton(scope)).toBeVisible();
    });

    test('keyboard only: from the list to the cart', async ({ page }) => {
      await open(page, setup, '/');
      const focus = async (target: Locator) => {
        for (let i = 0; i < 80; i += 1) {
          if (await target.evaluate((el) => el === document.activeElement)) return;
          await page.keyboard.press('Tab');
        }
        throw new Error('the control is not reachable with Tab');
      };
      await focus(cardOf(page, setup, 'Ridge Tea'));
      await page.keyboard.press('Enter');
      const scope = scopeOf(page, setup);
      await expect(titled(page, setup, 'Ridge Tea Small Single')).toBeVisible();

      const size = scope.getByLabel('Size');
      await focus(size);
      await page.keyboard.press('ArrowDown');
      await expect(titled(page, setup, 'Ridge Tea Large Single')).toBeVisible();
      await expect(size).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(titled(page, setup, 'Ridge Tea Small Single')).toBeVisible();
      await expect(size).toBeFocused();

      await focus(scope.getByRole('radio', { name: 'Single' }));
      await page.keyboard.press('ArrowRight');
      await expect(titled(page, setup, 'Ridge Tea Small Case of 12')).toBeVisible();
      await expect(scope.getByRole('radio', { name: 'Case of 12' })).toBeFocused();

      await focus(addButton(scope));
      await page.keyboard.press('Enter');
      await expect.poll(() => cartIds(page)).toEqual(['202x1']);
    });

    test('a slow product request does not bring back the skeleton or take the focus away', async ({ page }) => {
      await page.addInitScript(() => {
        const w = window as unknown as { __loadingSeen: boolean };
        w.__loadingSeen = false;
        new MutationObserver(() => {
          if (document.querySelector('[role="status"][aria-label="Loading"]')) w.__loadingSeen = true;
        }).observe(document, { subtree: true, childList: true, attributes: true });
      });
      await open(page, setup, addressOf(setup, 201));
      const scope = scopeOf(page, setup);
      const size = scope.getByLabel('Size');
      await expect(titled(page, setup, 'Ridge Tea Small Single')).toBeVisible();
      await expect(size).toBeVisible();
      // From here on every product request waits for the gate, like a slow connection.
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      await page.route(/\/api\/(storefront\/)?catalog\/products\/\d+$/, async (route) => { await gate; await route.fallback(); });
      await page.evaluate(() => { (window as unknown as { __loadingSeen: boolean }).__loadingSeen = false; });

      await size.focus();
      await page.keyboard.press('ArrowDown');
      await expect(titled(page, setup, 'Ridge Tea Large Single')).toBeVisible();
      await expect(size).toBeFocused();
      await expect(size).toHaveValue(/large/);
      expect(await page.evaluate(() => (window as unknown as { __loadingSeen: boolean }).__loadingSeen)).toBe(false);
      release();
      await expect(page.getByRole('status', { name: 'Loading' })).toHaveCount(0);
      await expect(size).toBeFocused();
      expect(await page.evaluate(() => (window as unknown as { __loadingSeen: boolean }).__loadingSeen)).toBe(false);
    });
  });
}

test.describe('variation picker · customer catalogue and the flag', () => {
  test('signed in, the customer catalogue is grouped the same way', async ({ page }) => {
    const mocks = await open(page, STOREFRONT, '/', { session: true });
    await expect(cardOf(page, STOREFRONT, 'Ridge Tea')).toHaveCount(1);
    await expect(cardOf(page, STOREFRONT, 'Ridge Tea Small Single')).toHaveCount(0);
    expect(mocks.requests()).toContain('GET storefront/catalog');
    expect(mocks.requests()).not.toContain('GET catalog');
    await cardOf(page, STOREFRONT, 'Ridge Tea').click();
    await expect(page.getByLabel('Size')).toBeVisible();
  });

  for (const setup of [STOREFRONT, MENU]) {
    test(`flag off: today's list and no picker (${setup.layout})`, async ({ page }) => {
      await open(page, setup, '/', { variationPicker: false });
      for (const name of ['Ridge Tea Small Single', 'Ridge Tea Small Case of 12', 'Ridge Tea Large Single', 'Ridge Tea Large Case of 12', 'Lantern Jar Large Single']) {
        await expect(cardOf(page, setup, name)).toHaveCount(1);
      }
      await expect(cardOf(page, setup, 'Ridge Tea')).toHaveCount(0);
      await expect(page.getByText(/^From £/)).toHaveCount(0);
      await cardOf(page, setup, 'Ridge Tea Small Single').click();
      await expect(titled(page, setup, 'Ridge Tea Small Single')).toBeVisible();
      await expect(page.locator('[data-sf-picker]')).toHaveCount(0);
      await expect(page.getByLabel('Size')).toHaveCount(0);
    });
  }
});

// -- The menu sheet --------------------------------------------------------------------------------------------------

const optionOf = (typeId: number, name: string, display: 'dropdown' | 'buttons', value: string) => ({ typeId, name, display, value });
function sheetMember(id: number, o: Partial<Product>): Product {
  return { ...variationCatalog().products[0]!, id, sku: `SH-${id}`, upsellProductIds: [], pricingTiers: [], provenance: null, imageProductId: null, parentId: null, ...o };
}
const longText = (n: number) => Array.from({ length: n }, (_, i) => `Paragraph ${i + 1}. ${'Pressed in small lots on Monday and packed on Tuesday, with the lot written on the lid. '.repeat(6)}`).join('\n\n');

/**
 * Families for the phone held sideways, one per shape of footer: one option, two (Ridge Tea), three, 14 packs in one
 * row, and a pre-order of 12 priced in four figures (the longest Add label).
 */
const SIDEWAYS_FAMILIES = {
  oneOption: ['Small', 'Medium', 'Large'].map((v, i) => sheetMember(501 + i, { parentId: 730, name: v, displayName: `Dry Rack ${v}`, parentName: 'Dry Rack', sortOrder: 200 + i, options: [optionOf(1, 'Size', 'dropdown', v)] })),
  threeOptions: ['S', 'M'].flatMap((s, i) => ['Single', 'Triple'].flatMap((p, j) => ['Matte', 'Gloss'].map((f, k) => sheetMember(511 + i * 4 + j * 2 + k, {
    parentId: 731, name: `${s} ${p} ${f}`, displayName: `Pine Lantern ${s} ${p} ${f}`, parentName: 'Pine Lantern', sortOrder: 210 + i * 4 + j * 2 + k,
    options: [optionOf(1, 'Size', 'dropdown', s), optionOf(2, 'Pack', 'buttons', p), optionOf(3, 'Finish', 'buttons', f)],
  })))),
  fourteenPacks: Array.from({ length: 14 }, (_, i) => sheetMember(401 + i, { parentId: 720, name: `Pad of ${(i + 1) * 25} sheets`, displayName: `Quill Pad of ${(i + 1) * 25} sheets`, parentName: 'Quill Pad', sortOrder: 120 + i, options: [optionOf(3, 'Pack', 'buttons', `Pad of ${(i + 1) * 25} sheets`)] })),
  preorder: ['S', 'M'].flatMap((sz, i) => ['Single', 'Triple'].map((pk, j) => sheetMember(541 + i * 2 + j, {
    parentId: 733, name: `${sz} ${pk}`, displayName: `Pre Rack ${sz} ${pk}`, parentName: 'Pre Rack', sortOrder: 240 + i * 2 + j, price: 1234.56, isPreorder: true, inStock: false, minOrderQuantity: 12,
    options: [optionOf(1, 'Size', 'dropdown', sz), optionOf(2, 'Pack', 'buttons', pk)],
  }))),
};
const SIDEWAYS_CASES: Array<[string, number]> = [['one option', 501], ['two options', 201], ['three options', 511], ['14 packs', 405], ['a pre-order of 12 at four figures', 541]];
const SIDEWAYS_VIEWPORTS: Array<[number, number]> = [[844, 390], [844, 340], [667, 375], [568, 320]];

/** Waits until the element has stopped moving (the sheet's opening transition), then returns its box. */
async function settledBox(locator: Locator) {
  let last = '';
  await expect.poll(async () => {
    const box = await locator.boundingBox();
    const now = JSON.stringify(box);
    const same = box !== null && now === last;
    last = now;
    return same;
  }).toBe(true);
  return (await locator.boundingBox())!;
}

test.describe('variation picker · menu sheet, phone held sideways', () => {
  const catalog = (): Catalog => {
    const base = variationCatalog();
    return { ...base, products: [...base.products, ...Object.values(SIDEWAYS_FAMILIES).flat()] };
  };
  for (const [width, height] of SIDEWAYS_VIEWPORTS) {
    for (const [what, id] of SIDEWAYS_CASES) {
      test(`${what} at ${width}x${height}: the first row of controls and the whole Add label are visible`, async ({ page }) => {
        await open(page, { layout: 'menu', width, height }, `/?p=${id}`, { catalog: catalog() });
        const picker = page.locator('[data-sf-picker]');
        await expect(picker).toBeVisible();
        const add = page.getByRole('dialog').getByRole('button', { name: /^(Add|Pre-order)/ }).first();
        await expect(add).toBeVisible();
        await settledBox(add);
        const m = await page.evaluate(() => {
          const picker = document.querySelector('[data-sf-picker]')!;
          const box = picker.parentElement!.getBoundingClientRect();
          // The first control row: the first axis's label and its select or first choice.
          const axis = picker.querySelector('select, [role="radiogroup"]')!.parentElement!;
          const control = axis.querySelector('select, label')!.getBoundingClientRect();
          const label = axis.firstElementChild!.getBoundingClientRect();
          const firstRowInside = label.top >= box.top - 0.5 && control.bottom <= box.bottom + 0.5;
          const button = [...document.querySelectorAll('[role="dialog"] button')].find((b) => /^(Add|Pre-order)/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))!;
          const r = button.getBoundingClientRect();
          const clipped = [button, ...button.querySelectorAll('*')].filter((e) => (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 1).length;
          return {
            firstRowInside,
            addInView: r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight && r.width > 0,
            clipped,
            pageOverflow: document.documentElement.scrollWidth > window.innerWidth,
          };
        });
        expect(m.firstRowInside, 'the first control row is inside the picker box').toBe(true);
        expect(m.addInView, 'the Add button is fully on screen').toBe(true);
        expect(m.clipped, 'no part of the Add label is cut off').toBe(0);
        expect(m.pageOverflow, 'the page does not scroll sideways').toBe(false);
      });
    }
  }
});

test.describe('variation picker · menu sheet scroll', () => {
  const LONG_FAMILY = ['Single', 'Case of 12'].map((p, i) => sheetMember(601 + i, {
    parentId: 740, name: p, displayName: `Moss Candle ${p}`, parentName: 'Moss Candle', sortOrder: 300 + i, description: longText(14),
    upsellProductIds: [631, 632], options: [optionOf(2, 'Pack', 'buttons', p)],
  }));
  const UPSELLS = [631, 632].map((id) => sheetMember(id, { name: `Wick Set ${id}`, displayName: `Wick Set ${id}`, sortOrder: 320 + id, description: longText(14) }));
  const catalog = (): Catalog => ({ ...variationCatalog(), products: [...variationCatalog().products, ...LONG_FAMILY, ...UPSELLS] });
  // The sheet's scrolling body (the dialog's own class names are hashed).
  const body = (page: Page) => page.locator('[data-sf-part="sheet"] [class*="body"]').first();

  for (const setup of [MENU, { layout: 'menu', width: 1280, height: 900 } as const]) {
    test(`a suggested product opens at its top from a scrolled sheet (${setup.width}px)`, async ({ page }) => {
      await open(page, setup, '/?p=601', { catalog: catalog() });
      await expect(page.getByRole('heading', { level: 2, name: 'Moss Candle Single' })).toBeVisible();
      const tap = page.getByRole('dialog').getByRole('button', { name: 'Wick Set 631', exact: true });
      await tap.scrollIntoViewIfNeeded();
      expect(await body(page).evaluate((el) => el.scrollTop), 'the sheet was scrolled before the tap').toBeGreaterThan(200);
      await tap.click();
      await expect(page.getByRole('heading', { level: 2, name: 'Wick Set 631' })).toBeVisible();
      expect(await body(page).evaluate((el) => el.scrollTop)).toBe(0);
    });
  }

  test('a choice inside the family keeps the shopper where they are', async ({ page }) => {
    await open(page, MENU, '/?p=601', { catalog: catalog() });
    await expect(page.locator('[data-sf-picker]')).toBeVisible();
    await body(page).evaluate((el) => { el.scrollTop = 300; });
    expect(await body(page).evaluate((el) => el.scrollTop)).toBe(300);
    await page.getByRole('radio', { name: 'Case of 12' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Moss Candle Case of 12' })).toBeVisible();
    await expect(page).toHaveURL(/[?&]p=602$/);
    expect(await body(page).evaluate((el) => el.scrollTop)).toBe(300);
  });
});
