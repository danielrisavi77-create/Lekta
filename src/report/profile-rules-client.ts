/**
 * Klijent za rules-on-demand isporuku pravila JEDNOG profila (profile-rules Edge
 * funkcija, faza B plana zastite baze pravila).
 *
 * Zahtjev nosi ISKLJUCIVO identifikator profila koji je korisnik odabrao; nikad
 * dokument, tekst ni rezultate analize. Poziva se PRIJE analize (updateProfile,
 * speculative, runAnalysis), pa ostaje izvan mjernog prozora network-proofa.
 *
 * Ciste funkcije uz injektabilan fetch (testabilno bez mreze), kroj kao
 * source-check-client. Nikad ne baca: mrezna greska je legitimno stanje koje UI
 * rjesava POSTENOM degradacijom na opcu provjeru, ne exceptionom.
 *
 * VERZIJA SKUPA PRAVILA. Build nosi verziju skupa iz istog commita, a odgovor onu koju posluzitelj
 * stvarno drzi. Kad se razlikuju, moguca su dva stanja, i razlikuje ih `/build-info.json` stranice:
 *
 *   1. Stranica je u medjuvremenu objavljena s verzijom koju posluzitelj sada salje: zastarjela je
 *      OVA KARTICA, a pravila su upravo ona koja vrijede. Prihvacaju se, uz `rulesNewerThanTab`.
 *      Odbiti ih znacilo bi da svaka objava obori analizu svima koji imaju otvorenu karticu.
 *   2. Sve ostalo (posluzitelj zaostaje za objavljenom stranicom, ili se stanje ne da utvrditi):
 *      pravila se NE boduju. Ishod je `unavailable`, sto UI vec prikazuje kao opcu provjeru uz
 *      izricitu oznaku. To je kvar zbog kojeg provjera postoji: klijent objavljen bez `profile-rules`.
 *
 * Kratak prozor objave (funkcije su nove, stranica jos stara) pokriva postojeci ponovni pokusaj; tko
 * ga ne prebrodi, dobiva otvorenu degradaciju do iduceg pokusaja, nikad tihi rezultat.
 */

import type { ProfileRulesResponseV1 } from '../profiles/profile-rules-contract';

export interface ProfileRulesConfig {
  /** URL profile-rules Edge funkcije; prazno znaci nije konfigurirano. */
  endpoint: string;
  /** Verzija skupa pravila s kojom je build nastao; izostanak uzima onu iz builda. */
  expectedVersion?: string | null;
}

/** Verzija iz builda (vite `define`); null u dev posluzitelju i testovima, gdje se ne usporedjuje. */
const BUILD_RULES_VERSION: string | null =
  typeof __LEKTA_RULES_VERSION__ === 'string' && __LEKTA_RULES_VERSION__ ? __LEKTA_RULES_VERSION__ : null;

/** Razlog kad pravila posluzitelja ne pripadaju ni ovom buildu ni trenutno objavljenoj stranici. */
export const RULES_VERSION_MISMATCH = 'rules_version_mismatch';

export type ProfileRulesOutcome =
  /** `rulesNewerThanTab`: pravila su vazeca, ali kartica je starija od objavljene stranice. */
  | { kind: 'ok'; record: ProfileRulesResponseV1; rulesNewerThanTab?: true }
  | { kind: 'not_found' }
  | { kind: 'rate_limited'; reason?: 'user' | 'ip' }
  /** Isporuka nije dostupna (offline, 5xx, timeout, kill switch, los oblik).
   *  UI to cita kao "degradiraj na opcu provjeru", NIKAD kao tiho bodovanje. */
  | { kind: 'unavailable'; reason: string };

const DEFAULT_TIMEOUT_MS = 10_000;
const BUILD_INFO_TIMEOUT_MS = 3_000;

function looksLikeRecord(data: unknown, profileId: string): data is ProfileRulesResponseV1 {
  const d = data as ProfileRulesResponseV1 | null;
  return !!d && d.v === 1 && d.profileId === profileId
    && !!d.profile && typeof d.profile === 'object'
    && Array.isArray(d.repairEntries) && typeof d.datasetVersion === 'string';
}

