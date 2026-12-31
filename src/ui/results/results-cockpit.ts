import './result-visuals.css';
import { SUFIKS_OPCE_PROVJERE } from './visual-result-model';
import { claimBadgeHtml } from '../profile-claim';
import type { VisualFindingModel, VisualResultModel } from './visual-result-model';
import { categorySummaryHtml } from './category-summary';
import { priorityFindingsHtml } from './priority-findings';
import { findingSummary, findingSummaryHtml, type FindingSummary } from './finding-summary';
import { pluralHr } from '../../shared/plural-hr';
import { NEMA_SLUZBENIH_PRAVILA } from '../official-score';
import { syncIgnoredRepairs } from './ignored-repair';
import { ignoredFindingsHtml } from './ignored-findings';
import { bindDocumentDna, documentDnaHtml } from './document-dna';
import type { DocumentDnaModel } from '../../results/document-dna-model';
import type { RepairOutlookModel } from './repair-outlook';
import { escapeHtml } from '../../utils/helpers';
import { setSiteChromeScore } from '../../shared/site-chrome';
import { pokretPrigusen } from '../../shared/display-prefs';
import type { DeskItem } from './desk-model';
import { mountDesk, type DeskDocument, type DeskHandle } from './desk-mount';
import { buildRepairPlan, type PlanItemInput } from './repair-plan';
import { repairPlanHtml } from './repair-plan-view';
import type { LiveHandle, LiveStanje, mountResultLive } from '../result-live/result-live';

/** Modul Z34 kad je jednom stigao: sljedeca crtanja ga montiraju odmah, bez novog cekanja. */
let montazaZ34: typeof mountResultLive | null = null;
const ROK_Z34_MS = 6_000;
const resultKeys = new WeakMap<object, string>();
let nextResultKey = 0;
export function resultAnalysisKey(result: unknown): string {
  if ((typeof result !== 'object' && typeof result !== 'function') || result === null) return `result-${++nextResultKey}`;
  const object = result as object;
  let key = resultKeys.get(object);
  if (!key) { key = `result-${++nextResultKey}`; resultKeys.set(object, key); }
  return key;
}

export type ResultsCockpitAction =
  | { kind: 'preview'; findingId: string }
  | { kind: 'repair'; findingId: string }
  | { kind: 'confirm'; findingId: string }
  | { kind: 'ignore'; findingId: string; reason: string }
  | { kind: 'reopen'; findingId: string }
  | { kind: 'preview-location'; paragraphIndex: number; footnoteId?: number }
  | { kind: 'open-findings' }
  | { kind: 'simulate-repair'; findingId?: string }
  | { kind: 'repair-safe'; ruleIds?: string[]; findingId?: string }
  | { kind: 'plan-opened' };

/**
 * OPCI ulaz (jedini primarni gumb, `repair-safe`/`simulate-repair`) naspram PO-NALAZNOG ulaza
 * (kartica nalaza / desk, radnja `repair`). `primaryAction` (nize) uvijek lijepi `findingId`
 * PRVOG popravljivog nalaza uz `repair-safe` kao METU popravka, nikad kao korisnikov odabir, pa
 * `app.ts` tu metu smije koristiti za ANIMACIJU cilja, ali NE smije njome preodabrati/najaviti
 * pojedini nalaz kao da je korisnik bas njega trazio (popravak drugog kruga, Z8).
 */
export function isGeneralRepairEntry(action: ResultsCockpitAction): boolean {
  return action.kind === 'repair-safe' || action.kind === 'simulate-repair';
}

/**
 * KOREKTORSKI STOL kao izvor. Ljuska NE zna kako se crta dokument: `mountDocument` joj se
 * predaje, jer je faksimil tezak modul koji se ucitava lijeno, a ovaj bi ga uvoz povukao u
 * graf ekrana rezultata.
 */
export interface ResultsCockpitDesk {
  readonly items: readonly DeskItem<VisualFindingModel>[];
  readonly mountDocument: (host: HTMLElement, signal: AbortSignal) => Promise<DeskDocument | null>;
  /**
   * Stavke popravka, u sirovom obliku. Plan se gradi OVDJE, a ne u `app.ts`, iz dva razloga:
   * `app.ts` je na svom budzetu, i klasifikacija pripada sloju rezultata koji vec drzi nalaze.
   */
  readonly planItems?: readonly PlanItemInput[];
  /**
   * REZULTAT: SVE U JEDNOM (ALIGNMENT Z34). Kad ga `app.ts` preda i presuda nije `clear`, stol Z8
   * zamjenjuje lijeni modul `../result-live/result-live` (jezicci, stranica rada, hrpa kartica,
   * traka stranica, ladica plana). Bez njega (testovi, stari pozivatelji) stol ostaje Z8.
   */
  readonly live?: { readonly preview: unknown; readonly storedPages: unknown; readonly checks?: unknown; readonly analysisKey?: string; readonly bezNaplate?: boolean };
}

export interface ResultsCockpitOptions {
  repairAvailable: boolean;
  /** Rad ucitan kao PDF: faza popravka se otvara, ali nudi upute umjesto zahvata. */
  uvoz?: UvozBezPopravka | null;
  /** Preuzimanje .docx-a nastalog iz PDF-a; bez njega se radnja ne crta. */
  preuzmiUvoz?: () => void;
  /** DNA rada. Izostavljen kad rezultat nema mjerene odlomke; sekcija se tada ne crta. */
  documentDna?: DocumentDnaModel;
  /**
   * Sto automatika moze prije nego se pokrene. Od Z8 se NE crta kao zasebna sekcija: od cijelog
   * modela se prikazuje jos samo `ceilingScore`, i to kao druga polovica recenice u sazetku.
   */
  repairOutlook?: RepairOutlookModel;
  advancedOpen?: boolean;
  onAction?: (action: ResultsCockpitAction, opener?: HTMLElement) => void;
  onAdvancedToggle?: (open: boolean) => void;
  /** Kad je prisutan i ima nalaza, stol zamjenjuje popis tri kartice. */
  desk?: ResultsCockpitDesk;
}

