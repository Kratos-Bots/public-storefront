import type { ListedProduct } from '@/types/catalog.ts';
import { formatMoney } from '@/lib/format.ts';
import { useCurrency } from '@/features/warehouses/use-currency.ts';
import { useText } from '@/text/runtime.tsx';

/**
 * The price a list card prints. A folded card whose members differ reads "From {price}" (the text key
 * places the word, so a translation can move it); everything else prints the plain price as before.
 */
export function useCardPrice(product: ListedProduct): string {
  const currency = useCurrency();
  const { t } = useText();
  const price = formatMoney(product.price, currency);
  return product.variationGroup?.showFrom ? t('product.card.from', { price }) : price;
}
