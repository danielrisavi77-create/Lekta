/**
 * Klijentska strana SERVER-SIDE repaira (WS-3). Placeni popravak vise ne trosi klijentski
 * src/repair/* kao put isporuke: dokument se uploada (multipart), server iza entitlementa
 * pokrene isti engine i vrati ispravljen .docx (base64). Klijent NIKAD ne odlucuje o pravu
 * pristupa ni o vrsti rada, samo prikazuje ishod.
 *
 * Ciste funkcije uz injektabilan `fetch` (testabilno bez mreze), isti obrazac kao report-client
 * i checkout. Doslovni tekst rada NE ide u `meta` (samo otisak-struktura + brojevi/enumi);
 * sam dokument putuje kao binarni 'file' dio, na plin placeni tok, uz izricitu privolu.
 */

import { isReportWorkType, type ReportWorkType } from './pricing';
import { FIXER_IDS, type FixerId } from '../repair/apply-fixers.ts';
import { requestRequiresException } from '../repair/contract/request-policy.ts';
import { TERMS_VERSION } from '../legal/terms-version';
import { CORPUS_CONSENT_VERSION } from '../legal/corpus-consent';
import { parseSourceCheck, type RepairSourceCheck } from './source-check-parse';
export { REPAIR_MAX_REFERENCES } from './repair-contract';
import { REPAIR_MAX_REFERENCES } from './repair-contract';
import { REPAIR_MAX_REQUESTS, REPAIR_META_MAX_BYTES, paramsWithinBudget } from '../repair/docx-budget.ts';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export interface RepairClientConfig {
  /** URL repair-docx Edge Functiona; prazno znaci nije konfigurirano. */
  endpoint: string;
}

/** Sanitizirani signali vrste rada (za WS-2/WS-5 enforcement): SAMO broj rijeci + enum marker. */
export interface RepairSignals {
  words: number | null;
  titleMarker?: string | null;
}

/** Jedan zahtjev za popravak: koji fixer, koje pravilo, s kojim parametrima. */
export interface RepairFixerRequest {
  fixerId: string;
  ruleId: string;
  params: Record<string, unknown>;
  /** `params` nose mentorovu iznimku; server je prihvaca samo unutar granica (param-authority.ts). */
  mentorOverride?: true;
}

/**
 * Bibliografski metapodatak jedne reference, za provjeru postojanja u hrvatskom korpusu (K3/K4).
 * SAMO naslov i godina: to je sve sto korpus treba, pa se ne salje nista suvisno. Sam dokument je
 * ionako u istom zahtjevu, pa ovo nije novo otkrivanje sadrzaja nego uz njega izdvojen podatak.
 */
export interface RepairReference {
  title: string;
  year: number | null;
}

/**
 * Gornja granica broja poslanih referenci. Server ima svoju (CORPUS_MAX_REFS), ali klijent NE smije
 * ovisiti o tome da je serverska granica ista: bez ove kape golemi popis literature napuhne meta dio.
 */

/**
 * Ishod provjere izvora u korpusu. Tip i njegov obrambeni parser sada zive u source-check-parse,
 * jer isti oblik dolazi i iz zasebne source-check funkcije (usporedni put); ovdje se re-exportaju
 * da pozivatelji repair-clienta ostanu nepromijenjeni.
 */
export type { RepairSourceCheck } from './source-check-parse';

/**
 * Meta uz upload (JSON dio multiparta). Bez doslovnog teksta rada.
 *
 * `parsedStructure` (naslov, autor, naslovi poglavlja) UKLONJEN 2026-08-17 (audit DOCX-01/02).
 * Slao se na svaki popravak, a server ga je koristio SAMO kao presence-check: otisak dokumenta
 * racuna se iz stvarnih bajtova uploadanog zipa (RE-18), pa polje nije imalo nikakvu funkciju.
 * Naslovi poglavlja su doslovan tekst rada, dakle jedini dio popravka koji je nosio sadrzaj bez
 * ijednog razloga. Uklanjanjem nestaje i privacy rizik i kontradikcija s marketinskim copyjem.
 *
 * Put punog izvjestaja (`generate-report`) i dalje ga salje i ondje JEST potreban: ondje se
 * otisak racuna IZ njega (`computeFingerprint(body.parsedStructure)`), ne iz datoteke.
 */

