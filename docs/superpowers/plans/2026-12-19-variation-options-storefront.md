# Variation Options (Storefront) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With `features.variationPicker` on, show one card per product and let the shopper pick its options (dropdown or buttons) on the product page and sheet.

**Architecture:** A pure module folds sibling variations into one listed product that carries a `variationGroup`; the existing card and row views read that field. A second pure module turns a family into picker axes where every value already knows which variation it leads to, so the component only navigates. The selected variation stays an ordinary product, so price, stock, COAs and add to cart need no change.

**Tech Stack:** React 19, TypeScript, TanStack Query, React Router 7, Mantine, Zod, vitest, Playwright.

**Spec:** `../ecommerce-backend/docs/superpowers/specs/2026-12-19-variation-options-design.md`, section "Storefront" (sibling worktree, same branch name).

## Global Constraints

- **No real data.** This repo has a public release. Product names, SKUs, brands and screenshots are invented, in the style of `web/test/helpers/product-fixtures.ts` ("Trail Oats"). Use option types "Size" (dropdown) and "Pack" (buttons). Never copy the spec's product names.
- Flag absent or false, or products without `parentId`: output is exactly today's. Golden captures and `e2e/dom-parity.spec.ts` pass **unchanged**.
- Read the flag only as `settings.features?.variationPicker === true`.
- `parentId`, `parentName` and `options` are optional on `Product`; absent reads as null, null and [].
- Nothing is added to a container's `defaultSlots`.
- All shopper text goes through `src/text/keys`, with a note and `es`, `fr`, `it` entries. Option names and values come from the shop and are not translated.
- Two option values are the same when `typeId` matches and the values match after trim, collapsing spaces and lower-casing (the backend's rule).
- Tests run with `TZ=UTC`. No new dependency. No push, no tag, no version bump: the bump and tag happen at merge, after the owner agrees.
- Wholesale table, cart, orders and quotes do not change.

## Decisions

- A family is the listed products sharing a non-null `parentId`. Grouping runs **after** category and search filtering, so the card describes the members that passed the filter. One member left means that member's ordinary card, with its own name and quick add.
- Family name: the first member's `displayName` with its own `name` removed from the end; `parentName` if that does not fit.
- Opens: the first member (in list order) that can be bought (active, and in stock or pre-order), else the first member.
- Picked featured products and upsells stay the exact variation the owner chose. Category-sourced rails group first, then apply the limit.
- Family card: `From {price}` when member prices differ, otherwise the plain price; lowest price above 0, or 0 if all are 0. Out of stock only when no member can be bought. Low stock and pre-order flags only when every buyable member has them. Promo badges only those on every member. Blurb only when all members share it. Tier hint, minimum and product code are not shown. Image: the opening member's, else the first member that has one.
- Picker on the page: drawn just above Add to cart unless the owner placed the part. On the sheet: always in the pinned footer above Add to cart, and a placed part draws nothing there, exactly as a placed Add to cart does today.
- An option with only one value across the family is not drawn.
- Any member missing an option another has, no options at all, or two members with the same values: one dropdown of the members' own names.

## Review Focus

1. Choosing a variation on a slow connection: the page must not fall back to a skeleton, and keyboard focus must stay on the control (Task 3).
2. A shared link to a variation that is out of stock or not in the loaded catalogue still opens it, with the picker showing it as selected (Task 3).
3. Back after several picker changes returns to the list, not to each earlier choice (Task 3).
4. A search for one variation's code shows that variation's own card with quick add, and clearing the search brings the family card back (Task 2).
5. Two families with the same option values never mix, and values differing only in case or spacing show once (Task 1).

---

### Task 1: Grouping and picker logic

**Files:**
- Modify: `web/src/types/catalog.ts`, `web/src/types/settings.ts`, `web/test/helpers/product-fixtures.ts`
- Create: `web/src/features/catalog/variations.ts`, `web/src/features/catalog/option-picker.ts`
- Test: `web/test/variations.test.ts`, `web/test/option-picker.test.ts`

**Interfaces:**
- Produces, in `types/catalog.ts`:
  ```ts
  export interface ProductOption { typeId: number; name: string; display: 'dropdown' | 'buttons'; value: string }
  // Product gains: parentId?: number | null; parentName?: string | null; options?: ProductOption[];
  export interface VariationGroup { parentId: number; name: string; members: Product[]; showFrom: boolean }
  /** A card's product. With `variationGroup` it stands for a family: id is the variation it opens, displayName the family's name, price the lowest. */
  export interface ListedProduct extends Product { variationGroup?: VariationGroup }
  ```
  `Features` gains `variationPicker?: boolean`.
- Produces, in `variations.ts`: `groupVariations(sorted: Product[]): ListedProduct[]`; `canBuy(p: Product): boolean`; `useVariationPicker(): boolean`.
- Produces, in `option-picker.ts`:
  ```ts
  export interface PickerValue { key: string; label: string; productId: number | null; selected: boolean; outOfStock: boolean }
  export interface PickerAxis { key: string; name: string | null; display: 'dropdown' | 'buttons'; values: PickerValue[] }
  export function familyMembers(product: Product, listed: Product[]): Product[];
  export function buildPicker(members: Product[], currentId: number): PickerAxis[];
  ```
  `productId` is the variation that choosing the value opens; null means unavailable. `name` null means the names dropdown. `buildPicker` returns [] for fewer than two members.

- [ ] **Step 1: Write the failing tests.** Fixture helper `variation(id, { size, pack, ...product })` builds a child of parent 100 "Trail Oats".
  `variations.test.ts`: products without `parentId` return the same references in the same order; a family takes the position of its first member; a single member is returned as the same reference; two parents never merge; prices 0, 8, 12 give price 8 and `showFrom` true; 8, 8 give `showFrom` false; all 0 gives price 0; opens the first buyable member, pre-order counts, all out opens the first with `inStock` false; name from `displayName` minus `name`, falling back to `parentName`; flags, promotions, blurb, tiers, minimum, code (`sku` is `''`) and image follow Decisions.
  `option-picker.test.ts`: sizes ordered by lowest `sortOrder` then natural numeric (5 g, 10 g, 50 g even when names sort otherwise); the first axis has every value enabled; a later value missing for the choices above it has `productId` null; changing Size keeps Pack when that pair exists, else takes the first existing one; out-of-stock pairs keep their `productId` with `outOfStock` true, and an earlier axis value is out of stock only when all its members are; a third Pack value works; `kit` and `Kit ` are one value; one-value axes are left out; incomplete, option-less and duplicate families give one names axis listing every member; an unknown `display` is a dropdown; `familyMembers` adds the product when the list lacks it, and returns [product] when `parentId` is null.
- [ ] **Step 2: Run** `TZ=UTC npm --prefix web test -- test/variations.test.ts test/option-picker.test.ts`. Expected: FAIL, modules missing.
- [ ] **Step 3: Implement** the types and both modules. Axis order is the first member's `options` order (the API sends type order). `useVariationPicker` is the only non-pure export.
- [ ] **Step 4: Run** the same tests plus `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(catalog): group variations and resolve option choices`

### Task 2: One card per product in every list

**Files:**
- Modify: `web/src/features/catalog/{filter.ts,ProductGrid.tsx,ProductList.tsx,ProductCard.tsx,ProductRow.tsx}` and their CSS modules, `web/src/builder/families.ts`, `web/src/builder/blocks/{FeaturedProducts.tsx,CategoryNav.tsx,_shared/featured.ts,_shared/text-patterns.ts}`, `web/src/templates/hooks.ts`, `web/src/text/keys/product.ts`, its note and three packs
- Test: `web/test/catalog-filter.test.ts`, `product-card.test.tsx`, `product-row.test.tsx`, `builder-featured.test.tsx`, plus `web/test/variation-lists.test.tsx`

**Interfaces:**
- Consumes: `groupVariations`, `useVariationPicker`, `ListedProduct` from Task 1.
- Produces: `categoryCounts(products, grouped = false)` counting a family once per category; `listedCount(products, grouped): number`; `pickFeatured(products, categories, query, grouped = false)`; `CatalogueData.visible: ListedProduct[]` and a new `CatalogueData.total: number`; `CardData.product: ListedProduct`. Text keys `product.card.from` "From {price}", `product.card.choose` "Choose options", `product.card.chooseFor` "Choose options — {name}".

- [ ] **Step 1: Write the failing tests.** Flag on: grid and list show one card for a family with "From", the family name and no quick add; the tile's action is a link "Choose options" to `/p/<opening id>`; the row's action is a button named by `product.card.chooseFor` that calls `onSelect` with the opening id; every count below shows families; searching one member's SKU shows that member's card with quick add, and clearing restores the family; a category rail with limit 2 shows 2 families; a picked rail and upsells show the exact variation; an all-out family reads out of stock and still opens. With `ordering: false` or ordering paused, neither action is drawn and the price behaves as today. Flag off with the same data: one card per variation and today's counts.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** Group after `filterProducts`, in the callers. Change the card only inside the shared views (`TileName`, `TileFlags`, `PriceStack`, `TileAdd`, `RowName`, `RowMeta`, `PriceText`, `RowAdd`) so owner card designs get it too; without `variationGroup` the markup is identical. Count sites, all of them: grid title, list tally and its "of" total, list group heads, hero `productCount` in both layouts, the category tree, `FilterDrawer` and `FilterSheet` totals, `templates/hooks.ts`, the `CategoryNav` block. In the row, the action keeps the gutter's fixed width and uses a chevron icon. Add the keys to `PRODUCT_CARD_TEXT`.
- [ ] **Step 4: Run** `TZ=UTC npm --prefix web test` and `npm run typecheck`. Expected: PASS, golden files unchanged; `blocks.json` may change only by the new text keys (regenerate with `UPDATE_BLOCKS_JSON=1 npm --prefix web test -- test/blocks-manifest.test.ts`).
- [ ] **Step 5: Look at it** in a browser through the mocked Vite setup of `e2e/`: grid, list and webapp layouts, light and dark, 390 px and desktop, a long family name.
- [ ] **Step 6: Commit** `feat(catalog): one card per product with variations`

### Task 3: The option picker on the product page and sheet

**Files:**
- Create: `web/src/features/catalog/{OptionPicker.tsx,OptionPicker.module.css}`, `web/src/builder/blocks/ProductOptions.tsx`, `web/src/builder/editor/fields/ProductOptions.ts`
- Modify: `web/src/features/catalog/{use-catalog.ts,product-parts.tsx,ProductDetailPage.tsx,ProductDetailSheet.tsx}`, `web/src/builder/families.ts`, `web/src/builder/blocks/_shared/product-container.ts` (`PARTS` only), text keys, note and packs, `web/public/blocks.json`, the part tables named in `docs/builder.md` "Adding a part"
- Test: `web/test/option-picker-view.test.tsx`, `web/test/product-options-part.test.tsx`, the part contract tests

**Interfaces:**
- Consumes: `buildPicker`, `familyMembers`, `useVariationPicker`.
- Produces: `useProductView(id: number | null)`, same result as `useProduct` but, with the picker on, showing the catalogue's entry for that id until the request answers; used by the page, the sheet and the sheet body. `ProductData.options?: { axes: PickerAxis[]; choose(productId: number): void; auto: boolean }`. `<OptionPicker axes choose product compact? rootAttrs? />`. Block `ProductOptions`, label "Option picker". Text keys `product.options.label` "Option", `product.options.outOfStock` "{value} — out of stock", `product.options.chosen` "{name}, {price}, {stock}".

- [ ] **Step 1: Write the failing tests.** Dropdown axis is a labelled native select; buttons axis is native radios in a `role="radiogroup"` labelled by the option's name; unavailable values are disabled; out-of-stock values are selectable and say so in text, not by colour alone; choosing on the page goes to `/p/<id>` with history length unchanged, scroll kept and the query string kept; on the sheet it calls `onSelect` (which replaces `?p=`); with the next product's request left pending, no skeleton shows, the new name and price show, and the focused control keeps focus; a 404 for the chosen id shows the usual not-found state; a product missing from the catalogue list still shows itself as selected; after a choice a polite live region gives name, price and stock, and nothing is announced on first load; the page draws the picker once, directly before Add to cart, and only where the owner put it when the part is placed; the sheet draws it once in the footer whether or not the part is placed; with `ordering: false` the picker still works; flag off, no family or one member draws nothing.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** The page's automatic picker is drawn by the Add to cart view when `options.auto` is true, so it is right above the button wherever that sits, and takes a full line if its parent is a row. Navigate with `{ replace: true, preventScrollReset: true }`. The sheet's is rendered by `ProductDetailSheet` in `footer`, compact: axes side by side where they fit, wrapping, and the footer never taller than 45% of the sheet. Follow the existing select and radio styling in `features/checkout` and all theme tokens. In the editor, a placed part for a product without a family shows a short hint, as other empty parts do.
- [ ] **Step 4: Run** `TZ=UTC npm --prefix web test` and `npm run typecheck`. Expected: PASS, golden files unchanged.
- [ ] **Step 5: Look at it** as in Task 2, plus the sheet at 390 px with 6 sizes and 3 packs, 13 names in one dropdown, and keyboard only.
- [ ] **Step 6: Commit** `feat(product): option picker on the product page and sheet`

### Task 4: Browser tests and documentation

**Files:**
- Create: `e2e/variation-picker.spec.ts`
- Modify: `e2e/mocks.ts`, `docs/builder.md`, `README.md` (feature list, if it lists flags)

**Interfaces:**
- Consumes: everything above. The mock takes `variationPicker?: boolean` and a catalogue with one complete family, one incomplete family and one plain product.

- [ ] **Step 1: Write the tests** for the storefront and menu layouts: list shows one card, open it, change Size then Pack, the address and price follow, add to cart adds the chosen variation, Back returns to the list in one step; an old `/p/<id>` link opens that variation selected; keyboard only, start to finish; a slowed product request shows no skeleton; signed in, the customer catalogue groups the same way; flag off shows today's list.
- [ ] **Step 2: Run** `TZ=UTC npm run test:e2e -- variation-picker`. Expected: PASS. Fix product code, not the test, when it fails for a real reason.
- [ ] **Step 3: Document** the part, the automatic placement and the flag in `docs/builder.md`.
- [ ] **Step 4: Run everything:** `TZ=UTC npm test`, `npm run typecheck`, `npm run build`, `TZ=UTC npm run test:e2e`. Expected: no failure that is not in the recorded baseline; `e2e/__baseline__` unchanged.
- [ ] **Step 5: Commit** `test(e2e): variation picker` and `docs: option picker`
