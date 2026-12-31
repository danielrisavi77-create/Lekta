import type { Check, Issue } from '../scoring/checks';
import { scopeForCheckId } from '../scoring/finding-scope-map';
import type { Fixability, TriageFinding, TriageModel } from '../analysis/triage';
import { razinaNalaza } from './results/finding-level';
import { resultReadiness } from './result-readiness';
import { collectFootnoteAnchors, collectIssueAnchors } from '../preview/preview-anchors';
import { safeHref } from '../utils/helpers';
import { publicSourceUrl } from '../shared/source-url.mjs';
import { TOC_FIELD_LIVE, tocFieldAnchor } from './toc-offer';
import { suggestTool, type ToolSuggestion } from './tool-suggestions';

export type FindingSeverity = 'error' | 'warning' | 'info';
export type FindingStatus = 'open' | 'confirmed' | 'ignored';
export type FindingKind = 'document' | 'limitation';

export type FindingScope =
  /** `others`: koliko jos odlomaka u pregledu nosi isti nalaz (izostaje kad je samo jedan).
   * `outside`: mjesto se zna, ali ga pregled ne crta (skraceni pregled), pa nema skoka. */
  | { kind: 'anchor'; paragraphIndex: number; footnoteId?: number; others?: number; outside?: true }
  /** Znamo PODRUCJE (naslovnica, sadrzaj, literatura) ali ne odlomak: izmedju sidra i neznanja. */
  | { kind: 'region'; label: string }
  | { kind: 'document' }
  | { kind: 'unavailable'; reason: string };

export interface FindingSource {
  title: string;
  url: string;
  date?: string;
  /** false znaci da je izvor kontekst profila, ne dokaz veze s pojedinim pravilom. */
  exact: boolean;
}

export interface FindingSessionState {
  status: FindingStatus;
  ignoredReason?: string;
}

export interface FindingViewModel {
  id: string;
  /** Identitet provjere iz koje je nalaz nastao; `id` nalaza nosi naslov, pa se mijenja s tekstom. */
  checkId?: string;
  originalIndex: number;
  category: string;
  severity: FindingSeverity;
  /** Je li riječ o odstupanju dokumenta ili o granici automatske provjere. */
  kind: FindingKind;
  title: string;
  explanation: string;
  measured?: string;
  expected?: string;
  source?: FindingSource;
  scope: FindingScope;
  fixability: Fixability;
  autoRepairable: boolean;
  /** Naslov(i) (issue.title i uparen check.title) po kojima se ovaj nalaz korelira s TOCNO onom
   * stavkom u repair panelu koja popravlja bas njega (RESULT-03), vidi repair-items.pickTargetItem. */
  matchKeys: string[];
  /** Konkretan besplatni Lekta alat koji rjesava bas ovaj nalaz (naslovnica/izjava/literatura/
   * kartice/citat), kad prepoznat iz naslova/detalja/kategorije. Vidi tool-suggestions.ts. */
  tool?: ToolSuggestion;
  status: FindingStatus;
  ignoredReason?: string;
  priorityRank: number;
  /** Pravila profila su provjerena. Bez podatka "Blokira predaju" se ne tvrdi. */
  authoritative?: boolean;
}

/**
 * Ove poruke nastaju iz profila ili mogućnosti alata, ne iz sadržaja učitanog
 * rada. Držimo ih vidljivima, ali ih ne brojimo kao problem dokumenta.
 */
function findingKind(issue: Issue): FindingKind {
  const title = String(issue.title || '');
  const where = String(issue.where || '');
  if (
    /^Profil /i.test(title)
    || /^Ručna završna provjera/i.test(title)
    || /^Odabrani citatni stil nije u potpunosti automatiziran/i.test(title)
    || /^Metodološku varijantu nije moguće pouzdano prepoznati/i.test(title)
    || /^(Odabrani profil|Terenska verifikacija|Citatni profil|Profil provjere|Službene upute)$/i.test(where)
  ) return 'limitation';
  return 'document';
}