export interface RepairConfirmationReceipt {
  requestIndex: number;
  confirmationText: string;
  confirmedAt: string;
}

export function localRepairRequestRequiresConfirmation(fixerId: string): boolean {
  if (!(FIXER_IDS as readonly string[]).includes(fixerId)) return false;
  return requestRequiresException(fixerId as FixerId);
}

export interface LocalRepairLaunchV1 {
  version: 1;
  jobId: string;
  claimToken: string;
  expiresAt: string;
}

const LOCAL_REPAIR_JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LOCAL_REPAIR_CLAIM_TOKEN = /^[A-Za-z0-9_-]{43}$/;

function parseLocalRepairLaunch(value: unknown, expectedJobId: unknown): LocalRepairLaunchV1 | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (Object.keys(candidate).sort().join(',') !== 'claimToken,expiresAt,jobId,version') return null;
  if (candidate.version !== 1
    || typeof candidate.jobId !== 'string'
    || !LOCAL_REPAIR_JOB_ID.test(candidate.jobId)
    || candidate.jobId !== expectedJobId
    || typeof candidate.claimToken !== 'string'
    || !LOCAL_REPAIR_CLAIM_TOKEN.test(candidate.claimToken)
    || typeof candidate.expiresAt !== 'string'
    || !Number.isFinite(Date.parse(candidate.expiresAt))) return null;
  return {
    version: 1,
    jobId: candidate.jobId,
    claimToken: candidate.claimToken,
    expiresAt: candidate.expiresAt,
  };
}
export interface RepairMeta {
  workType: ReportWorkType;
  signals: RepairSignals;
  requests: RepairFixerRequest[];
  profileStatus?: string | null;
  profileRef?: string | null;
  fileName?: string | null;
  /** Korisnik je svjesno potvrdio kupnju/popravak nizeg tiera (preskace tier_mismatch). */
  confirmedMismatch?: boolean;
  /** WS-6.3: verzija uvjeta/privatnosti na koju je korisnik pristao pri uploadu (server je trajno biljezi). */
  consentVersion: string;
  /** K4: naslovi literature za provjeru postojanja u korpusu. Izostane kad ih nema. */
  references?: RepairReference[];
  /**
   * Klijent sam zove source-check USPOREDNO, pa server istu provjeru NE smije odraditi jos jednom
   * (dvostruk trosak baze bez ijedne koristi) niti drzati odgovor dok ona traje.
   *
   * Zastavica postoji zbog redoslijeda deploya: server se objavljuje prije klijenta, pa stariji
   * klijent (bez zastavice) mora i dalje dobiti sourceCheck u odgovoru popravka. Kad svi klijenti
   * budu novi, grana na serveru moze nestati.
   */
  sourceCheckSeparate?: boolean;
  /**
   * Kanal A: ZASEBNA, neobavezna privola da se pseudonimizirana kopija dokumenta zadrzi za mjerenje popravka.
   * Nosi verziju teksta koji je korisnik vidio; server pohranu prihvaca samo za tekucu verziju i nikad zbog nje ne
   * odbija popravak. Izostaje kad kucica nije ponudjena ili nije oznacena: nema polja, nema pohrane.
   */
  corpusConsent?: { version: string };
  confirmations?: RepairConfirmationReceipt[];
}

export interface RepairChange { ruleId: string; beforeLabel: string; afterLabel: string }

