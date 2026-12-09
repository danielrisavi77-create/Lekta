/**
 * IZVORI I DATUM U ODJELJKU "Pravila i granice ove provjere".
 *
 * Izdvojeno iz `app.ts` (ratchet u `tests/ui-module-budget.test.ts`) i ispravljeno u dva kvara koja
 * je pokazao audit besplatne analize:
 *
 * 1. DATUM. `documentDate` je u dijelu profila slobodan tekst ("Opce upute (studeni 2015.); Odluka
 *    o rokovima ... (22. 10. 2026.)"), a `new Date(`${tekst}T12:00:00`)` je na njemu davao
 *    "Invalid Date". Datum se parsira samo kad je ISO `GGGG-MM-DD`; inace se pada na `verifiedAt`,
 *    a kad ni on nije ISO, datum se ne piše. Slobodan tekst se NE prikazuje: opisuje vise
 *    dokumenata odjednom i uz jedan izvor bi tvrdio krivu stvar.
 *
 * 2. IZVOR. Prije je uz rezultat stajao PRVI profilni izvor s URL-om. Za FPZG politologiju to je
 *    bila odluka o rokovima obrana, a ne uputa o oblikovanju iz koje dolaze bodovana pravila.
 *    Sada se izvor bira iz pravila koja su STVARNO bodovana u ovom rezultatu (provjera s
 *    `max > 0`) i za koja preglednik ima razrijesen izvor (`source` na repair unosu ili dokazu).
 *    Preglednik ne dobiva `ruleEntries` profila, pa se izbor ne moze potvrditi za svako pravilo:
 *    kad nijedan bodovani nalaz nema razrijesen izvor, prikazuje se POPIS profilnih izvora uz
 *    izricitu napomenu da veza izvor-pravilo nije utvrdjena, umjesto jednog lazno istaknutog.
 */
import type { Check } from '../scoring/checks';
import { RULE_BRIDGE_BY_REGISTRY_ID, stableCheckId } from '../integration/finding-identity';

export interface TrustSource {
  readonly title: string;
  readonly url: string;
}

/** Podskup `RuleEntry` / `ServedEvidenceEntry` koji ovaj modul cita. */
export interface TrustEntry {
  readonly checkId?: string | null;
  readonly status?: unknown;
  readonly source?: { readonly title?: unknown; readonly url?: unknown } | null;
}

const ISO_DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `22. 10. 2026.` za valjan ISO datum; prazno za sve drugo (slobodan tekst, nevaljan dan). */
export function isoDatumHr(value: unknown): string {
  if (typeof value !== 'string') return '';
  const m = ISO_DATUM.exec(value);
  if (!m) return '';
  const [, g, mj, d] = m;
  const t = new Date(Date.UTC(Number(g), Number(mj) - 1, Number(d)));
  if (t.getUTCFullYear() !== Number(g) || t.getUTCMonth() !== Number(mj) - 1 || t.getUTCDate() !== Number(d)) return '';
  return `${Number(d)}. ${Number(mj)}. ${g}.`;
}

/** Datum uz izvor: ISO `documentDate`, inace ISO `verifiedAt`, inace prazno (nikad slobodan tekst). */
export function datumIzvora(documentDate: unknown, verifiedAt: unknown): string {
  return isoDatumHr(documentDate) || isoDatumHr(verifiedAt);
}

/**
 * Redak o datumu. `izvor od` kad je `documentDate` ISO; inace `verifiedAt`, a "provjereno" samo
 * za potvrdjen profil (ostali statusi nisu provjera izvora, pa je to "pregledano").
 */
