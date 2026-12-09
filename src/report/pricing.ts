/**
 * Cjenovni tierovi i prozori slota (MONETIZATION_AND_ANTI_ABUSE.md sekcije 2 i 5).
 *
 * work_type je dio identiteta slota: slot je vezan na (otisak, work_type). Cijenu i
 * dubinu kontrolira server; ovo je dijeljena konfiguracija koju citaju i klijent (paywall)
 * i Edge Function (window i validacija). Iznosi su u EUR (retail cijene s decimalama,
 * uskladene s landing/usporedba/citat stranicama; MoR provider preracunava po valuti).
 */

/** Naplatne vrste rada (cjenovni tierovi). Razliciti od profilskih WorkType oznaka. */
export type ReportWorkType = 'seminarski' | 'zavrsni' | 'diplomski' | 'specijalisticki' | 'doktorski';

export interface WorkTypeTier {
  workType: ReportWorkType;
  label: string;
  priceEur: number;
  /** Prozor slota u danima (koliko dugo re-check istog rada ostaje besplatan). */
  windowDays: number;
  /** Doktorski je cesto na upit i individualna pravila. */
  onRequest?: boolean;
}

export const WORK_TYPE_TIERS: Record<ReportWorkType, WorkTypeTier> = {
  seminarski: { workType: 'seminarski', label: 'Seminarski rad', priceEur: 3.99, windowDays: 7 },
  zavrsni: { workType: 'zavrsni', label: 'Završni rad', priceEur: 5.99, windowDays: 7 },
  diplomski: { workType: 'diplomski', label: 'Diplomski rad', priceEur: 9.99, windowDays: 14 },
  // M3 (odluka vlasnika 2026-12-09): zasebna razina, uskladjena sa slot_specijalisticki iz
  // supabase/migrations/0207_monetizacija_v1.sql (16.99, slot_window_days 21). Bez fallbacka na
  // diplomski: specijalisticki rad kupuje i trosi samo specijalisticki slot.
  specijalisticki: { workType: 'specijalisticki', label: 'Specijalistički rad', priceEur: 16.99, windowDays: 21 },
  // windowDays je ZALIHA za prikaz kad zivi katalog nije dostupan; mora biti jednak
  // products.slot_window_days (0207: slot_doktorski 30, audit naplate L1). Mjeri tests/pricing-window-sync.test.ts.
  doktorski: { workType: 'doktorski', label: 'Doktorski rad', priceEur: 24.99, windowDays: 30 },
};

/** Vrste rada u redoslijedu cjenika (rastuca cijena); izbornik i testovi ih citaju odavde. */
export const WORK_TYPE_ORDER: readonly ReportWorkType[] = ['seminarski', 'zavrsni', 'diplomski', 'specijalisticki', 'doktorski'];

export function isReportWorkType(value: unknown): value is ReportWorkType {
  return typeof value === 'string' && value in WORK_TYPE_TIERS;
}

/** Tier za naplatnu vrstu rada, ili undefined. */
export function tierFor(workType: string): WorkTypeTier | undefined {
  return isReportWorkType(workType) ? WORK_TYPE_TIERS[workType] : undefined;
}

/** Prozor slota u danima za vrstu rada (default 7 ako je nepoznata). */
export function windowDaysFor(workType: string): number {
  return tierFor(workType)?.windowDays ?? 7;
}

/* -------------------------------------------------------------------------------------------- *
 * NATPISI CJENIKA (Z11: jedan cjenik, jedan izvor).
 *
 * Iznosi i natpisi o iznosu zive OVDJE, a modul prikaza (`src/shared/pricing-receipt.ts`) ih samo
 * ispisuje. Razlog je izmjeren, ne stilski: do 2026-09-20 su postojala TRI neuskladjena izvora
 * cijene: marketinski popis koji je crtao `/saznaj-vise/`, stari popis paketa u `data/`, i ovaj
 * modul sa stvarnom naplatom. Stranica je tvrdila jedno a naplata radila drugo; prva dva izvora su
 * uklonjena u Z11. Prikaz koji nosi VLASTITI tekst o cijeni je treci takav izvor u nastajanju, pa ga
 * `tests/pricing-receipt.test.ts` izricito zabranjuje (nijedan iznos kao literal u modulu prikaza).
 *
 * OVAJ MODUL JE JEDINI IZVOR NATPISA I ZADANIH IZNOSA (`WORK_TYPE_TIERS`), NE NUZNO ZIVE CIJENE NA
 * CHECKOUTU. Stvarna maloprodajna cijena na checkoutu dolazi iz products kataloga u bazi
 * (`livePriceEur` u `src/ui/app.ts`, preko `src/catalog/products-catalog.ts`) i smije nadjacati
 * ZADANI iznos odavde; racun prikaza (`renderPricingReceipt`) to prima kao `options.priceEur`, bez
 * vlastitog teksta o cijeni, pa to nije novi izvor. `/saznaj-vise/` katalog nema (opcenita stranica
 * bez analize), pa ondje racun uvijek prikazuje ZADANU cijenu iz `WORK_TYPE_TIERS`.
 * -------------------------------------------------------------------------------------------- */