export type RepairOutcome =
  // storagePending: pohrana ("Moji popravci") se dovrsava u pozadini nakon odgovora, pa jobId JEST
  // dodijeljen, ali posao jos ne mora biti vidljiv. Sucelje tada ne smije tvrditi da je spremljeno.
  // T69: skippedActions (namjerno nije provedeno) i removedPackageParts (namjerno uklonjeni dijelovi
  // paketa) izostaju kad ih server ne posalje ili su prazni.
  | { kind: 'ok'; docxBytes: Uint8Array; fileName: string; changelog: RepairChange[]; skipped: string[]; skippedReasons?: Record<string, string>; skippedActions?: Record<string, string[]>; removedPackageParts?: string[]; unknownFixers: string[]; slotId?: string; jobId?: string | null; storagePending: boolean; sourceCheck: RepairSourceCheck | null; localRepair: LocalRepairLaunchV1 | null }
  | { kind: 'tier_mismatch'; suggestedWorkType: string }
  | { kind: 'stale_profile_rule'; message: string }
  | { kind: 'paywall'; workType: ReportWorkType }
  // RE-33: reason razlikuje placeni dnevni strop od besplatne kvote (po korisniku ili po IP-u),
  // da poruka ne tvrdi "besplatnih" i kad je posrijedi placeni mod ili dijeljeni IP koji korisnik
  // osobno nije potrosio. Odsutan (stari server bez K-oznake) -> generic fallback tekst.
  // T84 RD-2: 'attempts_daily' je strop pokusaja BEZ izmjena (dokument vec uskladjen ili isporuka
  // odbijena); besplatna kvota tada NIJE potrosena, pa poruka to mora reci.
  | { kind: 'rate_limited'; reason?: 'free_user' | 'free_ip' | 'free_total' | 'paid_daily' | 'attempts_daily' | 'recheck_slot' }
  | { kind: 'unauthorized' }
  | { kind: 'too_large' }
  | { kind: 'no_live_fixers' }
  /**
   * Zahtjev (recept, ne dokument) premasuje granicu popravka. Klijent ga odbija PRIJE slanja, a isti
   * ishod daje i serverski 400/413 s razlogom granice. Nista nije poslano ni potroseno; `ruleId`
   * imenuje stavku koja je prevelika kad je poznata.
   */
  | { kind: 'request_too_large'; ruleId: string | null; message: string }
  /** Popravak NIJE isporucen jer bi izlazni paket bio neispravan (vrata integriteta u
   *  applyFixers). Izvorni dokument je netaknut i nista nije naplaceno. Mora se razlikovati od
   *  'ok' s praznim changelogom ("nema se sto popraviti"), inace UI tvrdi neistinu. */
  | { kind: 'integrity_failed'; part: string; problem: string; preexisting: boolean }
  | { kind: 'invalid_docx' }
  /**
   * `code` (T87): 503 iz repair-docx nosi razlog. `disabled` = kill switch REPAIR_DISABLED (ponovni pokusaj ne
   * pomaze), `busy` = popunjen gate (pokusaj za minutu). Oba nastaju PRIJE ikakve obrade i naplate.
   */
  | { kind: 'error'; status?: number; code?: 'disabled' | 'busy' | 'unavailable'; message: string };

/** base64 -> Uint8Array (cisto, bez Node Buffera; `atob` je globalan u pregledniku/Deno/vitest). */
import {
  decodeRepairFrame,
  REPAIR_BINARY_CONTENT_TYPE,
  REPAIR_BINARY_REQUEST_HEADER,
  REPAIR_BINARY_REQUEST_VALUE,
} from './repair-framing';

export function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Sastavi sanitizirani meta objekt. `signals.words` je profilni officialWords (ili sirovi broj
 * rijeci), `titleMarker` je detektirani naslovnicki marker. Nikad ne ukljucuje doslovni tekst.
 */
