import { useContext, useMemo } from 'react';
import { useSettings } from '@/app/settings.ts';
import { useCatalog } from '@/features/catalog/use-catalog.ts';
import { buildCategoryTree } from '@/features/catalog/category-tree.ts';
import { categoryCounts, listedCount } from '@/features/catalog/filter.ts';
import { useVariationPicker } from '@/features/catalog/variations.ts';
import { BASE_TOKENS, type HeaderIconMode, type OptionValues, type Scheme, type TemplateTokens } from '@/templates/define.ts';
import { useWarehouseOrdering } from '@/features/warehouses/use-warehouse.ts';
import { useCurrency } from '@/features/warehouses/use-currency.ts';
import { useTemplateContext } from '@/templates/runtime.tsx';
import { CoreOptionsScopeContext, definedScope } from '@/templates/core-scope.ts';
import type { Brand, Features, SupportLink } from '@/types/settings.ts';

export { useCurrency };

export interface TemplateInfo { id: string; presetId: string; scheme: Scheme; options: OptionValues; tokens: TemplateTokens }
export function useTemplate(): TemplateInfo {
  const { resolved } = useTemplateContext();
  const settings = useSettings();
  return {
    id: resolved?.templateId ?? 'modern',
    presetId: resolved?.presetId ?? 'default',
    scheme: resolved?.scheme ?? settings.theme?.scheme ?? 'dark',
    options: resolved?.options ?? {},
    tokens: resolved?.tokens ?? BASE_TOKENS,
  };
}

export function useTemplateOptions(): OptionValues {
  return useTemplateContext().resolved?.options ?? {};
}

export interface CoreOptions {
  showPageTitle: boolean; showCatalogIntro: boolean; showSectionLabels: boolean;
  showSku: boolean; showCategoryPicker: boolean;
  headerAccountIcon: HeaderIconMode; headerCartIcon: HeaderIconMode;
  showCutoffBar: boolean; cutoffMessage: string; showCutoffCountdown: boolean;
  showCategoryEmoji: boolean; showOutOfStockPrice: boolean;
  showMobileBottomNav: boolean; showHeaderMenu: boolean;
}
const ICON_MODES: readonly HeaderIconMode[] = ['all', 'desktop', 'mobile', 'none'];
const iconMode = (v: unknown): HeaderIconMode => (ICON_MODES.includes(v as HeaderIconMode) ? (v as HeaderIconMode) : 'all');

/** The core options every template carries (define.ts CORE_OPTIONS). Only an explicit false (or
 *  a non-default choice) hides — outside a provider, or before settings resolve, everything shows.
 *  A page-builder block may override any of them for its own subtree (core-scope.ts). */
export function useCoreOptions(): CoreOptions {
  const o = useTemplateOptions();
  const scope = useContext(CoreOptionsScopeContext);
  return {
    showPageTitle: o.showPageTitle !== false,
    showCatalogIntro: o.showCatalogIntro !== false,
    showSectionLabels: o.showSectionLabels !== false,
    showSku: o.showSku !== false,
    showCategoryPicker: o.showCategoryPicker !== false,
    headerAccountIcon: iconMode(o.headerAccountIcon),
    headerCartIcon: iconMode(o.headerCartIcon),
    showCutoffBar: o.showCutoffBar !== false,
    cutoffMessage: typeof o.cutoffMessage === 'string' ? o.cutoffMessage.trim() : '',
    showCutoffCountdown: o.showCutoffCountdown !== false,
    showCategoryEmoji: o.showCategoryEmoji !== false,
    showOutOfStockPrice: o.showOutOfStockPrice !== false,
    showMobileBottomNav: o.showMobileBottomNav !== false,
    showHeaderMenu: o.showHeaderMenu !== false,
    ...definedScope(scope),
  };
}

/** Class for a header icon in `mode`, or null when it is not rendered at all (see global.css). */
export function headerIconClass(mode: HeaderIconMode): string | null {
  if (mode === 'none') return null;
  return mode === 'desktop' ? 'sf-hide-mobile' : mode === 'mobile' ? 'sf-hide-desktop' : '';
}

export interface StorefrontInfo { brand: Brand; features: Features; supportLinks: SupportLink[]; welcomeMessage: string | null; currency: string; enabled: boolean }
export function useStorefront(): StorefrontInfo {
  const currency = useCurrency();
  const s = useSettings();
  return { brand: s.brand, features: s.features, supportLinks: s.supportLinks, welcomeMessage: s.welcomeMessage, currency, enabled: s.enabled };
}

export interface CatalogStats { productCount: number | null; categoryCount: number | null }
/** Same counts the catalogue hero shows; null while the catalogue is loading. */
export function useCatalogStats(): CatalogStats {
  const catalog = useCatalog();
  const grouped = useVariationPicker();
  return useMemo(() => {
    const d = catalog.data;
    if (!d) return { productCount: null, categoryCount: null };
    return { productCount: listedCount(d.products, grouped), categoryCount: buildCategoryTree(d.categories, categoryCounts(d.products, grouped)).length };
  }, [catalog.data, grouped]);
}

export interface OrderingState { enabled: boolean; ordering: boolean; accepting: boolean }
export function useOrderingState(): OrderingState {
  const s = useSettings();
  const { paused } = useWarehouseOrdering();
  return { enabled: s.enabled, ordering: s.features.ordering, accepting: s.enabled && s.features.ordering && !paused };
}

function safeZone(timeZone: string): string {
  try { new Intl.DateTimeFormat('en-GB', { timeZone }); return timeZone; } catch { return 'UTC'; }
}

/** 'HH:MM:SS', 24-hour, in `timeZone` (an invalid zone reads as UTC). */
export function formatClock(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: safeZone(timeZone), hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(date);
}

/** 'UTC+1', 'UTC-4', 'UTC+5:30', 'UTC+0'. */
export function utcOffsetLabel(date: Date, timeZone: string): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: safeZone(timeZone), timeZoneName: 'shortOffset' })
    .formatToParts(date).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const offset = part.replace(/^GMT/, '');
  return `UTC${offset === '' ? '+0' : offset}`;
}
