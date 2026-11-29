/**
 * SERVERSKI AUTORITET NAD CILJANOM VRIJEDNOSCU POPRAVKA.
 *
 * Zasto postoji: do 2026-08-16 je klijent slao `{fixerId, ruleId, params}`, a server je provjeravao
 * SAMO je li fixer poznat i ziv te sanirao parametre tipski i rasponski (`runFixer` u
 * apply-fixers.ts). Sto je ciljana vrijednost - koji font, koje margine, koji prored - dolazilo je
 * iskljucivo iz klijenta. Rucno skrojen zahtjev mogao je zatraziti margine koje nijedan profil ne
 * propisuje i server bi ih uredno primijenio.
 *
 * To nije klasicna ranjivost (korisnik mijenja vlastiti dokument), ali JEST rupa u integritetu
 * proizvoda: dok server sam ne izvodi vrijednost iz profila, tvrdnja "Lekta popravlja prema
 * pravilima tvog fakulteta" nije nesto sto server moze jamciti, nego nesto cemu vjeruje na rijec.
 *
 * Kako radi: `data/generated/repair-params-by-profile.json` je PECENA projekcija istog recepta iz
 * kojeg nastaje docs/REPAIR_RECIPE.md (src/repair/recipe.ts), dakle izvedena iz istih funkcija koje
 * se stvarno izvrsavaju u pregledniku. Server za `(profileRef, ruleId)` uzme SVOJU vrijednost i
 * klijentovu ignorira; kad zapisa nema (univerzalna higijena bez profila, npr. prazni odlomci ili
 * hrvatska tipografija), ostaje dosadasnji sanirani put, ali se to izricito oznaci u odgovoru.
 *
 * OPSEG NIJE VRIJEDNOST (2026-11-29): `deep` ne bira font ni prored, nego hoce li se profilna
 * vrijednost primijeniti i na izravno (rucno) oblikovanje u odlomcima, a ne samo na stil. Zamjena
 * klijentovih parametara pecenima brisala je i tu zastavicu, pa serverski popravak u 342 od 449
 * sintetskih slucajeva nije primao font, velicinu, prored ni poravnanje. Zato se iz zahtjeva cita
 * TOCNO jedna booleova opcija (`deep === true`), samo za fixere koji je razumiju; vrijednosti i
 * dalje dolaze iskljucivo iz profila. Server je NE ukljucuje sam: korisnik je u sucelju moze
 * iskljuciti (RE-35: serverski put je jednom prisilno ukljucivao deep bez ijedne rijeci u copyju).
 *
 * Bez tezih ovisnosti (samo JSON), da se moze uvesti i u Deno Edge funkciju.
 */
import authorityRaw from '../../data/generated/repair-params-by-profile.json' with { type: 'json' };

/** Jedan pecen zapis: fixer i njegovi kanonski parametri za to pravilo. */
export interface AuthoritativeParams {
  /** fixerId za koji vrijedi vrijednost; zahtjev s drugim fixerom se NE prepisuje. */
  f: string;
  /** Kanonski parametri izvedeni iz profila. */
  p: Record<string, unknown>;
}

/** profileId -> ruleId -> kanonski parametri. */
export type ParamAuthorityMap = Record<string, Record<string, AuthoritativeParams>>;

export const PARAM_AUTHORITY = authorityRaw as unknown as ParamAuthorityMap;

/**
 * Fixeri kojima `params.deep` siri OPSEG primjene na izravno oblikovanje. Mora biti jednak
 * `DEEP_CAPABLE` iz `default-selection.ts` (gard u tests/repair-server-deep.test.ts); ovdje je
 * zasebna kopija jer `default-selection.ts` uvozi bez `.ts` nastavka, pa ga Deno ne bi ucitao.
 */
export const DEEP_SCOPE_FIXERS: ReadonlySet<string> = new Set([
  'font-fixer',
  'line-spacing-fixer',
  'alignment-fixer',
  'paragraph-spacing-fixer',
  'footnote-spacing-fixer',
]);

/** Odakle je stvarno dosla vrijednost primijenjenog popravka. */
export type ParamSource = 'profile' | 'client';

export interface ResolvedParams {
  params: Record<string, unknown>;
  source: ParamSource;
}

/**
 * Kanonski parametri za `(profileRef, ruleId, fixerId)`, ili klijentovi kad zapisa nema.
 *
 * `fixerId` se namjerno provjerava: zapis vrijedi za tocno jedan fixer, pa zahtjev koji tvrdi drugi
 * fixer za isti ruleId ne smije pokupiti tudju vrijednost.
 */
export function resolveParams(
  profileRef: string | null | undefined,
  ruleId: string,
  fixerId: string,
  clientParams: Record<string, unknown>,
): ResolvedParams {
  const forProfile = profileRef ? PARAM_AUTHORITY[profileRef] : undefined;
  const entry = forProfile ? forProfile[ruleId] : undefined;
  if (!entry || entry.f !== fixerId) return { params: clientParams, source: 'client' };
  // Klijentovi parametri se NE spajaju preko profilnih: spajanje bi vratilo upravo rupu koju ovo
  // zatvara (klijent bi dopisao kljuc koji profil ne propisuje).
  const params: Record<string, unknown> = { ...entry.p };
  // Jedina iznimka je opseg: stroga istina (ne 'true' ni 1), samo za fixer koji je cita, i nikad
  // preko pecenog `deep` (footnote-typography ga nosi sam, klijent ga ne moze ni ukloniti).
  if (clientParams.deep === true && DEEP_SCOPE_FIXERS.has(fixerId) && !('deep' in params)) params.deep = true;
  return { params, source: 'profile' };
}

/** Ima li ovaj profil ijedno pravilo s pecenom vrijednoscu (za dijagnostiku i testove). */
export function hasParamAuthority(profileRef: string | null | undefined): boolean {
  return !!profileRef && !!PARAM_AUTHORITY[profileRef];
}
