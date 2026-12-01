import type quotes from '@/text/keys/quotes.ts';
import type { AreaPack } from '@/text/packs/index.ts';

export default {
  "quotes.list.title": "Devis",
  "quotes.list.count": {"one":"{count} devis","other":"{count} devis"},
  "quotes.list.items": {"one":"{count} article","other":"{count} articles"},
  "quotes.list.validUntil": "Valable jusqu'au {date}",
  "quotes.list.noExpiry": "Sans date d'expiration",
  "quotes.list.loadFailedTitle": "Impossible de charger vos devis",
  "quotes.list.loadFailedBody": "Vos devis sont en sécurité : il s'agit d'un incident entre votre navigateur et nous.",
  "quotes.list.emptyTitle": "Aucun devis pour le moment",
  "quotes.list.emptyBody": "Lorsque nous vous envoyons un devis, il apparaît ici.",
  "quotes.detail.title": "Devis",
  "quotes.detail.back": "Tous les devis",
  "quotes.detail.prepared": "Établi le {date}",
  "quotes.detail.validUntil": "Valable jusqu'au {date}",
  "quotes.detail.expired": "Ce devis a expiré le {date}. Contactez-nous si ces articles vous intéressent toujours.",
  "quotes.detail.message": "Message de notre part",
  "quotes.detail.items": "Articles",
  "quotes.detail.lines": {"one":"{count} ligne","other":"{count} lignes"},
  "quotes.detail.loadFailedTitle": "Impossible de charger ce devis",
  "quotes.detail.loadFailedBody": "Le devis est en sécurité : il s'agit d'un incident entre votre navigateur et nous.",
  "quotes.contactToOrder": "Contactez-nous pour passer cette commande",
  "quotes.gone.title": "Ce devis n'est plus disponible",
  "quotes.gone.body": "Il a peut-être été remplacé, retiré ou transformé en commande.",
  "quotes.gone.action": "Voir vos commandes",
} satisfies AreaPack<typeof quotes>;