type UvozBezPopravka = 'pdf' | 'latex';

/** Popis gubitaka prati ono sto `src/import/pdf` stvarno prenosi; mijenjaj ga zajedno s pretvaracem. */
const UVOZ_PREUZIMANJE = '<p class="cockpit-caveat"><button type="button" class="cockpit-link" data-uvoz-preuzmi aria-describedby="uvozOpis">Preuzmi tekst kao Word (.docx)</button></p>'
  + '<p class="cockpit-caveat" id="uvozOpis">Word verzija služi za uređivanje teksta i nije vjerna kopija PDF-a. Naslovi, sadržaj, fusnote, popisi i tablice prepoznati su po izgledu, pa ih usporedi s PDF-om. '
  + 'Slike se prenose, a na mjestu grafikona nacrtanog crtama stoji prazan okvir. Crte tablica prenose se gdje ih PDF ima, ali su sve jednako debele i crne. Ne prenose se boje, poveznice, razmaci između odlomaka i tekst zaglavlja. Formule ostaju običan tekst. '
  + 'Ako je PDF skeniran, u tekstu ostaju i pogreške prepoznavanja.</p>';

/** Moze li ijedan nalaz dobiti zahvat; za PDF ne moze iako se faza popravka otvara. */
function zahvatiMoguci(options: Pick<ResultsCockpitOptions, 'repairAvailable' | 'uvoz'>): boolean {
  return options.repairAvailable && !options.uvoz;
}

/*
 * KORACI EKRANA `/rad/` SU OD Z15 U TRAKI, NE OVDJE.
 *
 * Model (`siteChromeSteps`, isti identiteti i natpisi) i crtanje su preseljeni u
 * `src/shared/site-chrome.ts`. Razlog je izmjeren okom na snimci: stepper je ovdje stajao na
 * vrhu kokpita, dakle ISPOD ljepljive trake, i bio djelomicno skriven. Sredina trake na `/rad/`
 * sad nosi ime dokumenta, ocjenu i korake, pa vodic kroz cetiri koraka stoji na jednom mjestu.
 *
 * `cockpitSteps` i `cockpitStepsHtml` su UKLONJENI, ne ostavljeni kao neupotrijebljeni izvoz:
 * dva modela istih koraka su dva izvora istine koja se mogu razici.
 */

/**
 * Radnja JEDINOG primarnog gumba.
 *
 * ULAZ U POPRAVAK JE OPCI, NE PO NALAZU. Prva izvedba Z8 je ovdje vracala `{kind:'repair'}` za
 * prvi popravljiv nalaz iz `findings.top`, dakle iz PRVA TRI. Dokument kojem su sva tri vodeca
 * nalaza nepopravljiva, a popravljiv je cetvrti, tada je ostajao bez ijednog ulaza u popravak, i
 * oznaka `repair-entry` bi s njega nestala. Stari redak `cockpit-actions` je imao suprotan ugovor:
 * ulaz postoji UVIJEK kad je popravak dostupan. Taj ugovor ostaje, samo se sad nosi jedan gumb.
 *
 * `repair-safe` i `simulate-repair` su ISTE radnje koje je emitirao ukinuti redak; `app.ts` ih i
 * dalje obraduje istim putem, pa se tok popravka ne mijenja, samo mu je ulaz jedan. Uz radnju sad
 * putuje i neobvezan `findingId` (vidi nize), koji `app.ts` koristi samo za predodabir retka u
 * panelu; kad ga nema, panel se otvara bez mete, tocno kao prije.
 */
function primaryAction(model: VisualResultModel, repairAvailable: boolean): ResultsCockpitAction | null {
  if (repairAvailable) {
    // META POPRAVKA PUTUJE S OPCIM ULAZOM (popravak drugog kruga pregleda). Ulaz OSTAJE opci: vrsta
    // radnje ne zavisi od pojedinog nalaza, pa dokument bez ijednog popravljivog nalaza i dalje
    // dobiva ulaz. Ali kad popravljiv nalaz POSTOJI, njegov `findingId` ide uz radnju, jer je
    // osnovica (e6ca53a1) s primarnog gumba emitirala `{kind:'repair', findingId}` i time panelu
    // rekla KOJI redak predodabrati i osvijetliti. Bez toga je klik vodio u panel bez mete.
    //
    // CITA SE CIJELI `findings.document`, ne `findings.top`: prva izvedba Z8 je gledala samo prva
    // tri nalaza, pa je dokument kojem je popravljiv tek cetvrti ostajao bez mete (i bez ulaza).
    const target = model.findings.document.find((finding) => finding.capabilities.repair && finding.status !== 'ignored');
    const meta = target ? { findingId: target.id } : {};
    // Interni naziv simulate-repair ostaje kompatibilan ulaz u pregled mogucnosti,
    // ne obecanje simulacije ni automatskog izvrsenja.
    return model.signals.automaticFixes > 0
      ? { kind: 'repair-safe', ...meta }
      : { kind: 'simulate-repair', ...meta };
  }
  const previewable = model.findings.top.find((finding) => finding.capabilities.preview);
  return previewable ? { kind: 'preview', findingId: previewable.id } : null;
}

/**
 * `findingId` radnje, kad ga radnja nosi. Optional polje znaci da `'findingId' in action` vise
 * nije dovoljno (`repair-safe` bez mete ima kljuc odsutan, ali tip ga poznaje kao `string |
 * undefined`), pa se prazna vrijednost ovdje svodi na `null` i atribut se ne crta prazan.
 */
function actionFindingId(action: ResultsCockpitAction | null): string | null {
  if (!action || !('findingId' in action)) return null;
  const id = action.findingId;
  return typeof id === 'string' && id.trim().length > 0 ? id : null;
}

