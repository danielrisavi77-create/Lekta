/**
 * Klijentski katalog proizvoda (MONETIZATION_PLAN.md sekcije 2, 5, 15 korak 2).
 *
 * Jedina istina o cijenama je tablica `products` (migracija 0002). Klijent NE hardkodira
 * cijene: paywall ih cita iz baze pa promjena `price_eur` mijenja prikaz bez deploya
 * (kriterij 14.2). Citanje ide preko PostgREST-a obicnim `fetch`-om (RLS dopusta anon
 * SELECT uz active=true), bez uvodenja supabase-js u klijentski bundle. `fetch` je
 * injektabilan radi testabilnosti.
 */

export type ProductKind = 'slot' | 'pass' | 'bundle' | 'premium_human';
export type ProductAudience = 'retail' | 'partner';

export interface Product {
  id: string;
  kind: ProductKind;
  audience: ProductAudience;
  workType: string | null;
  slotsTotal: number;
  slotWindowDays: number;
  purchaseWindowDays: number;
  priceEur: number;
  morProductId: string | null;
  manualFulfillment: boolean;
  active: boolean;
  sort: number;
  /**
   * Verzionirani skup prava (migracija 0207, MONETIZACIJA_V1.md odjeljak 13), npr. `repair_v1`.
   * NULL u starijem retku ili kod proizvoda koji Lekta ne prodaje; mapiranje zbog toga ne baca.
   */
  offerCode: string | null;
  /**
   * Prava ponude, samo kad upit ugradi `offer_codes(capabilities)` (webhook pri kupnji). Paywall
   * ih ne cita, pa je ondje null. Webhook ih SNAPSHOTIRA na entitlement.
   */
  capabilities: readonly string[] | null;
}

/**
 * Redak iz PostgREST-a (snake_case, netipizirana granica) -> tipizirani Product.
 *
 * FAIL-CLOSED NA CIJENI I IDENTITETU (audit CODE-06). Prije su svi fallbackovi isli u smjeru
 * "pretpostavi da je u redu": `price_eur ?? 0` i `active: row.active !== false`. Redak s
 * nedostajucom ili neispravnom cijenom time je postajao AKTIVAN proizvod od 0 EUR, dakle nesto
 * sto se moze prodati besplatno, i to bez ijedne greske. Isto za redak bez `id`.
 *
 * Takav redak se sada oznacava kao NEAKTIVAN umjesto da se odbaci cijeli katalog: jedan pokvaren
 * proizvod ne smije srusiti paywall za sve ostale, ali se ni ne smije prodavati.
 */
export function mapProductRow(row: Record<string, unknown>): Product {
  const audience = row.audience === 'partner' ? 'partner' : 'retail';
  const kind = row.kind as ProductKind;
  const id = String(row.id ?? '');
  // Number(null) je 0 i Number('') je 0, pa se nedostajuca cijena mora prepoznati PRIJE konverzije.
  const rawPrice = row.price_eur;
  const priceEur = rawPrice == null || rawPrice === '' ? Number.NaN : Number(rawPrice);
  const priceUsable = Number.isFinite(priceEur) && priceEur >= 0;
  return {
    id,
    kind,
    audience,
    workType: row.work_type == null ? null : String(row.work_type),
    slotsTotal: Number(row.slots_total ?? 1),
    slotWindowDays: Number(row.slot_window_days ?? 7),
    purchaseWindowDays: Number(row.purchase_window_days ?? 90),
    priceEur: priceUsable ? priceEur : 0,
    morProductId: row.mor_product_id == null ? null : String(row.mor_product_id),
    manualFulfillment: row.manual_fulfillment === true,
    active: row.active !== false && priceUsable && id !== '',
    sort: Number(row.sort ?? 0),
    offerCode: typeof row.offer_code === 'string' && row.offer_code !== '' ? row.offer_code : null,
    capabilities: embeddedCapabilities(row.offer_codes),
  };
}

/**
 * `offer_codes(capabilities)` iz PostgREST ugradnje (to-one veza preko products.offer_code). Sve sto
 * nije neprazan niz nizova znakova je null: snapshot prava se ne smije sloziti iz djelomicnog odgovora.
 */
function embeddedCapabilities(embed: unknown): readonly string[] | null {
  if (typeof embed !== 'object' || embed === null || Array.isArray(embed)) return null;
  const caps = (embed as { capabilities?: unknown }).capabilities;
  if (!Array.isArray(caps) || caps.length === 0) return null;
  if (!caps.every((c): c is string => typeof c === 'string' && c !== '')) return null;
  return Object.freeze([...caps]);
}