export function buildRepairMeta(input: {
  workType: string;
  requests: RepairFixerRequest[];
  words?: number | null;
  titleMarker?: string | null;
  profileStatus?: string | null;
  profileRef?: string | null;
  fileName?: string | null;
  confirmedMismatch?: boolean;
  references?: RepairReference[] | null;
  /** Pozivatelj sam zove source-check usporedno; server tada preskace provjeru izvora. */
  sourceCheckSeparate?: boolean;
  /** Kanal A: korisnik je oznacio zasebnu privolu za prilog korpusu. */
  corpusConsent?: boolean;
  confirmations?: RepairConfirmationReceipt[];
}): RepairMeta {
  const workType: ReportWorkType = isReportWorkType(input.workType) ? input.workType : 'zavrsni';
  const meta: RepairMeta = {
    workType,
    signals: { words: typeof input.words === 'number' ? input.words : null, titleMarker: input.titleMarker ?? null },
    requests: input.requests,
    // Upload se u app.ts dogadja tek nakon izricite privole (consent checkbox), pa meta uvijek
    // nosi verziju uvjeta koju je korisnik u tom trenutku vidio; server je zabiljezi uz posao.
    consentVersion: TERMS_VERSION,
  };
  if (input.profileStatus != null) meta.profileStatus = input.profileStatus;
  if (input.profileRef != null) meta.profileRef = input.profileRef;
  if (input.fileName != null) meta.fileName = input.fileName;
  if (input.confirmedMismatch) meta.confirmedMismatch = true;
  if (input.sourceCheckSeparate) meta.sourceCheckSeparate = true;
  if (input.corpusConsent === true) meta.corpusConsent = { version: CORPUS_CONSENT_VERSION };
  if (input.confirmations?.length) {
    meta.confirmations = input.confirmations.map((confirmation) => ({ ...confirmation }));
  }
  // Reference bez naslova nemaju sto traziti u korpusu (kljuc je naslov), pa ispadaju ovdje umjesto
  // da putuju na server i tamo se tiho odbace. Prazan popis se izostavlja: nema polja, nema provjere.
  // Kad provjeru vodi zaseban poziv, popis literature se uz dokument NE salje uopce: server ga tada
  // ne koristi ni za sto, a najmanji ispravan skup podataka je i najbolji.
  if (!input.sourceCheckSeparate) {
    const refs = (input.references || [])
      .filter((r) => r && typeof r.title === 'string' && r.title.trim().length > 0)
      .slice(0, REPAIR_MAX_REFERENCES)
      .map((r) => ({ title: r.title.trim(), year: typeof r.year === 'number' && Number.isFinite(r.year) ? r.year : null }));
    if (refs.length) meta.references = refs;
  }
  return meta;
}

/**
 * Uploadaj dokument + meta na repair-docx i mapiraj HTTP odgovor u ishod. Ne postavlja
 * `content-type` rucno: FormData sam postavi multipart boundary. Bacanje mreze -> {kind:'error'}.
 */

/**
 * Sastavi uspjesan ishod iz METAPODATAKA i bajtova dokumenta.
 *
 * Dijeljeno izmedju binarnog i JSON oblika odgovora (audit DOCX-05). Da svaki oblik ima svoju
 * kopiju ove logike, dva puta bi trebalo popraviti svaki buduci propust (npr. `unknownFixers`,
 * koji je i nastao kao "podatak koji server salje a klijent ne cita"). Ovako je razlika izmedju
 * oblika iskljucivo u tome KAKO su bajtovi stigli.
 */
function parseSkippedReasons(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [ruleId, reason] of Object.entries(value as Record<string, unknown>)) {
    if (typeof reason === 'string' && reason.length <= 80) out[ruleId] = reason;
  }
  return Object.keys(out).length ? out : undefined;
}

/** T69: ruleId -> napomene; obrambeno, jer odgovor je ulaz izvana i ide u izvjestaj. */
function parseSkippedActions(value: unknown): Record<string, string[]> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [ruleId, notes] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(notes)) continue;
    const clean = notes.filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length <= 200).slice(0, 20);
    if (clean.length) out[ruleId] = clean;
  }
  return Object.keys(out).length ? out : undefined;
}

/** T69: putanje namjerno uklonjenih dijelova paketa (npr. `word/comments.xml`). */
function parseRemovedPackageParts(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const clean = value.filter((p): p is string => typeof p === 'string' && p.length > 0 && p.length <= 200).slice(0, 100);
  return clean.length ? clean : undefined;
}