/** Verzija skupa pravila koju nosi TRENUTNO objavljena stranica; null kad se ne da procitati. */
async function publishedRulesVersion(fetchImpl: typeof fetch): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BUILD_INFO_TIMEOUT_MS);
  try {
    const res = await fetchImpl('/build-info.json', { cache: 'no-store', signal: controller.signal });
    if (res.status !== 200) return null;
    const info = (await res.json()) as { rulesVersion?: unknown } | null;
    return typeof info?.rulesVersion === 'string' && info.rulesVersion ? info.rulesVersion : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Dohvati pravila jednog profila. Bearer se salje SAMO ako sesija vec postoji. */
export async function fetchProfileRules(
  config: ProfileRulesConfig,
  profileId: string,
  accessToken: string | null,
  fetchImpl: typeof fetch = fetch,
  options?: { signal?: AbortSignal; timeoutMs?: number; cache?: RequestCache },
): Promise<ProfileRulesOutcome> {
  const expected = config.expectedVersion === undefined ? BUILD_RULES_VERSION : config.expectedVersion;
  if (!config.endpoint) return { kind: 'unavailable', reason: 'nije konfigurirano' };
  if (!profileId) return { kind: 'unavailable', reason: 'prazan profileId' };

  // Timeout preko AbortControllera (obrazac link-check-client): endpoint je na kriticnom
  // putu besplatne analize pa viseci zahtjev ne smije drzati korisnika u neizvjesnosti.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const onOuterAbort = () => controller.abort();
  options?.signal?.addEventListener('abort', onOuterAbort);

  let res: Response;
  try {
    // `rv` posluzitelj ne cita: odgovor vrijedi sat vremena u HTTP cacheu, pa bi bez njega nova stranica
    // dobila pravila koja je preglednik spremio jos za prethodno izdanje.
    const rv = expected ? `&rv=${expected.slice(0, 16)}` : '';
    const url = `${config.endpoint}?v=1&profileId=${encodeURIComponent(profileId)}${rv}`;
    res = await fetchImpl(url, {
      method: 'GET',
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      signal: controller.signal,
      ...(options?.cache ? { cache: options.cache } : {}),
    });
  } catch (e) {
    return { kind: 'unavailable', reason: e instanceof Error ? e.message : 'mrezna greska' };
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener('abort', onOuterAbort);
  }

  if (res.status === 200) {
    const data = await res.json().catch(() => null);
    if (!looksLikeRecord(data, profileId)) return { kind: 'unavailable', reason: 'neocekivan oblik odgovora' };
    if (!expected || data.datasetVersion === expected) return { kind: 'ok', record: data };
    return (await publishedRulesVersion(fetchImpl)) === data.datasetVersion
      ? { kind: 'ok', record: data, rulesNewerThanTab: true }
      : { kind: 'unavailable', reason: RULES_VERSION_MISMATCH };
  }
  if (res.status === 404) return { kind: 'not_found' };
  if (res.status === 429) {
    const data = (await res.json().catch(() => ({}))) as { reason?: string };
    const reason = data.reason === 'user' || data.reason === 'ip' ? data.reason : undefined;
    return { kind: 'rate_limited', reason };
  }
  return { kind: 'unavailable', reason: `odgovor ${res.status}` };
}

/**
 * Dohvat s JEDNIM automatskim ponovnim pokusajem nakon 2 s, i to samo za
 * 'unavailable' (prolazni mrezni kvar). 404/429 se NE ponavljaju: odgovor je
 * definitivan, a retry na 429 bi trosio jos slotova. Vise od jednog retryja
 * nema (plan: retry sloj se ne gradi vise od ovoga).
 */
export async function fetchProfileRulesWithRetry(
  config: ProfileRulesConfig,
  profileId: string,
  accessToken: string | null,
  fetchImpl: typeof fetch = fetch,
  options?: { signal?: AbortSignal; timeoutMs?: number; retryDelayMs?: number; delayImpl?: (ms: number) => Promise<void> },
): Promise<ProfileRulesOutcome> {
  const first = await fetchProfileRules(config, profileId, accessToken, fetchImpl, options);
  if (first.kind !== 'unavailable' || options?.signal?.aborted) return first;
  const delay = options?.delayImpl ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  await delay(options?.retryDelayMs ?? 2000);
  if (options?.signal?.aborted) return first;
  // Odgovor krive verzije je vec u HTTP cacheu; bez `reload` bi ponovni pokusaj procitao isti.
  const again = first.reason === RULES_VERSION_MISMATCH ? { ...options, cache: 'reload' as const } : options;
  return fetchProfileRules(config, profileId, accessToken, fetchImpl, again);
}