/** Iznos kako se pise u hrvatskom cjeniku: decimalni zarez, uvijek dvije znamenke. */
export function formatEurAmount(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

/** Iznos s valutom; za ukupno i za natpis gumba. */
export function formatEurPrice(value: number): string {
  return `${formatEurAmount(value)} €`;
}

/** Redak opsega: sto je ukljuceno u cijenu i u kojoj mjeri (bez cijene po komadu). */
export interface PricingScopeRow {
  readonly label: string;
  readonly value: string;
}

/**
 * Natpisi racuna. Podatak, bez DOM-a: modul prikaza ne smije imati vlastite tekstove o cijeni.
 * Tekst je doslovno iz `design/templates/pricing/Pricing.dc.html`, uz jednu namjernu iznimku koja
 * je zabiljezena uz `besplatnaStavkaNapomena`.
 */
export const PRICING_COPY = {
  racunNaslov: 'Račun prije kupnje',
  /** Predmet racuna kad rad jos nije analiziran. */
  opciPredmet: 'bilo koji .docx',
  izbornikVrsteRada: 'Vrsta rada',

  besplatnaStavka: 'Lokalna provjera forme',
  /**
   * Predlozak ovdje pise "24 pravila · ocjena · popis nalaza". Broj pravila je NAMJERNO izostavljen:
   * nijedan izvor u repozitoriju ne tvrdi 24, a broj bodovanih provjera ovisi o profilu, pa bi ga
   * cjenik tvrdio jace nego sto ga proizvod moze potkrijepiti.
   */
  besplatnaStavkaNapomena: 'Ocjena i popis nalaza. Uvijek uključeno, bez prijave.',

  placenaStavka: 'Popravak forme i puni izvještaj',
  /** Iza oznake vrste rada; cijena je jedna, koliko god zahvata korisnik odabere. */
  placenaStavkaNapomena: 'jedna cijena, koliko god zahvata odabereš.',

  opsegNaslov: 'Opseg · uključeno u cijenu',
  /** Opseg kad rada jos nema: sto popravak pokriva, bez cijene po komadu. */
  opsegOpci: [
    { label: 'Margine, font, prored', value: 'zahvati' },
    { label: 'Numeracija i naslovi', value: 'zahvati' },
    { label: 'Format citata i literature', value: 'zahvati' },
  ] as readonly PricingScopeRow[],
  /** Mjera uz pojedinacni zahvat iz stvarnog plana popravka. */
  opsegZahvat: 'zahvat',
  opsegIzvjestaj: { label: 'Puni izvještaj s objašnjenjem svakog nalaza', value: 'PDF' } as PricingScopeRow,
  opsegPonovneProvjere: 'Ponovne provjere nakon ispravka',
  opsegDana: 'dana',

  /**
   * Stvarno stanje plana popravka (Z11), ne opceniti popis: koliko je zahvata vec sigurno
   * predodabrano, koliko trazi tvoju potvrdu, i koliko ih automatika ne dira nego ih rjesavas sam.
   */
  opsegBrojSigurnih: 'Sigurno, bez potvrde',
  opsegBrojOdluka: 'Traži tvoju potvrdu',
  opsegBrojRucnih: 'Rješavaš sam',
  /** Prefiks retka kad je imenovanih zahvata vise od MAX_IMENOVANIH_ZAHVATA. */
  opsegJos: 'i još',
  /**
   * Kad plan nema nijedan siguran zahvat, opceniti popis (`opsegOpci`) bi lagao da je nesto
   * izmjereno i predodabrano; ova recenica kaze istinu o KONKRETNOM radu.
   */
  opsegBezSigurnih: 'Automatika za ovaj rad nema nijedan siguran zahvat.',

  ukupnoNaslov: 'Ukupno · po dokumentu',
  pecat: ['Ponovna provjera', 'prije preuzimanja'] as readonly string[],

  ctaPopravi: 'Popravi za',
  ctaBesplatno: 'Provjeri rad besplatno',
  ctaUskoro: 'Uskoro',
  ctaUskoroNapomena: 'Naplata još nije aktivna. Besplatna lokalna provjera radi već sada.',

  /**
   * RETENCIJA SE NE SMIJE POGADJATI. Predlozak je ovdje pisao "briše se nakon preuzimanja", a to je
   * neistina: popravljeni i izvorni dokument OSTAJU u "Moji popravci" dok ih korisnik sam ne obriše
   * (`supabase/migrations/0026_repair_jobs.sql`, `src/ui/privacy-state.ts`, panel popravka u
   * `src/ui/app.ts`). Najbliži dokaz je na ISTOJ stranici: FAQ na `/saznaj-vise/` piše da plaćeni
   * popravak čuva oba dokumenta dok ih sam ne obrišeš, pa bi cjenik dvije sekcije više tvrdio
   * suprotno. Posljedica nije kozmetička: korisnik koji vjeruje da je dokument obrisan ne obriše ga.
   *
   * Isti test kao za "24 pravila" gore: ostaje samo ono što izvor u repozitoriju potkrepljuje.
   */
  /**
   * "cijene s PDV-om" je UKLONJENO (Z11): nijedan izvor u repozitoriju ne potvrdjuje da su iznosi
   * PDV-inkluzivni. `src/legal/legal-content.ts` kaze samo da racun s PDV-om IZDAJE konfigurirani
   * Merchant of Record, ne da je PDV vec ukljucen u prikazani iznos; `docs/PRE_LAUNCH_CHECKLIST.md`
   * vodi PDV kao otvoreno P1 pitanje. Isti test kao za "24 pravila" i "brise se nakon preuzimanja"
   * gore: ostaje samo ono sto izvor potkrepljuje.
   */
  sitniTekst: 'Bez pretplate · bez prijave za provjeru · dokument ide na server samo za popravak i ostaje u Moji popravci dok ga sam ne obrišeš',
} as const;