function okFromMeta(meta: Record<string, unknown>, docxBytes: Uint8Array): RepairOutcome {
  const m = meta as {
    fileName?: string; changelog?: RepairChange[]; skipped?: string[]; skippedReasons?: unknown; unknownFixers?: unknown[];
    skippedActions?: unknown; removedPackageParts?: unknown;
    slotId?: string; jobId?: string | null; storagePending?: boolean; sourceCheck?: unknown; localRepair?: unknown;
  };
  const skippedReasons = parseSkippedReasons(m.skippedReasons);
  const skippedActions = parseSkippedActions(m.skippedActions);
  const removedPackageParts = parseRemovedPackageParts(m.removedPackageParts);
  return {
    kind: 'ok',
    docxBytes,
    fileName: m.fileName || 'rad-popravljeno.docx',
    changelog: Array.isArray(m.changelog) ? m.changelog : [],
    skipped: Array.isArray(m.skipped) ? m.skipped : [],
    ...(skippedReasons ? { skippedReasons } : {}),
    ...(skippedActions ? { skippedActions } : {}),
    ...(removedPackageParts ? { removedPackageParts } : {}),
    // Stavke koje server nije prepoznao kao zive (audit DOCX-13). Prije su se tiho gubile, pa je
    // korisnik dobivao dokument uvjeren da su primijenjene.
    unknownFixers: Array.isArray(m.unknownFixers) ? m.unknownFixers.map(String) : [],
    slotId: m.slotId,
    jobId: m.jobId ?? null,
    // Stari server ne salje polje: tamo je pohrana bila gotova prije odgovora, pa false znaci
    // "ishod je vec poznat", sto je za taj server tocno.
    storagePending: m.storagePending === true,
    sourceCheck: parseSourceCheck(m.sourceCheck),
    localRepair: parseLocalRepairLaunch(m.localRepair, m.jobId),
  };
}

/** Zasto zahtjev ne prolazi granice popravka (null kad prolazi). */
export type RepairRequestBudgetProblem =
  | { kind: 'params'; fixerId: string; ruleId: string; reason: 'params-too-large' | 'params-array-too-long' }
  | { kind: 'count'; count: number }
  | { kind: 'meta'; bytes: number };

/**
 * Iste granice koje provjerava repair-docx (docx-budget.ts), izracunate nad meta koji bi se poslao.
 * Bez ovoga korisnik potvrdi privolu, cijeli se dokument prenese, i tek server vrati 400 ili 413.
 */
export function repairRequestBudgetProblem(meta: RepairMeta): RepairRequestBudgetProblem | null {
  // Meta bez niza zahtjeva nije problem granice: takav oblik odbija posluzitelj svojom porukom,
  // a predprovjera ne smije pasti prije slanja (T87 salje meta bez requests).
  const requests = Array.isArray(meta.requests) ? meta.requests : [];
  if (requests.length > REPAIR_MAX_REQUESTS) return { kind: 'count', count: requests.length };
  for (const r of requests) {
    const budget = paramsWithinBudget(r.params ?? {}, r.fixerId);
    if (!budget.ok) return { kind: 'params', fixerId: r.fixerId, ruleId: r.ruleId, reason: budget.reason };
  }
  const bytes = new TextEncoder().encode(JSON.stringify(meta)).byteLength;
  if (bytes > REPAIR_META_MAX_BYTES) return { kind: 'meta', bytes };
  return null;
}

const TYPOGRAPHY_FIXER = 'croatian-typography-fixer';

