import type quotes from '@/text/keys/quotes.ts';
import type { AreaPack } from '@/text/packs/index.ts';

export default {
  "quotes.list.title": "Presupuestos",
  "quotes.list.count": {"one":"{count} presupuesto","other":"{count} presupuestos"},
  "quotes.list.items": {"one":"{count} artículo","other":"{count} artículos"},
  "quotes.list.validUntil": "Válido hasta el {date}",
  "quotes.list.noExpiry": "Sin fecha de caducidad",
  "quotes.list.loadFailedTitle": "No hemos podido cargar tus presupuestos",
  "quotes.list.loadFailedBody": "Tus presupuestos están a salvo: ha sido un fallo entre tu navegador y nosotros.",
  "quotes.list.emptyTitle": "Ningún presupuesto por ahora",
  "quotes.list.emptyBody": "Cuando te enviemos un presupuesto, aparecerá aquí.",
  "quotes.detail.title": "Presupuesto",
  "quotes.detail.back": "Todos los presupuestos",
  "quotes.detail.prepared": "Preparado el {date}",
  "quotes.detail.validUntil": "Válido hasta el {date}",
  "quotes.detail.expired": "Este presupuesto caducó el {date}. Contáctanos si aún quieres estos artículos.",
  "quotes.detail.message": "Mensaje nuestro",
  "quotes.detail.items": "Artículos",
  "quotes.detail.lines": {"one":"{count} línea","other":"{count} líneas"},
  "quotes.detail.loadFailedTitle": "No hemos podido cargar este presupuesto",
  "quotes.detail.loadFailedBody": "El presupuesto está a salvo: ha sido un fallo entre tu navegador y nosotros.",
  "quotes.contactToOrder": "Contáctanos para hacer este pedido",
  "quotes.gone.title": "Este presupuesto ya no está disponible",
  "quotes.gone.body": "Puede haber sido sustituido, retirado o convertido en un pedido.",
  "quotes.gone.action": "Ir a tus pedidos",
} satisfies AreaPack<typeof quotes>;