export function trustDateLine(documentDate: unknown, verifiedAt: unknown, verified: boolean): string {
  const dokument = isoDatumHr(documentDate);
  if (dokument) return `izvor od ${dokument}`;
  const pregled = isoDatumHr(verifiedAt);
  if (pregled) return `${verified ? 'provjereno' : 'pregledano'} ${pregled}`;
  return '';
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Izvori uz BODOVANA pravila ovog rezultata. Provjera je bodovana kad ima `max > 0`; spaja se na
 * unos preko istog identiteta provjere kao dokazna lupa (`stableCheckId` + most registra).
 * Repair unos ide samo kad je `verified`; dokaz nema status pa vrijedi kao i u dokaznoj lupi.
 */
export function scoredRuleSources(checks: readonly Check[] | undefined, entries: readonly TrustEntry[]): TrustSource[] {
  const ids = new Set<string>();
  for (const check of Array.isArray(checks) ? checks : []) {
    if (!(Number(check?.max) > 0)) continue;
    ids.add(stableCheckId(check.category, check.title));
    for (const via of RULE_BRIDGE_BY_REGISTRY_ID[String(check.id ?? '')] ?? []) ids.add(via);
  }
  const out: TrustSource[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry || !entry.checkId || !ids.has(entry.checkId)) continue;
    if (entry.status !== undefined && entry.status !== 'verified') continue;
    const title = text(entry.source?.title);
    const url = text(entry.source?.url);
    if (!title || !url || seen.has(url)) continue;
    seen.add(url);
    out.push({ title, url });
  }
  return out;
}

export interface TrustSourcesInput {
  readonly checks?: readonly Check[];
  readonly entries: readonly TrustEntry[];
  readonly profileSources?: ReadonlyArray<{ readonly title?: unknown; readonly url?: unknown }>;
  readonly documentDate?: unknown;
  readonly verifiedAt?: unknown;
  readonly verified: boolean;
}

/** HTML odlomka o izvorima. `esc` i `href` su iz `app.ts` (escapeHtml, safeHref). */
export function trustSourcesHtml(
  input: TrustSourcesInput,
  esc: (v: string) => string,
  href: (v: string) => string,
): string {
  const scored = scoredRuleSources(input.checks, input.entries);
  const profil: TrustSource[] = (input.profileSources ?? [])
    .map((s) => ({ title: text(s?.title), url: text(s?.url) }))
    .filter((s) => s.title && s.url);
  const popis = scored.length ? scored : profil;
  if (!popis.length) return '<p>Za ovaj profil nije povezan pojedinačni službeni izvor.</p>';
  const datum = trustDateLine(input.documentDate, input.verifiedAt, input.verified);
  const stavke = popis
    .map((s) => `<li><a href="${esc(href(s.url))}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`)
    .join('');
  const naslov = scored.length
    ? 'Izvori uz bodovana pravila:'
    : 'Izvori profila (nije utvrđeno koji izvor stoji uz koje pravilo):';
  const datumRedak = datum ? `<p>${esc(datum.charAt(0).toUpperCase() + datum.slice(1))}.</p>` : '';
  return `<p><strong>${naslov}</strong></p><ul class="result-trust__sources">${stavke}</ul>${datumRedak}`;
}

/**
 * Redak "Provjereno prema" u izvozu izvjestaja (`buildStandaloneReport`). Isti izbor izvora i isti
 * datum kao u odjeljku "Pravila i granice": izvori uz bodovana pravila, inace popis profilnih
 * izvora (ne samo prvi), a datum je ISO `documentDate`, inace ISO `verifiedAt`, inace izostavljen.
 * Prazan niz znakova kad profil nema nijedan izvor s URL-om.
 */
export function reportSourceLine(
  input: TrustSourcesInput,
  esc: (v: string) => string,
  href: (v: string) => string,
): string {
  const scored = scoredRuleSources(input.checks, input.entries);
  const profil: TrustSource[] = (input.profileSources ?? [])
    .map((s) => ({ title: text(s?.title), url: text(s?.url) }))
    .filter((s) => s.title && s.url);
  const popis = scored.length ? scored : profil;
  if (!popis.length) return '';
  const veze = popis.map((s) => `<a href="${esc(href(s.url))}">${esc(s.title)}</a>`).join(', ');
  const datum = datumIzvora(input.documentDate, input.verifiedAt);
  const napomena = scored.length ? '' : ' (nije utvrđeno koji izvor stoji uz koje pravilo)';
  return `<p class="muted"><strong>Provjereno prema:</strong> ${veze}${napomena}${datum ? ` (${esc(datum)})` : ''}</p>`;
}