export interface FindingResultInput {
  issues?: Issue[];
  checks?: Check[];
  /** Ono sto pregled stvarno crta; bez mjesta u njemu nema kontrole za skok. */
  preview?: { paragraphs?: Array<{ index?: unknown; text?: unknown }>; footnotes?: Array<{ id?: unknown }> };
  profileStatus?: string | null;
  details?: {
    ruleAuthority?: string | null;
    triage?: TriageModel;
    sources?: Array<{ title?: string; url?: string }>;
    documentDate?: string;
    verifiedAt?: string;
    /** Sidro i stanje TOC polja: o njima ovisi postoji li stavka popravka sadrzaja. */
    sadrzajParagraphIndex?: number | null;
    hasTocField?: boolean;
    /** Hash pravila stvarno primijenjenih pri analizi (app.ts profileFingerprint); koristi ga
     * LektaResult v1 (src/integrations/lekta-result.ts) kao rulesetVersion. */
    profileFingerprint?: string;
  };
  /** Kontekst selekcije (currentProfile) za suggestTool: naslovnica alat konzumira ?fakultet/
   * razina/smjer umjesto praznog generickog obrasca. Oboje opcionalni, golden/testovi ih izostave. */
  settings?: { selectionIds?: { unit?: string }; workType?: string };
  selection?: { program?: string; workType?: string };
}

function slug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function severity(value: string): FindingSeverity {
  return value === 'error' || value === 'warning' ? value : 'info';
}

function matchingCheck(issue: Issue, checks: Check[]): Check | undefined {
  const linked = issue.checkId ? checks.find((check) => check.id === issue.checkId) : undefined;
  return linked ?? checks.find((check) => check.issue === issue || check.issue?.title === issue.title || check.title === issue.title);
}

function matchingTriage(issue: Issue, check: Check | undefined, triage: TriageModel | undefined): TriageFinding | undefined {
  return triage?.findings?.find((finding) =>
    finding.category === issue.category && (finding.title === check?.title || finding.title === issue.title),
  );
}

/** Brojevi odlomaka i biljezaka u pregledu; `null` kad rezultat pregled ne nosi, pa se ne filtrira. */
type Shown = { paragraphs: ReadonlySet<unknown>; footnotes: ReadonlySet<unknown> } | null;

/** Sidro koje pregled nema ostaje sidro (polozaj u radu), ali ne nudi skok. */
function inPreview(scope: FindingScope, shown: Shown): FindingScope {
  if (!shown || scope.kind !== 'anchor') return scope;
  const { footnoteId, paragraphIndex } = scope;
  if (footnoteId != null ? shown.footnotes.has(footnoteId) : shown.paragraphs.has(paragraphIndex)) return scope;
  return { ...scope, outside: true };
}

/**
 * Mjesto iz `issue.paragraphs` (DAN-1653): prvi odlomak koji pregled ima, uz broj ostalih.
 * Nalaz koji imenuje biljesku ostaje na biljesci, ondje je kvar; iznimka je polozaj OZNAKE
 * fusnote, koji je kvar u tekstu odlomka.
 */
function listedScope(issue: Issue, checkId: string | null | undefined, shown: Shown): FindingScope | undefined {
  const listed = collectIssueAnchors([{ ...issue, detail: '' }]).map((f) => f.paragraphIndex);
  if (!issue.paragraphs?.length || !listed.length) return undefined;
  const footnote = checkId === 'footnote.marker' ? undefined : collectFootnoteAnchors([issue])[0];
  if (footnote) return inPreview({ kind: 'anchor', paragraphIndex: 0, footnoteId: footnote.footnoteId }, shown);
  const there = shown ? listed.filter((p) => shown.paragraphs.has(p)) : listed;
  if (!there.length) return inPreview({ kind: 'anchor', paragraphIndex: listed[0] }, shown);
  return { kind: 'anchor', paragraphIndex: there[0], ...(there.length > 1 ? { others: there.length - 1 } : {}) };
}