/** Atribut primarnog gumba; prazan niz kad radnja nema metu, da se ne crta `data-finding-id=""`. */
function findingIdAttr(action: ResultsCockpitAction | null): string {
  const id = actionFindingId(action);
  return id ? ' data-finding-id="' + escapeHtml(id) + '"' : '';
}

function statusCopy(model: VisualResultModel): { label: string; description: string; tone: string } {
  // Bez sluzbenih pravila cist prolaz nije potvrda spremnosti, pa nema ni zelenog tona ni presude.
  if (model.readiness.kind === 'clear' && model.score.kind === 'unscored' && model.score.noOfficialRules) {
    return { label: model.score.label, description: model.score.reason, tone: 'manual-review' };
  }
  if (model.readiness.kind === 'blocked') return { label: model.readiness.label || 'Nije spremno za predaju', description: model.readiness.description, tone: 'blocked' };
  if (model.readiness.kind === 'needs-work') return { label: model.readiness.label || 'Treba doraditi prije predaje', description: model.readiness.description, tone: 'needs-work' };
  if (model.readiness.kind === 'manual-review') return { label: model.readiness.label || 'Potrebna je ručna provjera', description: model.readiness.description, tone: 'manual-review' };
  return { label: model.readiness.label || 'Nema automatskih blokatora', description: model.readiness.description, tone: 'clear' };
}

/**
 * Natpis JEDINOG primarnog gumba na listu presude. Z8 trazi jednu radnju po ekranu, pa tri gumba
 * iz `cockpit-actions` nestaju, a ovaj preuzima ime radnje zbog koje korisnik dolazi.
 *
 * NATPIS SE NE LAZE KAD RADNJE NEMA: bez popravljivog nalaza gumb ne vodi u plan popravka nego
 * otvara prvi nalaz ili napredni panel, pa ondje i dalje nosi svoje staro ime.
 */
function primaryButtonLabel(action: ResultsCockpitAction | null, uvoz?: UvozBezPopravka | null): string {
  if (uvoz) return uvoz === 'latex' ? 'Kako ispraviti u LaTeX-u' : 'Kako ispraviti rad';
  if (!action) return 'Prikaži što treba provjeriti';
  if (action.kind === 'repair-safe') return 'Napravi plan popravka';
  return action.kind === 'simulate-repair' ? 'Pregledaj mogućnosti popravka' : 'Otvori prvi nalaz';
}

/**
 * Prvi redak lista presude: ime datoteke i profil. ISTA STVAR PISE SE JEDNOM: izvor pravila nosi
 * ograda ispod sazetka (`caveatHtml`), pa ga ovaj redak ne ponavlja, ni kroz sufiks imena profila
 * "opća provjera (...)". Ime datoteke stoji u vlastitom rasponu: kad ga traka dokumenta vec nosi,
 * CSS ga na ekranu gasi (`page-app.css`), a u ispisu ostaje. Prazni dijelovi se izbacuju.
 */
function eyebrowHtml(model: VisualResultModel): string {
  const profil = model.authority.kind === 'generic' ? model.header.profile.replace(SUFIKS_OPCE_PROVJERE, '') : model.header.profile;
  const ime = model.header.documentName.trim();
  return '<p class="cockpit-eyebrow" data-cockpit-eyebrow>'
    + (ime ? `<span data-cockpit-doc>${escapeHtml(ime)}${profil.trim() ? ' · ' : ''}</span>` : '')
    + `${escapeHtml(profil)}</p>`;
}

/**
 * OGRADA UZ PRESUDU. Zaseban blok autoriteta je ukinut, ali njegova DRUGA recenica nije ukras:
 * kod neprovjerenog ili ogradjenog profila kaze da su nalazi moguca odstupanja, a ne potvrdjeni
 * zahtjevi. Bez nje bi presuda tvrdila vise nego sto izvor nosi.
 *
 * Kod provjerenog izvora se umjesto nje pise OPSEG (`header.authorityLabel`). Ovo je JEDINO mjesto
 * na ekranu koje tvrdi nesto o izvoru pravila.
 *
 * STOJI ISPOD SAZETKA (popravak drugog kruga), ne izmedju eyebrowa i H1: ograda ogranicava
 * TVRDNJU KOJU KORISNIK UPRAVO PROCITAO (presudu i sazetak), pa dolazi nakon nje, ne prije nje.
 */
function caveatHtml(model: VisualResultModel): string {
  const tekst = model.authority.kind === 'verified' ? model.header.authorityLabel : model.authority.description;
  if (typeof tekst !== 'string' || !tekst.trim()) return '';
  return `<p class="cockpit-caveat" data-cockpit-caveat="${escapeHtml(model.authority.kind)}">${escapeHtml(tekst)}</p>`;
}

/**
 * T64: jedan redak "Nije provjereno u cijelosti". Imenuje vrste slozenih Word struktura i
 * PROVJERE koje nisu obuhvatile sve dijelove (Codex M3 na #165), oboje iz fiksnih mapiranja u
 * modelu; slobodni reason iz skipped zapisa i tekst rada ovdje nikad ne dolaze.
 */
function inspectionLimitHtml(model: VisualResultModel): string {
  const inspection = model.inspectionCoverage;
  if (!inspection || inspection.status === 'no-known-limits') return '';
  if (inspection.status === 'unknown') {
    return '<p class="cockpit-caveat cockpit-inspection-limit" data-cockpit-inspection-limit>'
      + '<strong>Nije provjereno u cijelosti:</strong> nije bilo moguće utvrditi opseg složenih Word struktura.</p>';
  }
  const parts: string[] = [];
  if (inspection.labels.length) parts.push(inspection.labels.map(escapeHtml).join(', '));
  if (inspection.analyzerLabels.length) {
    // "Nije provjereno u cijelosti" vec kaze sve; rijec "provjere" treba samo da se odvoje od vrsta struktura.
    parts.push((parts.length ? 'provjere: ' : '') + inspection.analyzerLabels.map(escapeHtml).join(', '));
  }
  const detail = parts.length ? parts.join('; ') : 'postoje složene Word strukture s ograničenom automatskom provjerom';
  return '<p class="cockpit-caveat cockpit-inspection-limit" data-cockpit-inspection-limit>'
    + '<strong>Nije provjereno u cijelosti:</strong> ' + detail + '.</p>';
}