/** Razumljiva poruka za prekoracenje granice zahtjeva (hrvatski, bez internih naziva). */
export function requestTooLargeOutcome(problem: RepairRequestBudgetProblem, sent = false): RepairOutcome {
  // Kad je server odbio, dokument JEST poslan; potroseno nije nista jer je odbijen prije rada.
  const tail = sent ? 'Ništa nije potrošeno.' : 'Dokument nije poslan i ništa nije potrošeno.';
  if (problem.kind === 'params') {
    const what = problem.fixerId === TYPOGRAPHY_FIXER
      ? 'Odabrano je previše tipografskih zahvata za jedan popravak.'
      : problem.fixerId === 'link-doi-fixer'
        ? 'Odabrano je previše zahvata u poveznicama i DOI oznakama za jedan popravak.'
        : 'Jedna od odabranih stavki traži prevelik zahvat za jedan popravak.';
    return { kind: 'request_too_large', ruleId: problem.ruleId, message: `${what} Odznači dio tih zahvata (ostatak možeš ispraviti ručno ili u drugom popravku) pa pokušaj ponovno. ${tail}` };
  }
  if (problem.kind === 'count') {
    return { kind: 'request_too_large', ruleId: null, message: `Odabrano je ${problem.count} stavki, a jedan popravak može primiti najviše ${REPAIR_MAX_REQUESTS}. Odznači dio stavki pa pokušaj ponovno. ${tail}` };
  }
  return { kind: 'request_too_large', ruleId: null, message: `Odabrani popravci zajedno su preveliki za jedan zahtjev. Odznači dio tipografskih zahvata pa pokušaj ponovno. ${tail}` };
}