function scopeFor(issue: Issue, triage: TriageFinding | undefined, checkId?: string | null): FindingScope {
  const location = triage?.locations?.[0];
  if (location) {
    return location.footnoteId != null
      ? { kind: 'anchor', paragraphIndex: 0, footnoteId: location.footnoteId }
      : { kind: 'anchor', paragraphIndex: location.paragraphIndex };
  }

  const flags = [...collectIssueAnchors([issue]), ...collectFootnoteAnchors([issue])];
  const flag = flags[0];
  if (flag) {
    return flag.footnoteId != null
      ? { kind: 'anchor', paragraphIndex: 0, footnoteId: flag.footnoteId }
      : { kind: 'anchor', paragraphIndex: flag.paragraphIndex };
  }

  // Sidra nema; pita se identitet provjere prije nego se prizna neznanje (finding-scope-map.ts).
  const izMape = scopeForCheckId(checkId);
  if (izMape) return izMape;

  const where = String(issue.where || '').trim();
  if (/cijeli dokument|postavke stranice|zaglavlje|podnožje|dokument u cjelini/i.test(where)) {
    return { kind: 'document' };
  }
  return {
    kind: 'unavailable',
    reason: where
      ? `Lokacija nije pouzdano dostupna. Nalaz je opisan kao: ${where}.`
      : 'Lokacija se za ovaj nalaz ne može pouzdano odrediti.',
  };
}

function priorityRank(issue: Issue, fixability: Fixability): number {
  const blocksSubmission = issue.category === 'submission' || /blokira|predajni paket|nije sprem/i.test(`${issue.title} ${issue.detail}`);
  if (blocksSubmission && issue.severity === 'error') return 0;
  if (issue.severity === 'error') return 1;
  if (issue.severity === 'warning' && fixability !== 'manual') return 2;
  if (issue.severity === 'warning') return 3;
  return 4;
}

/**
 * UI projekcija postojećeg rezultata. Ne mijenja engine niti javni rezultat analize.
 * Izvor profila je namjerno oznacen kao neizravan kontekst, ne kao izvor pojedinog nalaza.
 */
export function buildFindingViewModels(
  result: FindingResultInput,
  states: ReadonlyMap<string, FindingSessionState> = new Map(),
  sectionTargets?: number,
): FindingViewModel[] {
  const issues = Array.isArray(result.issues) ? result.issues : [];
  const checks = Array.isArray(result.checks) ? result.checks : [];
  const sourceRaw = result.details?.sources?.find((source) => source?.title && source?.url);
  const source = sourceRaw
    ? {
        title: String(sourceRaw.title),
        url: String(sourceRaw.url),
        date: result.details?.documentDate || result.details?.verifiedAt || undefined,
        exact: false,
      }
    : undefined;
  const used = new Map<string, number>();
  const { authoritative } = resultReadiness([], { profileStatus: result.profileStatus ?? null, ruleAuthority: result.details?.ruleAuthority ?? null });
  const sctx = {
    unitId: result.settings?.selectionIds?.unit,
    workType: result.settings?.workType || result.selection?.workType,
    program: result.selection?.program,
  };

  const preview = result.preview?.paragraphs ? result.preview : null;
  const shown: Shown = preview && {
    paragraphs: new Set(preview.paragraphs!.map((p) => p.index)),
    footnotes: new Set((preview.footnotes ?? []).map((f) => f.id)),
  };

  return issues.map((issue, originalIndex) => {
    const check = matchingCheck(issue, checks);
    const triage = matchingTriage(issue, check, result.details?.triage);
    // Odjeljke s naslovnim stranicama popravak margina namjerno ne dira (`buildRepairableItems`), pa ni kartica ne nudi.
    const manual = check?.coverOnly === true || (check?.id === 'structure.sections.profile' && sectionTargets === 0);
    // Popravak sadrzaja postoji samo uz naslov "Sadrzaj" kao sidro, pa ponudu odreduje stavka, ne mapa.
    const tocOffered = TOC_FIELD_LIVE && check?.id === 'toc.present' && check.max > 0 && tocFieldAnchor(result.details) !== null;
    const fixability = manual ? 'manual' : tocOffered ? 'auto' : triage?.fixability || 'manual';
    const base = `finding:${slug(issue.category)}:${slug(issue.title)}`;
    const duplicate = used.get(base) || 0;
    used.set(base, duplicate + 1);
    const id = duplicate ? `${base}:${duplicate + 1}` : base;
    const state = states.get(id) || { status: 'open' as const };
    const tool = suggestTool(issue, sctx);
    return {
      id,
      ...(check?.id ? { checkId: check.id } : {}),
      originalIndex,
      authoritative,
      category: issue.category,
      severity: severity(issue.severity),
      kind: findingKind(issue),
      title: issue.title,
      explanation: issue.detail,
      ...(check?.detail ? { measured: check.detail } : {}),
      ...(source ? { source } : {}),
      scope: listedScope(issue, check?.id, shown) ?? inPreview(scopeFor(issue, triage, check?.id), shown),
      fixability,
      autoRepairable: !manual && (tocOffered || !!triage?.fixId),
      matchKeys: [...new Set([issue.title, check?.coverOnly ? undefined : check?.title].filter((v): v is string => !!v))],
      ...(tool ? { tool } : {}),
      status: state.status,
      ...(state.ignoredReason ? { ignoredReason: state.ignoredReason } : {}),
      priorityRank: priorityRank(issue, fixability),
    };
  });
}

