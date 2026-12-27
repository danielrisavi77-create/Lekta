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

/**
 * Odakle je stvarno dosla vrijednost primijenjenog popravka. 'mentor-override' znaci da fakultetsko
 * pravilo postoji, ali je zahtjev izricito oznacen kao mentorova iznimka i vrijednost je prosla
 * granice iz `MENTOR_OVERRIDE_BOUNDS`.
 */
export type ParamSource = 'profile' | 'client' | 'mentor-override';

export interface ResolvedParams {
  params: Record<string, unknown>;
  source: ParamSource;
  /**
   * Z36 krug 4: akcije koje je server uklonio iz zahtjeva (danas samo 'add' sinkronizacije bez dozvole
   * profila). Edge funkcija ih vraca u odgovoru (`skippedActions` po ruleId), pa uklanjanje nije tiho.
   * Izostaje kad nista nije uklonjeno.
   */
  skippedActions?: string[];
}

const CITATION_SYNC_FIXER = 'citation-bibliography-sync-fixer';
const SKIPPED_NO_PERMISSION = 'zapis literature nije umetnut: profil fakulteta ne dopusta umetanje zapisa';

/** Z36: zahtjev sinkronizacije bez umetanja zapisa literature ('add') i bez veza na te zapise. */
function withoutEntryInsertion(params: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(params.entries)) return params;
  const isAdd = (entry: unknown) => !!entry && typeof entry === 'object' && (entry as Record<string, unknown>).action === 'add';
  const added = new Set(params.entries.filter(isAdd).map((entry) => (entry as Record<string, unknown>).id));
  if (!added.size) return params;
  const mappings = Array.isArray(params.mappings)
    ? params.mappings.filter((mapping) => !(mapping && typeof mapping === 'object' && added.has((mapping as Record<string, unknown>).bibliographyEntryId)))
    : params.mappings;
  return { ...params, entries: params.entries.filter((entry) => !isAdd(entry)), mappings };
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
  authority: ParamAuthorityMap = PARAM_AUTHORITY,
): ResolvedParams {
  const forProfile = profileRef ? authority[profileRef] : undefined;
  const entry = forProfile ? forProfile[ruleId] : undefined;
  if (fixerId === CITATION_SYNC_FIXER) {
    // Z36: sinkronizacija nosi klijentove potvrde (citati, veze), pa params ostaju klijentovi, ali
    // DOZVOLU umetanja zapisa literature daje samo peceni profil. Bez nje se svaki 'add' i njegova
    // veza uklanjaju, a ostatak zahtjeva prolazi. Zastavicu iz klijentovih params server ne cita.
    const allowed = !!entry && entry.f === fixerId && entry.p.allowMissingEntryInsertion === true;
    if (allowed) return { params: clientParams, source: 'client' };
    const stripped = withoutEntryInsertion(clientParams);
    // Krug 4: uklonjeni 'add' se javlja u odgovoru (withoutEntryInsertion vraca isti objekt kad nema sto ukloniti).
    return { params: stripped, source: 'client', ...(stripped !== clientParams ? { skippedActions: [SKIPPED_NO_PERMISSION] } : {}) };
  }
  if (!entry || entry.f !== fixerId) return { params: clientParams, source: 'client' };
  // Klijentovi parametri se NE spajaju preko profilnih: spajanje bi vratilo upravo rupu koju ovo
  // zatvara (klijent bi dopisao kljuc koji profil ne propisuje).
  const params: Record<string, unknown> = { ...entry.p };
  // Jedina iznimka je opseg: stroga istina (ne 'true' ni 1), samo za fixer koji je cita, i nikad
  // preko pecenog `deep` (footnote-typography ga nosi sam, klijent ga ne moze ni ukloniti).
  if (clientParams.deep === true && DEEP_SCOPE_FIXERS.has(fixerId) && !('deep' in params)) params.deep = true;
  if (params.deep === true && clientParams.bodyOnly === true && (fixerId === 'font-fixer' || fixerId === 'line-spacing-fixer' || fixerId === 'alignment-fixer')) params.bodyOnly = true;
  return { params, source: 'profile' };
}

/**
 * Stari panel može poslati povučenu vrijednost i nakon osvježenja registra.
 * Šest osnovnih svojstava vezanih uz imenovano pravilo dolazi iz aktualnog profila
 * ili njegove izričite mentorske iznimke. Opći zahtjevi nemaju taj oblik.
 */
export function staleFormattingRequest(
  profileRef: string | null, ruleId: string, fixerId: string, source: ParamSource,
): boolean {
  return ['line-spacing-fixer', 'margins-fixer', 'paper-size-fixer', 'font-fixer', 'alignment-fixer'].includes(fixerId) && source === 'client' &&
    !!profileRef && ruleId.startsWith(profileRef + '--');
}

/** Ima li ovaj profil ijedno pravilo s pecenom vrijednoscu (za dijagnostiku i testove). */
export function hasParamAuthority(profileRef: string | null | undefined): boolean {
  return !!profileRef && !!PARAM_AUTHORITY[profileRef];
}