export async function uploadRepair(
  config: RepairClientConfig,
  accessToken: string,
  fileBytes: Uint8Array,
  meta: RepairMeta,
  fetchImpl: typeof fetch = fetch,
  options?: { signal?: AbortSignal },
): Promise<RepairOutcome> {
  if (!config.endpoint) return { kind: 'error', message: 'repairEndpoint nije konfiguriran' };
  // Granice zahtjeva PRIJE slanja: isti izracun kao na serveru, pa se prevelik recept ne salje uzalud.
  const budgetProblem = repairRequestBudgetProblem(meta);
  if (budgetProblem) return requestTooLargeOutcome(budgetProblem);

  const form = new FormData();
  const blob = new Blob([fileBytes as Uint8Array<ArrayBuffer>], { type: DOCX_MIME });
  form.append('file', blob, meta.fileName || 'rad.docx');
  form.append('meta', JSON.stringify(meta));

  let res: Response;
  try {
    res = await fetchImpl(config.endpoint, {
      method: 'POST',
      headers: {
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        // Trazi binarni oblik odgovora (audit DOCX-05): metapodaci + sirovi bajtovi umjesto
        // base64 u JSON-u. Stariji server ovo zaglavlje ignorira i vrati zatecen JSON, pa
        // klijent mora znati oba oblika (grana ispod).
        [REPAIR_BINARY_REQUEST_HEADER]: REPAIR_BINARY_REQUEST_VALUE,
      },
      body: form,
      ...(options?.signal ? { signal: options.signal } : {}),
    });
  } catch (e) {
    // Prekid (istekao rok ili korisnik) nije "mrezna greska": generickom porukom bi izgledao kao
    // kvar posluzitelja, pa dobiva vlastiti tekst koji kaze sto se stvarno dogodilo.
    if (e instanceof Error && e.name === 'AbortError') {
      return { kind: 'error', message: 'Popravak je prekinut jer je predugo trajao. Provjeri vezu i pokušaj ponovno.' };
    }
    return { kind: 'error', message: e instanceof Error ? e.message : 'mrezna greska' };
  }

  if (res.status === 200) {
    /**
     * DVA OBLIKA ODGOVORA (audit DOCX-05).
     *
     * Novi server vraca okvir (metapodaci + sirovi bajtovi), cime u memoriji nestaju base64 string
     * i njegova kopija u JSON-u. Stariji server, ili onaj kojem zaglavlje nije stiglo, vraca
     * zatecen JSON s `docxBase64`.
     *
     * Klijent mora znati oba: deploy nije atomaran, pa se u prijelazu nova stranica moze naci
     * pred starim serverom i obrnuto. Razlikuju se po Content-Typeu, ne po sadrzaju, da se ne
     * pokusava parsirati binarno tijelo kao tekst.
     */
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes(REPAIR_BINARY_CONTENT_TYPE)) {
      try {
        const body = new Uint8Array(await res.arrayBuffer());
        const frame = decodeRepairFrame<Record<string, unknown>>(body);
        return okFromMeta(frame.meta, frame.docxBytes);
      } catch (e) {
        return { kind: 'error', status: 200, message: e instanceof Error ? e.message : 'neispravan binarni odgovor' };
      }
    }

    const data = (await res.json().catch(() => ({}))) as {
      docxBase64?: string; fileName?: string; changelog?: RepairChange[]; skipped?: string[]; skippedReasons?: unknown; unknownFixers?: string[]; slotId?: string; jobId?: string | null;
      storagePending?: boolean; sourceCheck?: unknown; localRepair?: unknown;
      error?: string; integrityFailure?: { part?: unknown; problem?: unknown; preexisting?: unknown };
    };
    if (data.error === 'integrity_failed') {
      const f = data.integrityFailure;
      return { kind: 'integrity_failed', part: String(f?.part ?? 'nepoznat dio'), problem: String(f?.problem ?? 'neispravan izlazni paket'), preexisting: f?.preexisting === true };
    }
    if (!data.docxBase64) return { kind: 'error', status: 200, message: 'nedostaje docxBase64' };
    return okFromMeta(data as Record<string, unknown>, decodeBase64(data.docxBase64));
  }
  if (res.status === 409 || res.status === 422) {
    const data = (await res.json().catch(() => null)) as {
      error?: string; reason?: string; suggestedWorkType?: unknown; workType?: unknown;
    } | null;
    // Podržava i raniji odgovor 409. Klijent i Edge funkcija mogu se obnoviti u različito vrijeme.
    if (data?.error === 'stale_profile_rule' || (data?.error === 'no_live_fixers' && data.reason === 'stale_profile_rule')) {
      return { kind: 'stale_profile_rule', message: 'Pravila profila su se promijenila. Osvježi stranicu i ponovi analizu dokumenta prije popravka.' };
    }
    if (res.status === 422) {
      return data?.error === 'no_live_fixers' ? { kind: 'no_live_fixers' } : { kind: 'invalid_docx' };
    }
    const suggested = data?.suggestedWorkType || data?.workType;
    if (data?.error === 'tier_mismatch' && isReportWorkType(suggested)) {
      return { kind: 'tier_mismatch', suggestedWorkType: suggested };
    }
    return { kind: 'error', status: 409, message: 'Odabir popravka nije potvrđen. Osvježi stranicu i ponovi analizu.' };
  }
  if (res.status === 402) {
    const data = (await res.json().catch(() => ({}))) as { workType?: string };
    const wt = data.workType && isReportWorkType(data.workType) ? data.workType : meta.workType;
    return { kind: 'paywall', workType: wt };
  }
  if (res.status === 429) {
    const data = (await res.json().catch(() => ({}))) as { reason?: string };
    const reason = data.reason === 'free_user' || data.reason === 'free_ip' || data.reason === 'free_total' || data.reason === 'paid_daily' || data.reason === 'attempts_daily' || data.reason === 'recheck_slot' ? data.reason : undefined;
    return { kind: 'rate_limited', reason };
  }
  if (res.status === 401) return { kind: 'unauthorized' };
  if (res.status === 413) {
    // 413 s razlogom `meta_too_large` govori o RECEPTU, ne o dokumentu: poruka "dokument je prevelik"
    // bi korisnika poslala smanjivati slike koje nisu problem.
    const data = (await res.json().catch(() => ({}))) as { reason?: string };
    if (data?.reason === 'meta_too_large') return requestTooLargeOutcome({ kind: 'meta', bytes: 0 }, true);
    return { kind: 'too_large' };
  }
  if (res.status === 415) return { kind: 'invalid_docx' };
  if (res.status === 400) {
    // WS-6.3: server odbija upload bez privole na TEKUCE uvjete (consent_required). U praksi rijetko
    // (klijent zigose tekuci TERMS_VERSION); dogodi se ako su uvjeti bumpani, a stranica nije osvjezena.
    const data = (await res.json().catch(() => ({}))) as { error?: string; reason?: string; fixerId?: string };
    if (data?.error === 'consent_required') {
      return { kind: 'error', status: 400, message: 'Uvjeti su azurirani. Osvjezi stranicu i ponovno potvrdi privolu prije popravka.' };
    }
    // Granica stavke (docx-budget.paramsWithinBudget) na serveru: ista poruka kao provjera prije slanja.
    if (data?.reason === 'params-too-large' || data?.reason === 'params-array-too-long') {
      const fixerId = typeof data.fixerId === 'string' ? data.fixerId : '';
      const ruleId = meta.requests.find((r) => r.fixerId === fixerId)?.ruleId ?? fixerId;
      return requestTooLargeOutcome({ kind: 'params', fixerId, ruleId, reason: data.reason }, true);
    }
    return { kind: 'error', status: 400, message: 'neispravan zahtjev' };
  }
  if (res.status === 503) {
    // T87: do tada je i kill switch padao na "neocekivani odgovor 503" uz gumb za ponovni pokusaj koji ne
    // moze uspjeti. Razlog iz tijela odvaja trajno iskljucenje od privremene guzve.
    const data = await res.json().catch(() => ({}));
    if (data?.error === 'disabled') {
      return { kind: 'error', status: 503, code: 'disabled', message: 'Automatski popravak je trenutačno isključen.' };
    }
    if (data?.error === 'busy') {
      return { kind: 'error', status: 503, code: 'busy', message: 'Poslužitelj je trenutačno zauzet drugim popravcima.' };
    }
    // Server je odbio prije citanja dokumenta jer granice ili slot nije mogao procitati (npr. ukupna
    // dnevna granica besplatnih popravaka). Stanje je privremeno, pa je ponovni pokusaj u redu.
    if (data?.error === 'unavailable') {
      return { kind: 'error', status: 503, code: 'unavailable', message: 'Automatski popravak privremeno nije dostupan. Popravak nije pokrenut, a tvoj dokument nije mijenjan ni izgubljen. Pokušaj ponovno za nekoliko minuta; analiza i dalje radi.' };
    }
  }
  return { kind: 'error', status: res.status, message: `neocekivani odgovor ${res.status}` };
}