// Genericki, jer funkcija nikad ne GRADI nalaz nego samo filtrira, sortira i reze. Bez parametra
// tipa bi svaki pozivatelj koji radi s bogatijim modelom (npr. `VisualFindingModel`) izgubio
// polja i morao ih vracati kastom, dakle tvrdnjom bez pokrica.
export function topFindings<F extends FindingViewModel>(findings: readonly F[], limit = 3): F[] {
  return [...findings]
    // Rucna potvrda znaci samo da je korisnik pogledao nalaz. Ne smije sakriti
    // blokator niti se smije predstavljati kao dokaz da je dokument popravljen.
    .filter((finding) => finding.status !== 'ignored')
    .sort((a, b) => a.priorityRank - b.priorityRank || a.originalIndex - b.originalIndex)
    .slice(0, limit);
}

function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string);
}

/** "odlomak 7", "odlomak 7 (i još 2)" ili "bilješka 3"; dijele ga kartice nalaza. */
export function anchorLabel(scope: Extract<FindingScope, { kind: 'anchor' }>): string {
  if (scope.footnoteId != null) return `bilješka ${scope.footnoteId}`;
  return `odlomak ${scope.paragraphIndex}${scope.others ? ` (i još ${scope.others})` : ''}`;
}

function scopeHtml(scope: FindingScope): string {
  if (scope.kind === 'anchor') {
    const label = anchorLabel(scope);
    if (scope.outside) return `<span class="finding-scope">${esc(label)}, izvan prikaza dokumenta</span>`;
    return `<button class="finding-scope finding-scope--jump" type="button" data-finding-jump>${esc(label)} <span aria-hidden="true">→</span></button>`;
  }
  if (scope.kind === 'region') {
    return `<span class="finding-scope">Odnosi se na ${esc(scope.label)}.</span>`;
  }
  if (scope.kind === 'document') return '<span class="finding-scope">Odnosi se na cijeli dokument.</span>';
  return `<span class="finding-scope finding-scope--muted">${esc(scope.reason)}</span>`;
}