/**
 * MENTOROVA IZNIMKA NA SERVERU (2026-12-09).
 *
 * Analiza boduje prema mentorovim vrijednostima kad korisnik ukljuci mentorov propis
 * (`composeAnalysisProfile`, src/profiles/compose-profile.ts), a klijent ih salje u zahtjevu
 * popravka (src/ui/repair-items.ts, `mentorOverrideParams`) uz oznaku `mentorOverride: true`.
 * `resolveParams` ih je ipak zamjenjivao fakultetskima, pa je placeni popravak vracao dokument na
 * vrijednost koju je mentor izricito zamijenio.
 *
 * Klijentova vrijednost zamjenjuje fakultetsku SAMO kad vrijedi sve troje:
 *  1. zahtjev je izricito oznacen (`mentorOverride === true`, ne 'true' ni 1),
 *  2. fakultetski zapis postoji i pripada istom fixeru (inace vrijedi dosadasnji put),
 *  3. dimenzija je jedna od cetiri mentorove i SVAKA trazena vrijednost prolazi granice.
 * Inace ostaje fakultetska vrijednost, cijela: djelomicna zamjena (npr. tri margine mentora i
 * jedna fakultetska) bila bi kombinacija koju nitko nije propisao.
 *
 * Granice su konzervativne i jednake rasponu polja u sucelju gdje ono postoji (rad/index.html:
 * prored 1 do 3, margine 1 do 5 cm); velicina je uza od polja (8 do 16 pt). Font mora biti iz skupa
 * fontova koje propisuje ijedan verificirani profil (pecena projekcija), pa slobodan unos ne moze
 * podmetnuti proizvoljan font. Mentorova vrijednost je TOCNA: fakultetski dopusteni popisi
 * (`fontNameAllowed`, `fontSizeAllowedPt`) i `minimum` margina ne putuju uz nju.
 */
const MENTOR_OVERRIDE_BOUNDS = {
  fontSizePt: { min: 8, max: 16 },
  multiplier: { min: 1, max: 3 },
  marginCm: { min: 1, max: 5 },
} as const;

const MARGIN_KEYS = ['top', 'right', 'bottom', 'left'] as const;

/** Kljucevi vrijednosti koje mentor smije propisati, po fixeru. */
const MENTOR_VALUE_KEYS: Readonly<Record<string, readonly string[]>> = {
  'font-fixer': ['fontName', 'fontSizePt'],
  'line-spacing-fixer': ['multiplier'],
  'margins-fixer': MARGIN_KEYS,
};

/** Fontovi koje propisuje ijedan verificirani profil; kljuc je naziv malim slovima. */
function collectProfileFonts(): Map<string, string> {
  const fonts = new Map<string, string>();
  const add = (name: unknown) => {
    if (typeof name === 'string' && name.trim() !== '') fonts.set(name.trim().toLowerCase(), name.trim());
  };
  for (const rules of Object.values(PARAM_AUTHORITY)) {
    for (const entry of Object.values(rules)) {
      if (entry.f !== 'font-fixer') continue;
      add(entry.p.fontName);
      if (Array.isArray(entry.p.fontNameAllowed)) entry.p.fontNameAllowed.forEach(add);
    }
  }
  return fonts;
}

const MENTOR_ALLOWED_FONTS: ReadonlyMap<string, string> = collectProfileFonts();

const inRange = (value: unknown, range: { min: number; max: number }): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= range.min && value <= range.max;

/** Kanonska mentorova vrijednost jednog kljuca, ili `undefined` kad ne prolazi granice. */
function mentorValue(key: string, value: unknown): string | number | undefined {
  if (key === 'fontName') return typeof value === 'string' ? MENTOR_ALLOWED_FONTS.get(value.trim().toLowerCase()) : undefined;
  if (key === 'fontSizePt') return inRange(value, MENTOR_OVERRIDE_BOUNDS.fontSizePt) ? value : undefined;
  if (key === 'multiplier') return inRange(value, MENTOR_OVERRIDE_BOUNDS.multiplier) ? value : undefined;
  return inRange(value, MENTOR_OVERRIDE_BOUNDS.marginCm) ? value : undefined;
}

/**
 * Parametri zahtjeva kako ih server primjenjuje: `resolveParams`, osim kad je zahtjev izricito
 * mentorova iznimka i vrijednost prolazi granice (vidi gore).
 */
export function resolveRequestParams(
  profileRef: string | null | undefined,
  ruleId: string,
  fixerId: string,
  clientParams: Record<string, unknown>,
  mentorOverride: unknown,
): ResolvedParams {
  const resolved = resolveParams(profileRef, ruleId, fixerId, clientParams);
  if (mentorOverride !== true || resolved.source !== 'profile') return resolved;
  const valueKeys = MENTOR_VALUE_KEYS[fixerId];
  if (!valueKeys) return resolved;
  // Dimenziju odredjuje fakultetski zapis (font ili velicina pod istim fixerom); margine mentor
  // propisuje sve cetiri, i kad fakultet propisuje samo neke.
  const required = fixerId === 'margins-fixer' ? valueKeys : valueKeys.filter((key) => key in resolved.params);
  if (!required.length) return resolved;
  const params: Record<string, unknown> = {};
  for (const key of required) {
    const value = mentorValue(key, clientParams[key]);
    if (value === undefined) return resolved;
    params[key] = value;
  }
  // Opseg ostaje onakav kakav ga je razrijesio `resolveParams`.
  if (resolved.params.deep === true) params.deep = true;
  if (resolved.params.bodyOnly === true) params.bodyOnly = true;
  return { params, source: 'mentor-override' };
}