/**
 * Sitni cipovi uz prsten: poziv na provjeru izvora (samo za ogradjen profil) i razina dokaza. Je li
 * profil potvrden ili opci, kaze vec ograda u listu presude, pa se to ovdje ne ponavlja. Razina
 * dokaza kaze na cemu pravila pocivaju. `claimBadgeHtml` je ISTA projekcija koju crta kartica profila.
 *
 * STOJI UZ PRSTEN (popravak drugog kruga), ne izmedju eyebrowa i H1: prva izvedba Z8 je marks
 * umetnula u tok teksta liste presude, pa je korisnik na dva cipa nailazio prije nego sto uopce
 * procita presudu. `verdictRingHtml` ovaj HTML ugraduje u `cockpit-ring-wrap`, kao metapodatak o
 * mjeracu, ne kao recenicu u prici.
 */
function marksHtml(model: VisualResultModel): string {
  const dokaz = model.header.evidenceClaim;
  const opis = dokaz?.proof === 'direct' ? 'Popravak je testiran na ovom profilu'
    : dokaz?.proof === 'inherited' ? 'Dokaz o popravku preuzet je sa srodnog profila'
      // Natpis uz prsten i ograda vec kazu da sluzbenih pravila nema; ista recenica triput bila bi sum.
      : dokaz?.claim === 'E' ? undefined : dokaz?.label;
  return '<p class="cockpit-marks">'
    + (model.authority.kind === 'limited' ? '<span class="cockpit-mark"><span aria-hidden="true">ℹ</span> Provjeri izvore pravila</span>' : '')
    + claimBadgeHtml(dokaz, escapeHtml)
    + (opis ? `<span class="cockpit-mark__explanation">${escapeHtml(opis)}.</span>` : '')
    + '</p>';
}

/**
 * Pecat presude. DOSLOVNO iz predloska (Results.dc.html), i SAMO za stanja koja predlozak
 * pokazuje: `blocked` ("Nije spremno") i `clear` ("Forma provjerena"). Predlozak NEMA pecat za
 * `needs-work` ni `manual-review` (popravak drugog kruga: prva izvedba je ovdje izmisljala
 * "Treba doradu" i "Za ručnu provjeru", sto nije copy iz predloska nego priblizna formulacija).
 * Umjesto izmisljanja, ta dva stanja OSTAJU BEZ PECATA; presuda je i dalje puno izrecena u H1.
 *
 * Pecat je UKRAS NA VEC IZRECENOJ PRESUDI (H1 kaze isto punim tekstom), pa je `aria-hidden` i
 * nikad ne lezi preko teksta: stoji u stupcu prstena, ispod njega.
 */
const PECAT: Readonly<Partial<Record<string, string>>> = {
  blocked: 'Nije spremno',
  clear: 'Forma provjerena',
};

/**
 * Prsten ocjene (132 px, conic-gradient) i pecat ispod njega. Boja prstena je TON PRESUDE, ne
 * ocjene: prsten koji je zelen dok pise "Nije spremno" bio bi druga presuda od one u naslovu.
 *
 * Nebodovan profil dobiva isti prsten s praznim lukom i brojem PROVJERENIH PRAVILA: bez toga bi
 * nebodovan rezultat izgledao kao da provjera nije ni napravljena. Natpis stoji IZVAN elementa
 * koji nosi `data-cockpit-score`, da ocjena ostane jedna brojka, a ne brojka plus recenica.
 *
 * `marksHtml` STOJI OVDJE, ne u listu presude (ALIGNMENT Z8, popravak drugog kruga): oznake
 * potvrde profila i razine dokaza su metapodatak o mjeracu, ne recenica koju se cita redom uz
 * eyebrow i naslov. Parametar je opcionalan string vec spreman za umetanje, da ovaj modul ne
 * mora znati za `VisualResultModel`.
 */
function verdictRingHtml(sazetak: FindingSummary, tone: string, marks = '', authoritative = true): string {
  const ocjena = sazetak.ocjena;
  const udio = ocjena ? Math.max(0, Math.min(100, Math.round((ocjena.vrijednost / ocjena.od) * 100))) : 0;
  // Bez sluzbenih pravila u prstenu nema NIJEDNOG broja: i broj provjera bi se citao kao ocjena.
  const bez = sazetak.bezSluzbenihPravila === true;
  const bezNatpis = sazetak.natpisBezOcjene ?? NEMA_SLUZBENIH_PRAVILA;
  const broj = ocjena ? ocjena.vrijednost : bez ? 'bez ocjene' : sazetak.provjerenoPravila;
  const pravila = `${sazetak.provjerenoPravila} ${pluralHr(sazetak.provjerenoPravila, ['pravilo', 'pravila', 'pravila'])}`;
  const opis = ocjena
    ? `Tehnička ocjena ${ocjena.vrijednost} od ${ocjena.od}`
    : bez ? bezNatpis : `Provjereno ${pravila}, ovaj profil ne boduje`;
  const natpis = ocjena ? 'tehnička ocjena / 100' : bez ? bezNatpis : `Provjereno ${pravila} · ovaj profil ne boduje`;
  // PECAT SE NE CRTA KAD PREDLOZAK NEMA NATPIS ZA OVAJ TON: izmisljen natpis je gori od
  // izostanka pecata, jer H1 vec izrice presudu punim tekstom.
  const pecatNatpis = authoritative ? PECAT[tone] : undefined;
  const pecat = pecatNatpis
    ? `<p class="cockpit-stamp" data-cockpit-stamp data-verdict-tone="${tone}" aria-hidden="true">`
      + `${escapeHtml(pecatNatpis)}</p>`
    : '';
  return '<div class="cockpit-ring-wrap">'
    + `<div class="cockpit-ring${ocjena ? '' : ' cockpit-ring--nema'}${bez ? ' cockpit-ring--bez' : ''}" data-cockpit-score="${ocjena ? 'scored' : 'none'}"`
    + ` data-verdict-tone="${tone}" style="--ck-ring:${udio}" role="img" aria-label="${escapeHtml(opis)}">`
    + `<span class="cockpit-ring__core">${broj}</span></div>`
    + `<span class="cockpit-ring__label">${escapeHtml(natpis)}</span>`
    + pecat
    + marks
    + '</div>';
}