/**
 * Prefiksi id-a proizvoda koji su u istoj tablici `products`, ali ih Lektin checkout NE prodaje.
 *
 * `katedra_pass_*` (migracija 0071) su retail, aktivni i imaju cijenu, pa ih nijedan drugi uvjet
 * ne razlikuje od Lektinih proizvoda. Dok je naplata isla preko MoR-a, prodaju je slucajno
 * blokirao nepopunjen `mor_product_id` (409 product_not_mapped); taj uvjet je uklonjen prelaskom
 * na Stripe (F18), pa granica mora biti izricita. Katedra pass mora biti vezan uz
 * `academic_project_id` (gardovi 0072, 0073, 0085), a Lektin tok to polje nikad ne postavlja:
 * pravo kupljeno ovdje bilo bi naplaceno, a Katedra ga ne bi prepoznala.
 */
export const FOREIGN_PRODUCT_ID_PREFIXES: readonly string[] = ['katedra_'];

/** Smije li Lektin checkout (create-checkout, webhook-mor, paywall) prodavati ovaj proizvod. */
export function isSoldByLektaCheckout(productId: string): boolean {
  return !FOREIGN_PRODUCT_ID_PREFIXES.some((prefix) => productId.startsWith(prefix));
}

export interface CatalogConfig {
  /** Supabase projekt URL; prazno znaci katalog nije konfiguriran. */
  supabaseUrl: string;
  /** Supabase anon (public) kljuc; smije u klijent, RLS stiti pisanje. */
  anonKey: string;
}

/**
 * Ucitaj AKTIVNE RETAIL proizvode za paywall, sortirane po `sort`.
 * Baca gresku na neuspjeh (paywall tada zadrzava fallback prikaz).
 */
export async function fetchRetailCatalog(
  config: CatalogConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<Product[]> {
  if (!config.supabaseUrl || !config.anonKey) throw new Error('katalog nije konfiguriran');
  const url =
    `${config.supabaseUrl.replace(/\/+$/, '')}/rest/v1/products` +
    `?select=*&active=eq.true&audience=eq.retail&order=sort.asc`;
  const res = await fetchImpl(url, {
    headers: { apikey: config.anonKey, Authorization: `Bearer ${config.anonKey}` },
  });
  if (!res.ok) throw new Error(`catalog fetch ${res.status}`);
  const rows = (await res.json()) as unknown;
  // Odgovor koji NIJE niz je greska, ne prazan katalog (audit CODE-07). Prije se tiho vracao `[]`,
  // pa je pogresna konfiguracija ili PostgREST greska izgledala identicno kao "nema proizvoda u
  // ponudi": paywall bi prikazao prazno stanje umjesto da padne na fallback prikaz.
  if (!Array.isArray(rows)) throw new Error('catalog fetch: odgovor nije niz proizvoda');
  // Proizvodi drugog proizvoda (Katedra) dijele tablicu, ali se u Lektinom paywallu ne nude.
  return rows
    .map((r) => mapProductRow(r as Record<string, unknown>))
    .filter((p) => isSoldByLektaCheckout(p.id));
}

/** Prikaz cijene u EUR, hrvatski zapis (zarez, dvije decimale). */
export function formatPriceEur(priceEur: number): string {
  return `${priceEur.toFixed(2).replace('.', ',')} EUR`;
}

/**
 * Osnovni retail slot za vrstu rada iz zivog kataloga (paywall: cijena i prozor ponovnih provjera).
 * Prvo tocan id `slot_<vrsta>`, jer ista vrsta ima i `slot_<vrsta>_do_obrane` s duljim prozorom;
 * inace prvi aktivni retail slot te vrste (raniji put `livePriceEur`). Cijena i prozor u istoj
 * ponudi uvijek dolaze iz ISTOG retka. Bez kataloga null: sucelje pada na `WORK_TYPE_TIERS`.
 */
export function liveRetailSlot(catalog: readonly Product[] | null, workType: string): Product | null {
  if (!catalog) return null;
  const eligible = (p: Product) => p.kind === 'slot' && p.audience === 'retail' && p.active && p.workType === workType;
  return catalog.find((p) => eligible(p) && p.id === `slot_${workType}`) ?? catalog.find(eligible) ?? null;
}

/** Prozor ponovnih provjera (dani) iz zivog kataloga; null kad ga nema ili nije cijeli pozitivan broj. */
export function liveSlotWindowDays(catalog: readonly Product[] | null, workType: string): number | null {
  const days = liveRetailSlot(catalog, workType)?.slotWindowDays;
  return typeof days === 'number' && Number.isInteger(days) && days > 0 ? days : null;
}