export function findingCardHtml(finding: FindingViewModel, repairAvailable: boolean): string {
  const statusLabel = finding.status === 'confirmed' ? 'Ručno provjereno' : finding.status === 'ignored' ? 'Zanemareno' : 'Otvoreno';
  // Profilni kontekst nije dokaz pojedinog pravila. Link se ovdje prikazuje samo
  // kad buduci model stvarno donese izravno povezani izvor.
  // Ista provjera adrese kao na staticnim stranicama fakulteta (src/shared/source-url.mjs).
  const sourceUrl = finding.source?.exact ? publicSourceUrl(finding.source.url) : null;
  const sourceTitle = finding.source?.exact
    ? (sourceUrl ? `<a href="${esc(sourceUrl)}" target="_blank" rel="noopener">${esc(finding.source.title)}</a>` : `${esc(finding.source.title)} <span>(Poveznica nije dostupna)</span>`)
    : '';
  const source = finding.source?.exact
    ? `<div class="finding-source"><span>Izvor pravila:</span> ${sourceTitle}${finding.source.date ? ` <small>(${esc(finding.source.date)})</small>` : ''}</div>`
    : '';
  const measured = finding.measured ? `<div class="finding-evidence"><span>Izmjereno</span><p>${esc(finding.measured)}</p></div>` : '';
  const auto = repairAvailable && finding.autoRepairable
    ? '<button type="button" class="btn btn-primary btn-sm" data-finding-repair>Otvori mogućnost popravka</button>'
    : '';
  /**
   * Kartica nalaza mora ponuditi BAREM JEDNU radnju.
   *
   * Do 2026-08-20 su gumbi za rucnu odluku ovisili o `fixability === 'manual'`, a gumb za popravak
   * o `autoRepairable` (izvedeno iz `triage.fixId`). Nalaz koji je 'assisted' ali nema `fixId`
   * (npr. `element.table.caption`, `element.lists`) tako nije dobivao NI JEDNO ni drugo: kartica je
   * ostajala bez ijedne radnje, iako korisnik s njom nesto mora napraviti. Isto se dogadja svakom
   * nalazu kad popravak nije dostupan (`repairAvailable === false`).
   *
   * Uvjet je zato vezan uz ono sto se STVARNO prikazuje: kad nema gumba za popravak, nudi se rucna
   * odluka. Time se ne obecava popravak kojeg nema (mjerenje u tests/heading-caption-fix-offer.test.ts
   * pokazuje da bi mapiranje fixera na te provjere bilo lazno obecanje), ali se ni ne ostavlja
   * korisnika bez izlaza.
   */
  const decision = auto ? '' : finding.status === 'open'
    ? '<button type="button" class="btn btn-ghost btn-sm" data-finding-confirm>Označi kao provjereno</button><button type="button" class="btn btn-ghost btn-sm" data-finding-ignore>Zanemari uz razlog</button>'
    : finding.status === 'confirmed'
      ? '<button type="button" class="btn btn-ghost btn-sm" data-finding-reopen>Poništi ručnu potvrdu</button>'
      : '<button type="button" class="btn btn-ghost btn-sm" data-finding-reopen>Vrati u otvorene nalaze</button>';
  const reason = finding.ignoredReason ? `<p class="finding-ignored-reason">Razlog: ${esc(finding.ignoredReason)}</p>` : '';
  const confirmation = finding.status === 'confirmed'
    ? '<p class="finding-status-note">Ručna potvrda ne mijenja automatsku ocjenu. Ponovno analiziraj dokument nakon izmjene.</p>'
    : finding.status === 'ignored'
      ? '<p class="finding-status-note">Zanemarivanje ne mijenja automatsku ocjenu, ali uklanja nalaz iz tri najvažnija koraka. Vrati ga u otvorene nalaze ako se predomisliš.</p>'
      : '';
  // (1) NOVI TAB: klik ne smije ugasiti upravo dovrsenu analizu (currentResult zivi samo u
  // memoriji, izgubljen na navigaciju). (2) suggestTool dobiva kontekst selekcije iz sctx u
  // buildFindingViewModels, isti ugovor kao stara (uklonjena) renderActionPlan.
  const tool = finding.tool
    ? `<a class="action-tool" href="${esc(safeHref(finding.tool.href))}" target="_blank" rel="noopener"><i data-lucide="wrench"></i> ${esc(finding.tool.label)} →</a>`
    : '';
  return `<article class="finding-card finding-card--${finding.severity} finding-card--${finding.status}" data-finding-id="${esc(finding.id)}"><header><span class="finding-priority">${razinaNalaza(finding.severity, finding.authoritative === true).natpis}</span><span class="finding-status">${statusLabel}</span></header><h4>${esc(finding.title)}</h4><p>${esc(finding.explanation)}</p>${measured}<div class="finding-location">${scopeHtml(finding.scope)}</div>${source}${reason}${confirmation}<div class="finding-actions">${auto}${decision}${tool}</div><div class="finding-ignore-form hidden"><label>Zašto zanemaruješ ovaj nalaz?<input type="text" maxlength="240" data-finding-ignore-reason><small>Zanemareni nalaz možeš kasnije vratiti u otvorene nalaze.</small></label><div class="finding-ignore-buttons"><button type="button" class="btn btn-secondary btn-sm" data-finding-ignore-save>Spremi razlog</button><button type="button" class="btn btn-ghost btn-sm" data-finding-ignore-cancel>Odustani</button></div></div></article>`;
}