export function renderResultsCockpit(mount: HTMLElement, model: VisualResultModel, options: ResultsCockpitOptions): void {
  // Stari stol se odbacuje PRIJE nego `innerHTML` odnese njegov DOM: inace bi mu kasni
  // `mountDocument` mogao razapeti slusace po elementima kojih vise nema.
  // `_rlPao` pamti rezultat za koji je Z34 pao (rok, uvoz, montaza): taj rezultat se do kraja crta
  // kao Z8, bez novog praznog stola pri svakoj radnji nad nalazom. Novi rezultat pokusava ponovno.
  const drzac = mount as HTMLElement & {
    _desk?: DeskHandle | null; _live?: LiveHandle | null; _rlStanje?: LiveStanje; _rlToken?: number;
    _rlPao?: { readonly kljuc: string; readonly razlog: 'rok' | 'uvoz' | 'montaza' };
    _rlUvoz?: { readonly kljuc: string; readonly rok: number; timer: number };
  };
  // POLOZAJ PREZIVLJAVA ponovnu montazu; vidi `startIndex` u `desk-mount.ts`.
  syncIgnoredRepairs(model.repairItems, model.findings.document);
  const zanemareniOtvoreni = mount.querySelector<HTMLDetailsElement>('[data-cockpit-ignored]')?.open === true;
  const prethodniIndex = drzac._desk?.index ?? 0;
  drzac._desk?.dispose();
  drzac._desk = null;
  // Z34: stanje stola (filtar, odabrani nalaz, plan) prezivljava ponovnu montazu isto kao polozaj Z8.
  if (drzac._live) drzac._rlStanje = drzac._live.stanje();
  drzac._live?.dispose();
  drzac._live = null;
  delete mount.dataset.rlPending;
  const rlToken = (drzac._rlToken ?? 0) + 1;
  drzac._rlToken = rlToken;
  const stol = options.desk && options.desk.items.length ? options.desk : null;
  const status = statusCopy(model);
  const kljuc = stol?.live?.analysisKey || `${model.header.documentName}|${model.score.kind === 'scored' ? model.score.value : '-'}`;
  const prethodniUvoz = drzac._rlUvoz;
  if (prethodniUvoz && prethodniUvoz.kljuc !== kljuc) {
    mount.ownerDocument.defaultView?.clearTimeout(prethodniUvoz.timer);
    delete drzac._rlUvoz;
  }
  const pao = drzac._rlPao?.kljuc === kljuc ? drzac._rlPao.razlog : null;
  const liveRequested = stol?.live && status.tone !== 'clear' && !pao ? stol.live : null;
  // Dok modul ceka, prikaz ostaje potpuni Z8; Z34 preuzima tek kad je modul spreman.
  const live = liveRequested && montazaZ34 ? liveRequested : null;
  if ((!liveRequested || live) && drzac._rlUvoz?.kljuc === kljuc) {
    mount.ownerDocument.defaultView?.clearTimeout(drzac._rlUvoz.timer);
    delete drzac._rlUvoz;
  }
  // `data-rl-povratak` kaze ZASTO je stol Z8 iako je Z34 trazen; bez njega test ne bi znao je li
  // mjerio povratak ili obican Z8.
  if (pao && stol?.live && status.tone !== 'clear') mount.dataset.rlPovratak = pao;
  else delete mount.dataset.rlPovratak;
  const action = primaryAction(model, options.repairAvailable);
  const advancedOpen = options.advancedOpen === true;
  const sazetak = findingSummary(model.signals, model.score, model.readiness.authoritative, zahvatiMoguci(options));
  // STROP SE UZIMA SAMO KAD JE POZNAT. `unavailable` model (profil bez bodovanih provjera) nema
  // sto obecati, pa se druga polovica recenice izostavlja umjesto da se izmisli brojka.
  const strop = model.score.kind === 'scored' && (sazetak.automatski ?? 0) > 0 && !model.signals.ceilingIncomplete && options.repairOutlook?.kind === 'available' ? options.repairOutlook.ceilingScore : null;
  // OCJENA IDE I U TRAKU (Z15). Kokpit je jedino mjesto koje je vec zna, pa je ovo uzak izlaz
  // prema traki; bez montirane trake je no-op, pa kokpit ne mora znati na kojoj je ruti.
  // NEBODOVAN MODEL NEMA STO POKAZATI U TRAKI: `unscored` (profil bez bodovanih provjera) daje
  // `null`, pa celija ostaje skrivena umjesto da ispise nulu koja bi tvrdila ocjenu.
  setSiteChromeScore(mount.ownerDocument, model.score.kind === 'scored' ? model.score.value : null);
  // Fazu obiju traka vodi renderView; kokpit azurira samo ocjenu.
  mount.className = 'result-cockpit result-cockpit--' + status.tone;
  mount.dataset.cockpitExperience = 'correction-desk';
  mount.innerHTML = [
    // JEDAN LIST PRESUDE zamjenjuje `cockpit-header`, `cockpit-hero` i `cockpit-actions`.
    //
    // Do Z8 su na ekranu bila TRI zasebna bloka koja odgovaraju na isto pitanje ("gdje sam i sto
    // sad"): zaglavlje s imenom datoteke, hero s presudom i sazetkom, i redak s tri gumba. Redak
    // gumba je pritom trazio odluku izmedu "Pregledaj nalaze", "Simuliraj popravak" i "Popravi
    // sigurne stavke", a sva tri vode u isti panel. Sada je jedan list: eyebrow, presuda, sazetak,
    // jedna spojena recenica o dosegu automatike, JEDAN gumb i jedna tekstualna poveznica.
    //
    // REDOSLIJED (ALIGNMENT Z8, popravak drugog kruga): eyebrow -> H1 -> sazetak -> ograda -> gumb
    // + poveznica. Prva izvedba Z8 je izmedu eyebrowa i H1 umetala `cockpit-marks` i
    // `cockpit-caveat`: ograda je time izgledala kao dio identiteta dokumenta, prije nego korisnik
    // uopce procita presudu. Ograda sad stoji ISPOD sazetka, gdje ogranicava upravo procitanu
    // tvrdnju o dosegu automatike; oznake `cockpit-marks` (potvrda profila i razina dokaza) idu uz
    // prsten ocjene, izvan toka teksta, jer su UKRAS NA PRESUDI, ne recenica koju se cita redom.
    '<section class="cockpit-sheet" data-cockpit-verdict-sheet data-cockpit-status="', status.tone,
    '" aria-labelledby="cockpitVerdictTitle">',
    '<div class="cockpit-sheet__lead" data-cockpit-sheet-lead>',
    eyebrowHtml(model),
    '<h2 class="cockpit-verdict-title" id="cockpitVerdictTitle" data-cockpit-verdict-title data-verdict="',
    status.tone, '">', escapeHtml(status.label), '</h2>',
    // SAZETAK JE POSTOJECI MODUL. Ocjena se iz njega ISKLJUCUJE, jer je u listu presude crta
    // prsten desno; da oba crtaju ocjenu, ekran bi nosio dva mjeraca iste stvari.
    findingSummaryHtml(sazetak, escapeHtml, { strop, ocjena: false }),
    caveatHtml(model),
    inspectionLimitHtml(model),
    '<div class="cockpit-sheet__actions">',
    '<button type="button" class="button button-primary cockpit-primary" data-cockpit-primary',
    findingIdAttr(action),
    // `data-cockpit-action` OSTAJE NA ULAZU U POPRAVAK. Redak s tri gumba je nestao, radnje nisu:
    // sest Playwright specova (repair-panel, repair-cta-opens-panel, repair-selection-restore,
    // workspace-a11y, workspace-viewports, ux-dist/critical-path) trazi bas ovaj atribut unutar
    // `#resultCockpit` kao dokaz da ulaz u popravak postoji i da je omogucen.
    action?.kind === 'repair-safe' || action?.kind === 'simulate-repair'
      ? ' data-cockpit-action="' + action.kind + '"'
      : '',
    // `repair-entry` je OZNAKA OPCEG ULAZA U POPRAVAK i po ugovoru stoji na tocno jednom
    // omogucenom gumbu kad god je popravak dostupan; vidi `primaryAction`.
    options.repairAvailable ? ' data-testid="repair-entry"' : '',
    '>', primaryButtonLabel(action, options.uvoz), ' <span aria-hidden="true">&#8594;</span></button>',
    '<button type="button" class="cockpit-link" data-cockpit-action="open-findings">Pregledaj nalaze',
    ' <span aria-hidden="true">&#8595;</span></button>',
    '</div>',
    // Uz `simulate-repair` NEMA druge ograde: da popravci nisu potvrdjeni, kaze vec sazetak iznad.
    options.uvoz
      ? '<p class="cockpit-caveat">Rad je učitan kao PDF, pa ga Lekta provjerava, ali ne mijenja. Nalaze ispravi u programu u kojem je pisan.</p>'
      : '',
    options.uvoz && options.preuzmiUvoz ? UVOZ_PREUZIMANJE : '',
    '</div>',
    // MARKS UZ PRSTEN: `verdictRingHtml` prima model i crta oznake UNUTAR `cockpit-ring-wrap`,
    // ne u listu presude. `cockpit-sheet` ostaje grid od TOCNO dva izravna djeteta (`__lead` i
    // `.cockpit-ring-wrap`); da marks stoji kao trece dijete, dvostupcani raspored bi se raspao.
    verdictRingHtml(sazetak, status.tone, marksHtml(model), model.readiness.authoritative),
    '</section>',
    // STOL ZAMJENJUJE POPIS, ne stoji uz njega. Tri kartice i stol odgovaraju na isto pitanje
    // ("sto prvo"), pa bi jedno ispod drugoga bilo dvostruko citanje istih nalaza.
    '<section class="cockpit-priority', stol ? ' cockpit-priority--stol' : '', live ? ' cockpit-priority--live' : '', '" aria-labelledby="cockpitPriorityTitle">',
    '<div class="cockpit-section-heading"><span class="cockpit-kicker">', stol ? 'Korektorski stol' : 'Prvo pogledajte', '</span>',
    '<h2 id="cockpitPriorityTitle">', stol ? 'Nalaz uz dokument' : 'Najvažniji nalazi', '</h2></div>',
    // Z34 dobiva isti domacin (`data-desk-host`), da ulaz "ima li stola" ostane jedan ugovor.
    stol
      ? `<div data-desk-host${live ? ' data-rl-host' : ''}></div>`
      : sazetak.bezSluzbenihPravila && !model.findings.top.length
        ? '<div class="cockpit-empty">Opća provjera nema što prikazati.</div>'
        : priorityFindingsHtml(model.findings.top, zahvatiMoguci(options), model.readiness.authoritative),
    ignoredFindingsHtml(model.findings.document, model.readiness.authoritative, zanemareniOtvoreni),
    '</section>',
    // SEKUNDARNI LISTOVI: DNA i kategorije u JEDNOM redu ispod stola, prigusenim tonom. Oba su
    // pregled, ne radnja, pa ne smiju tezinom konkurirati presudi i stolu iznad.
    '<div class="cockpit-secondary" data-cockpit-secondary>',
    // Z34: kategorije su jezicci, a DNA je traka stranica, pa ih stol nosi sam.
    options.documentDna && !live ? documentDnaHtml(options.documentDna) : '',
    live ? '' : categorySummaryHtml(model.categories),
    // "Sve provjere (N)" zamjenjuje gumb "Detalji provjere" preko cijele sirine: ista meta
    // (`data-cockpit-advanced`), ali oblik poveznice, jer je to izlaz za manjinu. N je STVARAN
    // broj provjera iz modela; fiksna brojka bi lagala na svakom drugom profilu.
    '<button type="button" class="cockpit-allchecks" data-cockpit-action="advanced" data-cockpit-advanced aria-expanded="',
    advancedOpen ? 'true' : 'false', '">Sve provjere (', escapeHtml(model.signals.totalChecks), ')</button>',
    '</div>',
  ].join('');
  mount.dataset.advancedOpen = String(advancedOpen);
  // Ulaz je JEDAN orkestriran trenutak, ne rasuti efekti: razred se pali u sljedecem kadru pa
  // CSS odradi stagger (papir sjeda, prsteni se iscrtaju, kartice se podijele). Nikakva
  // animacija po elementu iz JS-a i nijedno layout svojstvo; reduced-motion gasi sve u CSS-u.
  const raf = mount.ownerDocument.defaultView?.requestAnimationFrame;
  if (typeof raf === 'function') raf(() => { mount.dataset.entered = 'true'; });
  else mount.dataset.entered = 'true';

  if (stol) {
    const domacin = mount.querySelector<HTMLElement>('[data-desk-host]');
    const montirajStol = (): void => {
      if (!domacin) return;
      const plan = buildRepairPlan(stol.planItems ?? [], model.findings.document, zahvatiMoguci(options));
      drzac._desk = mountDesk(domacin, {
        items: stol.items,
        startIndex: prethodniIndex,
        repairAvailable: zahvatiMoguci(options),
        authoritative: model.readiness.authoritative,
        esc: escapeHtml,
        // Prazan plan se ne nudi: gumb koji vodi na "nema zahvata" je losiji od izostanka gumba.
        planHtml: plan.prazan ? null : repairPlanHtml(plan, escapeHtml),
        plan: plan.prazan ? null : plan,
        // mountDesk odgadja prikaz dok host ne postane vidljiv, ukljucujuci kasniji resize.
        mountDocument: (host, signal) => stol.mountDocument(host, signal),
        onAction: (action, opener) => opener ? options.onAction?.(action, opener) : options.onAction?.(action),
      });
    };
    if (liveRequested && domacin) {
      // Z8 se montira sinkrono i ostaje aktivan; sva orkestracija Z34 živi u lijenom modulu.
      let uvoz = drzac._rlUvoz?.kljuc === kljuc ? drzac._rlUvoz : null;
      if (!live) {
        montirajStol();
        mount.dataset.rlPending = 'true';
        if (!uvoz) {
          const noviUvoz = { kljuc, rok: Date.now() + ROK_Z34_MS, timer: 0 };
          drzac._rlUvoz = noviUvoz;
          noviUvoz.timer = mount.ownerDocument.defaultView?.setTimeout(() => {
            if (drzac._rlUvoz !== noviUvoz) return;
            noviUvoz.timer = 0;
            if (drzac._rlPao?.kljuc === kljuc) return;
            drzac._rlPao = { kljuc, razlog: 'rok' };
            delete mount.dataset.rlPending;
            mount.dataset.rlPovratak = 'rok';
          }, ROK_Z34_MS) ?? 0;
          uvoz = noviUvoz;
        }
      }
      void import('./results-cockpit-live').then(({ upgradeResultCockpit }) => {
        const istekao = drzac._rlPao?.kljuc === kljuc || (uvoz !== null && Date.now() >= uvoz.rok);
        if (drzac._rlToken !== rlToken || istekao) {
          // Kasni prvi import smije ucitati Z34 za buduci rezultat, ali ne preuzeti ovaj Z8.
          upgradeResultCockpit({
            mount, domacin, model, options, desk: stol, live: liveRequested, key: kljuc,
            previousIndex: prethodniIndex, ceiling: strop, loadedMount: montazaZ34,
            isCurrent: () => false,
            setLoadedMount: (mountFn) => { montazaZ34 = mountFn; },
            rerender: () => renderResultsCockpit(mount, model, options),
            cacheOnly: true,
          });
          return;
        }
        upgradeResultCockpit({
          mount,
          domacin,
          model,
          options,
          desk: stol,
          live: liveRequested,
          key: kljuc,
          previousIndex: prethodniIndex,
          ceiling: strop,
          loadedMount: montazaZ34,
          timeoutMs: uvoz ? Math.max(0, uvoz.rok - Date.now()) : ROK_Z34_MS,
          isCurrent: () => drzac._rlToken === rlToken && drzac._rlPao?.kljuc !== kljuc,
          setLoadedMount: (mountFn) => { montazaZ34 = mountFn; },
          rerender: () => renderResultsCockpit(mount, model, options),
        });
      }, () => {
        if (drzac._rlToken !== rlToken) return;
        if (drzac._rlPao?.kljuc === kljuc) return;
        const razlog = uvoz && Date.now() >= uvoz.rok ? 'rok' : 'uvoz';
        drzac._rlPao = { kljuc, razlog };
        if (uvoz && drzac._rlUvoz === uvoz) {
          mount.ownerDocument.defaultView?.clearTimeout(uvoz.timer);
          delete drzac._rlUvoz;
        }
        delete mount.dataset.rlPending;
        mount.dataset.rlPovratak = razlog;
      });
    } else montirajStol();
  }
  // Sinkrona montaza Z34 koja je pala vec je nacrtala potpun Z8 (ugnijezdeni poziv) i povezala ga;
  // vezati slusace i ovdje znacilo bi da svaki klik salje radnju dvaput.
  if (drzac._rlToken !== rlToken) return;

  // DNA salje iste akcije kao kartice nalaza, pa ljuska ne mora znati odakle je klik dosao.
  bindDocumentDna(mount, (action) => options.onAction?.(action));

  mount.querySelector<HTMLButtonElement>('[data-cockpit-primary]')?.addEventListener('click', (event) => {
    // Z34: kad je korisnik promijenio plan na stolu, ulaz u popravak nosi TAJ odabir (T09 ugovor).
    const odabir = action?.kind === 'repair-safe' ? drzac._live?.odabir() ?? null : null;
    if (action) options.onAction?.(action.kind === 'repair-safe' && odabir ? { ...action, ruleIds: odabir } : action, event.currentTarget as HTMLElement);
    else options.onAdvancedToggle?.(true);
  });
  mount.querySelector('[data-uvoz-preuzmi]')?.addEventListener('click', () => options.preuzmiUvoz?.());
  mount.querySelector<HTMLButtonElement>('[data-cockpit-action="open-findings"]')?.addEventListener('click', () => {
    // NALAZI SU NA STOLU. Drugi popis s drugim nazivima razina ostaje samo kad stola nema.
    const stol = mount.querySelector<HTMLElement>('.cockpit-priority--stol');
    if (!stol) { options.onAction?.({ kind: 'open-findings' }); return; }
    stol.scrollIntoView({ block: 'start', behavior: pokretPrigusen(mount.ownerDocument) ? 'auto' : 'smooth' });
    const naslov = stol.querySelector<HTMLElement>('[data-desk-host] h3') ?? stol.querySelector<HTMLElement>('#cockpitPriorityTitle');
    naslov?.setAttribute('tabindex', '-1');
    naslov?.focus({ preventScroll: true });
  });
  mount.querySelector<HTMLButtonElement>('[data-cockpit-advanced]')?.addEventListener('click', () => {
    const next = mount.dataset.advancedOpen !== 'true';
    mount.dataset.advancedOpen = String(next);
    mount.querySelector('[data-cockpit-advanced]')?.setAttribute('aria-expanded', String(next));
    options.onAdvancedToggle?.(next);
  });
  mount.querySelectorAll<HTMLButtonElement>('[data-finding-jump]').forEach((button) => button.addEventListener('click', () => {
    const findingId = button.closest<HTMLElement>('[data-finding-id]')?.dataset.findingId;
    if (findingId) options.onAction?.({ kind: 'preview', findingId });
  }));
  mount.querySelectorAll<HTMLButtonElement>('[data-finding-action]').forEach((button) => button.addEventListener('click', () => {
    const findingId = button.dataset.findingId;
    const kind = button.dataset.findingAction;
    if (!findingId) return;
    if (kind === 'repair') options.onAction?.({ kind: 'repair', findingId }, button);
    else if (kind === 'preview') options.onAction?.({ kind: 'preview', findingId });
    else options.onAdvancedToggle?.(true);
  }));
  mount.querySelectorAll<HTMLButtonElement>('[data-finding-confirm]').forEach((button) => button.addEventListener('click', () => {
    const findingId = button.closest<HTMLElement>('[data-finding-id]')?.dataset.findingId;
    if (findingId) options.onAction?.({ kind: 'confirm', findingId });
  }));
  mount.querySelectorAll<HTMLButtonElement>('[data-finding-ignore]').forEach((button) => button.addEventListener('click', () => {
    button.closest<HTMLElement>('[data-finding-id]')?.querySelector<HTMLElement>('[data-finding-ignore-form]')?.removeAttribute('hidden');
  }));
  mount.querySelectorAll<HTMLButtonElement>('[data-finding-ignore-cancel]').forEach((button) => button.addEventListener('click', () => {
    button.closest<HTMLElement>('[data-finding-ignore-form]')?.setAttribute('hidden', '');
  }));
  mount.querySelectorAll<HTMLButtonElement>('[data-finding-ignore-save]').forEach((button) => button.addEventListener('click', () => {
    const card = button.closest<HTMLElement>('[data-finding-id]');
    const findingId = card?.dataset.findingId;
    const reason = card?.querySelector<HTMLInputElement>('[data-finding-ignore-reason]')?.value.trim() ?? '';
    if (findingId && reason) options.onAction?.({ kind: 'ignore', findingId, reason });
  }));
  mount.querySelectorAll<HTMLButtonElement>('[data-finding-reopen]').forEach((button) => button.addEventListener('click', () => {
    const findingId = button.closest<HTMLElement>('[data-finding-id]')?.dataset.findingId;
    if (!findingId) return;
    options.onAction?.({ kind: 'reopen', findingId });
    // Kokpit se ponovno nacrtao pa je gumb nestao: fokus ide na popis, a bez njega na naslov stola.
    const doc = mount.ownerDocument;
    if (doc.activeElement && doc.activeElement !== doc.body && doc.activeElement.isConnected) return;
    const cilj = mount.querySelector<HTMLElement>('[data-cockpit-ignored] summary') ?? mount.querySelector<HTMLElement>('#cockpitPriorityTitle');
    if (cilj?.id) cilj.tabIndex = -1;
    cilj?.focus();
  }));
}
