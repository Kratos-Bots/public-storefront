import type quotes from '@/text/keys/quotes.ts';
import type { AreaPack } from '@/text/packs/index.ts';

export default {
  "quotes.list.title": "Preventivi",
  "quotes.list.count": {"one":"{count} preventivo","other":"{count} preventivi"},
  "quotes.list.items": {"one":"{count} articolo","other":"{count} articoli"},
  "quotes.list.validUntil": "Valido fino al {date}",
  "quotes.list.noExpiry": "Nessuna data di scadenza",
  "quotes.list.loadFailedTitle": "Impossibile caricare i tuoi preventivi",
  "quotes.list.loadFailedBody": "I tuoi preventivi sono al sicuro: è stato un intoppo tra il tuo browser e noi.",
  "quotes.list.emptyTitle": "Nessun preventivo al momento",
  "quotes.list.emptyBody": "Quando ti inviamo un preventivo, appare qui.",
  "quotes.detail.title": "Preventivo",
  "quotes.detail.back": "Tutti i preventivi",
  "quotes.detail.prepared": "Preparato il {date}",
  "quotes.detail.validUntil": "Valido fino al {date}",
  "quotes.detail.expired": "Questo preventivo è scaduto il {date}. Contattaci se vuoi ancora questi articoli.",
  "quotes.detail.message": "Messaggio da parte nostra",
  "quotes.detail.items": "Articoli",
  "quotes.detail.lines": {"one":"{count} riga","other":"{count} righe"},
  "quotes.detail.loadFailedTitle": "Impossibile caricare questo preventivo",
  "quotes.detail.loadFailedBody": "Il preventivo è al sicuro: è stato un intoppo tra il tuo browser e noi.",
  "quotes.contactToOrder": "Contattaci per effettuare questo ordine",
  "quotes.gone.title": "Questo preventivo non è più disponibile",
  "quotes.gone.body": "Potrebbe essere stato sostituito, ritirato o trasformato in un ordine.",
  "quotes.gone.action": "Vai ai tuoi ordini",
} satisfies AreaPack<typeof quotes>;