/**
 * Istinit tekst o pohrani nakon uspjesnog popravka na serveru (HTML, bez korisnickog sadrzaja).
 *
 * Pohrana je fail-open: server vraca 200 s `jobId: null` i kad Storage ili baza zakazu. Kad je
 * popravak potrosio ili obnovio placeni slot (`slotId` postoji), korisnik mora znati da ponovni
 * popravak ISTOG rada nije novi trosak (audit naplate M4), inace preuzimanje izgleda kao jedina
 * prilika za placeni rezultat. Odgovor repair-docx ne nosi datum isteka slota, pa tekst ne
 * navodi datum nego prozor paketa.
 */
export function repairStorageNoteHtml(out: { storagePending: boolean; jobId?: string | null; slotId?: string | null }): string {
  if (out.storagePending) {
    return `<p>Kopija se sprema u <strong>Moji popravci</strong> (bit će ondje za koji trenutak). Preuzmi datoteku odmah, to je primjerak koji sigurno imaš.</p>`;
  }
  if (out.jobId) return `<p>Datoteka je spremljena u <strong>Moji popravci</strong>, možeš je preuzeti i kasnije.</p>`;
  if (out.slotId) {
    return `<p><strong>Popravak nije spremljen u Moji popravci</strong> (privremena greška na serveru). Preuzmi sada; ponovni popravak istog rada je besplatan dok traje prozor ponovnih provjera tvog paketa.</p>`;
  }
  return `<p><strong>Popravak nije spremljen u Moji popravci</strong> (privremena greška na serveru). Preuzmi datoteku i sačuvaj je, ovdje je više neće biti.</p>`;
}
