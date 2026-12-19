import { z } from 'zod';
import { defineBlock } from '@/builder/define.ts';
import { ProductFamily } from '@/builder/families.ts';
import { BOX, VIS, styleSupport } from '@/builder/style/model.ts';

/**
 * The variation picker (Size, Pack, …); nothing for a product without a family, or while the shop has the picker off.
 * Drawn automatically above Add to cart when the owner has not placed it. On the sheet it lives in the pinned footer.
 */
export const block = defineBlock<{ id: string }>({
  name: 'ProductOptions', label: 'Option picker', category: 'part', part: { family: 'product' },
  layouts: 'all', routeBound: false, slots: [],
  style: styleSupport('root', [...BOX, ...VIS]),
  text: ['product.options.*'],
  schema: z.object({}), defaultProps: {},
  render: (p) => <ProductFamily.PartHost name="ProductOptions" props={p as Record<string, unknown>} styleAttrs={p.puck.style} />,
});
