import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeFixture, resolveProfile } from '../../src/analysis/golden-entry';
import { installXmlDomParser } from '../../src/docx/xml-dom-install';
import { repairEntriesFor, ensureRepairMapHeavy } from '../../src/profiles/profile-runtime-maps';
import { applyFixers, type FixerRequest } from '../../src/repair/apply-fixers';
import { detectPassRegressions, dropStaleFieldRegressions } from '../../src/analysis/repair-regression';
import { buildDefaultRepairRequests, defaultSelectedItems } from '../../src/repair/default-selection';
import { summarizeRepairOutcome } from '../../src/repair/repair-outcome';
import { CHECK_TITLES } from '../../src/analysis/check-fixer-map';
import { isPaperSizeCheckId, stableCheckId } from '../../src/scoring/check-id-registry';
import { inspectDocxParts } from '../../src/repair/package-integrity';
import { readZip } from '../../src/repair/zip-codec';
import { buildAllRepairableItems } from '../../src/ui/repair-item-assembly';
import { CONTRACT_TEXT_FIXERS, EXEMPT_TEXT_FIXERS, visibleTextContractProblems } from '../helpers/visible-text-contract';
import { corpusSetOf, expectationProvenance, isHoldout, type CorpusSidecar, type ExpectationProvenance } from './corpus-track';

export {
  sidecarAdmitted,
  corpusSetOf,
  witnessIsolationProblems,
  ADMITTED_TRACKS,
  WITNESS_TRACK,
  type CorpusTrack,
  type CorpusSidecar,
  type CorpusSet,
} from './corpus-track';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REAL_CORPUS_ROOT = join(HERE, '..', 'fixtures', 'docx');
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
installXmlDomParser(true);

/**
 * LOKALNI, NECOMMITANI korpus (P1-1).
 *
 * Commitane fixture su anonimne ili sinteticke i ostaju jedini reproducibilan skup za CI. Stvarni
 * studentski radovi se NE commitaju (tudji osobni podaci trajno bi usli u povijest gita, vidi
 * `tests/fixtures/docx/README.md`), pa se drze ovdje i mjere lokalno. U git ide samo REZULTAT
 * mjerenja (`docs/generated/repair-real-corpus.json`), nikad sadrzaj dokumenata.
 *
 * Direktorij je u `.gitignore`. Kad ne postoji, sve radi kao i prije.
 */
export const LOCAL_CORPUS_ROOT = join(HERE, '..', 'fixtures', 'docx-local');

/**
 * Korpus IZVAN stabla (`LEKTA_CORPUS_SOURCE`).
 *
 * Gitignoriran direktorij unutar stabla je jedan `git add -f` daleko od objave, a izmjereno je da
 * je bar jedna datoteka lokalnog korpusa (`_mapping.json`) vec nosila prezimena u citljivom obliku.
 * Zato pseudonimizirani radovi iz `scripts/corpus-ingest.mts` zive izvan repozitorija, a ovdje se
 * samo CITAJU. Kad varijabla nije postavljena, sve radi kao i prije.
 */
export const EXTERNAL_CORPUS_ROOT = process.env.LEKTA_CORPUS_SOURCE
  ? resolve(process.env.LEKTA_CORPUS_SOURCE)
  : null;

export interface RealCorpusManifestEntry {
  documentId: string;
  fileName: string;
  profileId: string;
  /** Direktorij iz kojeg se datoteka cita; omogucuje spajanje commitanog i lokalnog korpusa. */
  root?: string;
  /** Izdvojen za zavrsnu provjeru (T06, 2.2): mjeri se, ali ovjera ga ne broji bez potvrde vlasnika. */
  holdout: boolean;
  /** Tko je zapisao ocekivanja: neovisna osoba prije popravka, ili ih je harness izveo iz analize. */
  expectationProvenance: ExpectationProvenance;
}

export interface RealCorpusResult {
  documentId: string;
  fileName: string;
  profileId: string;
  holdout: boolean;
  expectationProvenance: ExpectationProvenance;
  outcome: 'pass' | 'review' | 'fail' | 'no-op';
  before: { checkCount: number; passCount: number; score: number | null };
  /**
   * SVE provjere kojima se status promijenio, u obliku `id:prije->poslije`.
   *
   * ZASTO OPCENITO, a ne samo regresije. `passRegressionChecks` (dodano ranije) imenuje sto je
   * ispalo iz `pass`, ali ne kaze koliki je NAZIVNIK: koliko je dokumenata tu provjeru uopce imalo
   * bodovanu i koliko ih je zadrzalo. Bez toga se stopa racuna nad krivom populacijom. Izmjereno:
   * `structure.heading.hierarchy` regresira na 4 dokumenta, ali je izlozenih 25, a ne 43
   * promijenjena, jer je za 16 profila ta provjera `informational` (max 0) pa ne moze ni pasti.
   *
   * Biljezi se SAMO promjena, ne cijelo stanje: nepromijenjene provjere su vecina i samo bi
   * napuhale artefakt.
   */
  statusChanges: string[];
  /** Palo pa rijeseno, a nijedna odabrana stavka to nije ciljala: veza stavke na provjeru nedostaje (mora biti prazno). */
  untargetedResolvedChecks: string[];
  after: { checkCount: number; passCount: number; score: number | null } | null;
  beforeEntryCount: number;
  afterEntryCount: number;
  droppedEntryCount: number;
  /** Zapisi koje je fixer DEKLARIRAO uklonjenima (ApplyFixersResult.removedPackageParts) i koji doista nisu u
   *  izlazu. Imenovani, ne prebrojani: to nije gubitak nego popravak, i ne ulazi u droppedEntryCount. */
  removedByFixers: string[];
  offeredFixerIds: string[];
  changedFixerIds: string[];
  /**
   * Ciljane provjere: one koje su PRIJE popravka stvarno padale (`max > 0 && earned < max`) i
   * meta su ZATRAZENOG fixera. Prije se brojalo `matchKeys` SVIH ponudjenih stavki, pa je
   * nazivnik sadrzavao i neprekrsene bodovane stavke (nose `matchKeys`, a `violated: false` ih
   * izbacuje iz zahtjeva) i naslove koje analiza nikad ne emitira. Takav "5 od 18" nije mjerio
   * popravak nego popis ponuda.
   */
  targetedCheckCount: number;
  targetedResolvedCount: number;
  targetedUnresolvedCount: number;
  /** Ciljano automatskim fixerom (bez potvrde) i dalje pada: stvarni jaz motora. */
  autoUnresolvedCount: number;
  /**
   * IMENA tih provjera, ne samo broj. Brojka skriva identitet: popis blokatora citatnih dosjea
   * ostao je 2026-08-31 na 1 dok je jedan otisao a drugi dosao, i samo ga je imenovan popis
   * uhvatio (CLAUDE.md, "provjeri IDENTITET, ne zbroj"). Iza broja 5 ovdje se krilo pet
   * neimenovanih kvarova popravka na stvarnim radovima.
   */
  autoUnresolvedChecks: string[];
  /**
   * Ciljano asistiranom stavkom (u sucelju trazi potvrdu) i dalje pada. Harness ju je PRIMIJENIO,
   * pa je ovo stvaran jaz asistiranog fixera, ne "alat ceka korisnika".
   */
  assistedUnresolvedCount: number;
  /** IMENA asistiranih provjera koje su i nakon primjene ostale crvene. */
  assistedUnresolvedChecks: string[];
  /**
   * Ciljano stavkom koja trazi potvrdu, ali joj je zadani odabir prazan, pa fixer NIJE imao sto
   * primijeniti. Odvojeno od `assistedUnresolvedCount`, jer to nije jaz motora nego cekanje
   * ljudskog odabira. Do 2026-08-29 je ulazilo u isti broj i napuhavalo ga.
   */
  awaitingConfirmationCount: number;
  /** Padalo prije popravka, a nijedna stavka ga ne cilja: izvan granice automatskog popravka. */
  manualOnlyCount: number;
  /**
   * `matchKeys` naslovi koje `stableCheckId` ne prepoznaje. Takav naslov analiza ne emitira, pa
   * je po starom racunu bio TRAJNO "nerazrijesen" i tiho je obarao postotak. Imenuje se umjesto
   * da se broji (isti obrazac kao dva mrtva pravila u `check-fixer-map`).
   */
  unmappedMatchKeys: string[];
  passRegressionCount: number;
  /**
   * IMENA regresiranih provjera, ne samo broj. `detectPassRegressions` vraca listu s identitetom, a
   * harness je do 2026-09-03 odmah radio `.length` i imena bacao. Posljedica je izmjerena: artefakt
   * kaze da su DVIJE provjere regresirale, a koje, ne zna nitko bez ponovnog prolaza kroz 54 stvarna
   * rada. Isti zapis vec imenuje `autoUnresolvedChecks` i `assistedUnresolvedChecks`; ovo samo
   * dosljedno primjenjuje pravilo "imenovano, ne prebrojano".
   */
  passRegressionChecks: string[];
  outputReadable: boolean;
  /**
   * Faza A2 (RE-47 klasa): je li SVAKI XML/rels dio popravljenog paketa well-formed.
   * `outputReadable` iznad provjerava samo da word/document.xml postoji i nije prazan, pa je
   * neispravan settings.xml/footer1.xml/numbering.xml dosad prolazio neprimijeceno.
   */
  packageWellFormed: boolean;
  /** Dijelovi koji su pali strogi skener, s razlogom i offsetom (prazno kad je paket cist). */
  malformedParts: string[];
  secondPassNoOp: boolean;
  /**
   * Je li vrata integriteta odbila isporuku. applyFixers tada vraca ULAZNE bajtove uz prazan
   * changelog, pa bi bez ovog polja odbijen popravak izgledao kao uredan 'no-op': sve ostale
   * tvrdnje (outputReadable, secondPassNoOp, droppedEntryCount, passRegressionCount) prolaze
   * VAKUUMSKI nad neizmijenjenim originalom. Zato je integrityFailure tvrdi 'fail'.
   */
  integrityFailure: string | null;
  manualReviewRequired: boolean;
  manualReviewReasons: string[];
  /**
   * Krsenja ugovora vidljivog teksta po dopustenom skupu promjena (tests/helpers/visible-text-contract.ts).
   * Imenovana, ne prebrojana; neprazan popis obara dokument na `fail`.
   */
  visibleTextProblems: string[];
  error: string | null;
}

export interface RealCorpusReport {
  schemaVersion: 1;
  scope: {
    root: string;
    excludesSynthetic: true;
    contentStored: false;
    localDocumentCount?: number;
    /**
     * Koliko je dokumenata izbaceno jer se isti `documentId` s istim bajtovima pojavio u vise korijena
     * (T83). Samo za mjerenje s lokalnim korpusom; vidi `dedupeManifest`.
     */
    duplicateDocumentCount?: number;
    /**
     * Zbroj CILJANIH provjera nad cijelim skupom, i izricita tvrdnja mjeri li ovaj izvjestaj uopce
     * ucinkovitost popravka.
     *
     * Zasto postoji, izmjereno 2026-09-03: commitani korpus (7 dopustenih fixtura nakon oznacavanja
     * devet sidecara kao `synthetic`) ima NULA ciljanih provjera. Njegove tvrdnje `failCount 0`,
     * `passRegressionCount 0` i `integrityFailureCount 0` su time VAKUUMSKI istinite: nema sto pasti.
     * Isti kod nad stvarnim radovima daje 94 ciljane provjere, 4 pada i 4 regresije.
     *
     * Posljedica nije akademska. Jedina mjera koju CI vrti po konstrukciji ne moze vidjeti regresiju
     * popravka, pa je ona danima stajala neprimijecena; nije je nitko propustio pogledati, nego
     * commitani gard nije sposoban je vidjeti. Zato izvjestaj to sada kaze o sebi, umjesto da
     * nula padova izgleda kao potvrda zdravlja.
     */
    targetedCheckCount: number;
    measuresRepairEffectiveness: boolean;
    detectsRepairRegression: boolean;
  };
  manifest: RealCorpusManifestEntry[];
  results: RealCorpusResult[];
  /**
   * Ishod nad dokumentima koje `sidecarAdmitted` iskljucuje. NIJEDAN potrosac tvrdnji ovo ne cita:
   * `buildCoverageCells` uzima iskljucivo `results`, pa lanac korpus -> matrica -> ledger -> tvrdnje
   * ostaje netaknut. Sluzi iskljucivo detekciji regresije popravka, koju je commitani korpus izgubio
   * kad je devet sidecara oznaceno sintetickima (39 ciljanih provjera -> 0).
   */
  syntheticResults: RealCorpusResult[];
  syntheticSummary: RealCorpusReport['summary'];
  /**
   * SVJEDOCI (T68): Word-autorski dokumenti s namjernim prekrsajima, traka `witness`. Zaseban skup s
   * vlastitim sazetkom i ratchetom; NIJEDAN potrosac tvrdnji ga ne cita, a `results` ga nikad ne sadrzi
   * (gard: `witnessIsolationProblems`, `tests/real-corpus-vacuity.test.ts`). Kljucevi stoje NA KRAJU
   * izvjestaja, pa su postojeca polja artefakta bajt-identicna dok nema nijednog svjedoka.
   */
  witnessResults: WitnessResult[];
  witnessSummary: WitnessSummary;
  summary: {
    documentCount: number;
    passCount: number;
    reviewCount: number;
    failCount: number;
    /** Koliko je dokumenata vrata integriteta odbila (mora biti 0; vidi RealCorpusResult). */
    integrityFailureCount: number;
    noOpCount: number;
    changedDocumentCount: number;
    manualReviewCount: number;
    passRegressionCount: number;
    /** Unija imena kroz cijeli korpus: KOJE provjere popravak igdje obara iz `pass`. */
    passRegressionChecks: string[];
    targetedCheckCount: number;
    targetedResolvedCount: number;
    autoUnresolvedCount: number;
    /** Unija imena kroz cijeli korpus, sortirana: koje provjere popravak NE rjesava nigdje. */
    autoUnresolvedChecks: string[];
    assistedUnresolvedCount: number;
    awaitingConfirmationCount: number;
    manualOnlyCount: number;
    /** Koliko je dokumenata u izdvojenom skupu (T06, 2.2); ovjera ih broji tek uz potvrdu. */
    holdoutCount: number;
    /** Koliko dokumenata ima ocekivanja koja je zapisala neovisna osoba prije popravka (T06, 2.3). */
    independentlyConfirmedCount: number;
  };
}

/** Razlog zbog kojeg ciljana provjera svjedoka smije ostati crvena; bez razloga je jaz motora. */
export type WitnessAssistanceReason =
  /** Stavka trazi potvrdu, harness ju je primijenio, a provjera i dalje pada: korisnik mora pregledati. */
  | 'asistirana-stavka-trazi-rucnu-potvrdu'
  /** Stavka trazi korisnikov odabir, a zadani odabir je prazan, pa fixer nije imao sto primijeniti. */
  | 'ceka-odabir-korisnika';

export interface WitnessResult extends RealCorpusResult {
  /** `checkId`-evi (repair-map) koje je generator NAMJERNO prekrsio, iz sidecara svjedoka. */
  intendedChecks: string[];
  /**
   * Namjerni prekrsaji koje popravak NIJE ciljao: analiza ih nije vidjela kao pad ili ih nijedna stavka
   * ne gadja. Izravan signal da svjedok stvarno vjezba pravilo; prazno je zdravo. Prekrsaj koji gadja
   * stavka u cekanju korisnikova odabira NIJE neciljan: imenovan je u `needsAssistance` s razlogom
   * `ceka-odabir-korisnika` (`witnessUntargeted`).
   */
  intendedUntargeted: string[];
  /** Provjere koje ostaju korisniku, svaka s imenovanim razlogom. */
  needsAssistance: Array<{ checkId: string; reason: WitnessAssistanceReason }>;
  /** Ciljano AUTOMATSKIM fixerom i dalje pada, bez ikakvog razloga: jaz motora (mora biti prazno). */
  unexplainedUnresolved: string[];
  /**
   * UGOVOR PRIJELAZA (pregled #302 R2): za svaki namjerni prekrsaj koji popravak cilja, ocekivani pocetni
   * status iz sidecara (`violations[].expectedBefore`, `fail` ili `warn`) i zavrsni `pass`, kao
   * `checkId:fail->pass`. Poravnanje (justify) analiza ocjenjuje upozorenjem, ne padom; to je zapisano.
   */
  expectedTransitions: string[];
  /** Ocekivani prijelaz koji `statusChanges` ne potvrdjuje, ili prekrsaj bez `expectedBefore` (mora biti prazno). */
  transitionMismatches: string[];
}

export interface WitnessSummary {
  documents: number;
  targetedCheckCount: number;
  resolved: number;
  needsAssistance: number;
  regressions: number;
  /** BROJ dokumenata ciji je drugi prolaz popravka no-op, ne zastavica: prazan skup ne smije dati `true`. */
  secondPassNoOp: number;
  unexplainedUnresolved: number;
  intendedUntargeted: number;
  /** Ugovorni prijelazi po pocetnom statusu (pregled #302 R2); potvrdjeni su kad je `transitionMismatches` 0. */
  failToPass: number;
  warnToPass: number;
  transitionMismatches: number;
}

export type WitnessBeforeStatus = 'fail' | 'warn';

export interface WitnessManifestEntry extends RealCorpusManifestEntry {
  intendedChecks: string[];
  /** `violations[].expectedBefore` iz sidecara; prekrsaj bez valjane vrijednosti ovdje ne postoji. */
  expectedBefore: Record<string, WitnessBeforeStatus>;
}

/** `violations[].expectedBefore` iz sidecara svjedoka; samo `fail` ili `warn`, ostalo se ignorira. */
export function witnessExpectedBefore(metadata: CorpusSidecar): Record<string, WitnessBeforeStatus> {
  const out: Record<string, WitnessBeforeStatus> = {};
  if (!Array.isArray(metadata.violations)) return out;
  for (const v of metadata.violations as unknown[]) {
    if (!v || typeof v !== 'object') continue;
    const { checkId, expectedBefore } = v as { checkId?: unknown; expectedBefore?: unknown };
    if (typeof checkId === 'string' && (expectedBefore === 'fail' || expectedBefore === 'warn')) out[checkId] = expectedBefore;
  }
  return out;
}

/**
 * Ugovorni prijelazi i neslaganja. Za svaki namjerni prekrsaj koji NIJE u `untargeted`: ocekivano je
 * `expectedBefore -> pass`; stvarni prijelaz je onaj zapis iz `statusChanges` (`stabilniId:prije->poslije`)
 * ciji id pogadja `checkId`. Nedostaje li `expectedBefore`, prijelaz ili se razlikuje, to je neslaganje.
 */
export function witnessTransitions(
  intended: readonly string[],
  untargeted: readonly string[],
  expectedBefore: Readonly<Record<string, WitnessBeforeStatus>>,
  statusChanges: readonly string[],
): { expected: string[]; mismatches: string[] } {
  const expected: string[] = [];
  const mismatches: string[] = [];
  const changes = statusChanges.map((c) => {
    const i = c.lastIndexOf(':');
    return { id: c.slice(0, i), change: c.slice(i + 1) };
  });
  for (const checkId of intended) {
    if (untargeted.includes(checkId)) continue;
    const before = expectedBefore[checkId];
    if (!before) { mismatches.push(`${checkId}: sidecar nema expectedBefore`); continue; }
    const want = `${before}->pass`;
    expected.push(`${checkId}:${want}`);
    const got = changes.filter((c) => witnessCheckMatches(checkId, c.id)).map((c) => c.change);
    if (!got.includes(want)) mismatches.push(`${checkId}: ocekivano ${want}, statusChanges ${got.length ? got.join(', ') : 'nema prijelaza'}`);
  }
  return { expected, mismatches };
}

/** `violations[].checkId` iz sidecara svjedoka, jedinstveni i sortirani; nevaljani zapisi se ignoriraju. */
export function witnessIntendedChecks(metadata: CorpusSidecar): string[] {
  if (!Array.isArray(metadata.violations)) return [];
  const ids = (metadata.violations as unknown[])
    .map((v) => (v && typeof v === 'object' ? (v as { checkId?: unknown }).checkId : undefined))
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
  return [...new Set(ids)].sort();
}

/**
 * Pogadja li stabilni id provjere namjerni prekrsaj `checkId` iz repair-mapa. Format papira ima
 * dinamican naslov (`Format stranice A4`, `Format stranice (A4/A3)`), pa se prepoznaje po prefiksu id-a.
 */
export function witnessCheckMatches(checkId: string, stableId: string): boolean {
  if (checkId === 'paper-size') return isPaperSizeCheckId(stableId);
  const title = CHECK_TITLES[checkId];
  return title !== undefined && stableCheckId(title) === stableId;
}

/**
 * Namjerni prekrsaji koje nista ne gadja. `targeted` su ciljane provjere ishoda popravka (automatske i
 * asistirane), `awaiting` provjere ciju stavku harness nije primijenio jer ceka korisnikov odabir; obje
 * su "ciljane s imenovanim ishodom", pa prekrsaj iz bilo koje od njih ne ulazi ovamo.
 */
export function witnessUntargeted(
  intended: readonly string[],
  targeted: readonly string[],
  awaiting: readonly string[],
): string[] {
  const aimed = [...targeted, ...awaiting];
  return intended.filter((checkId) => !aimed.some((id) => witnessCheckMatches(checkId, id)));
}

function sidecarPath(root: string, fileName: string): string {
  return join(root, fileName.replace(/\.docx$/i, '.json'));
}

function manifestEntry(fileName: string, metadata: CorpusSidecar, root: string): RealCorpusManifestEntry {
  return {
    documentId: fileName.replace(/\.docx$/i, ''),
    fileName,
    profileId: metadata.profileId as string,
    root,
    holdout: isHoldout(fileName, metadata),
    expectationProvenance: expectationProvenance(metadata),
  };
}

/**
 * Dokumenti koje `sidecarAdmitted` ISKLJUCUJE (`synthetic: true`), a koji imaju valjan sidecar.
 *
 * Zasto uopce postoje u mjerenju, izmjereno 2026-09-05: oznacavanje devet sidecara kao sintetickih
 * ucinilo je TVRDNJU postenom (`A` = dokazano na stvarnom radu), ali je istovremeno srusilo
 * DETEKCIJU REGRESIJE: commitani korpus je s 39 ciljanih provjera pao na 0, pa su mu `failCount 0` i
 * `passRegressionCount 0` postali vakuumski istiniti.
 *
 * To su dvije razlicite svrhe koje su dijelile jednu zastavicu. Sinteticki dokument NE MOZE
 * potkrijepiti tvrdnju o stvarnom radu, ali savrseno dobro otkriva da je popravak regresirao.
 *
 * Zato se ovdje otkrivaju odvojeno i njihov ishod ide u `syntheticResults`, sestrinski kljuc koji
 * NIJEDAN potrosac tvrdnji ne cita: `buildCoverageCells` uzima iskljucivo `results`, pa lanac
 * korpus -> matrica -> ledger -> tvrdnje ostaje netaknut. Granica je time sacuvana, a CI je vratio
 * ono sto je izgubio.
 */
export function discoverExcludedCorpus(root = REAL_CORPUS_ROOT): RealCorpusManifestEntry[] {
  let files: string[];
  try {
    files = readdirSync(root);
  } catch {
    return [];
  }
  return files
    .filter((f) => f.toLowerCase().endsWith('.docx'))
    .sort()
    .flatMap((fileName) => {
      let metadata: CorpusSidecar = {};
      try {
        metadata = JSON.parse(readFileSync(sidecarPath(root, fileName), 'utf8')) as CorpusSidecar;
      } catch {
        return [];
      }
      // Odluka je `corpusSetOf`, ista za sva tri otkrivanja: svjedok (T68) vise ne pada ovamo.
      if (corpusSetOf(metadata) !== 'synthetic') return [];
      return [manifestEntry(fileName, metadata, root)];
    });
}

/**
 * SVJEDOCI (T68): dokumenti s trakom `witness`. Isti korijeni kao ostala dva otkrivanja, ista odluka
 * (`corpusSetOf`), pa svjedok ne moze zavrsiti ni u `results` ni u `syntheticResults`.
 */
export function discoverWitnessCorpus(root = REAL_CORPUS_ROOT): WitnessManifestEntry[] {
  let files: string[];
  try {
    files = readdirSync(root);
  } catch {
    return [];
  }
  return files
    .filter((f) => f.toLowerCase().endsWith('.docx'))
    .sort()
    .flatMap((fileName) => {
      let metadata: CorpusSidecar = {};
      try {
        metadata = JSON.parse(readFileSync(sidecarPath(root, fileName), 'utf8')) as CorpusSidecar;
      } catch {
        return [];
      }
      if (corpusSetOf(metadata) !== 'witness') return [];
      return [{ ...manifestEntry(fileName, metadata, root), intendedChecks: witnessIntendedChecks(metadata), expectedBefore: witnessExpectedBefore(metadata) }];
    });
}

export function discoverRealCorpus(root = REAL_CORPUS_ROOT): RealCorpusManifestEntry[] {
  let files: string[];
  try {
    files = readdirSync(root);
  } catch {
    return []; // direktorij ne postoji (npr. lokalni korpus na tudjem stroju)
  }
  return files
    .filter((fileName) => /\.docx$/i.test(fileName))
    .sort()
    .flatMap((fileName) => {
      const sidecar = sidecarPath(root, fileName);
      let metadata: CorpusSidecar = {};
      try {
        metadata = JSON.parse(readFileSync(sidecar, 'utf8')) as CorpusSidecar;
      } catch {
        return [];
      }
      if (corpusSetOf(metadata) !== 'results') return [];
      return [manifestEntry(fileName, metadata, root)];
    });
}

/**
 * Provjere kojima se status promijenio, kao `id:prije->poslije`. Identitet je `id`, ne naslov:
 * naslov je hrvatski i prezentacijski, pa bi se usporedba lomila na svakoj promjeni copyja.
 */
function statusChangesOf(
  before: Array<{ id?: string; status?: string }>,
  after: Array<{ id?: string; status?: string }>,
): string[] {
  const prije = new Map(before.filter((c) => c.id).map((c) => [c.id as string, c.status ?? '?']));
  const out: string[] = [];
  for (const c of after) {
    if (!c.id) continue;
    const p = prije.get(c.id);
    if (p !== undefined && p !== (c.status ?? '?')) out.push(`${c.id}:${p}->${c.status ?? '?'}`);
  }
  return out.sort();
}

/**
 * Provjere koje je popravak rijesio, a ishod ih ne pripisuje nijednoj stavci. Sucelje bi takvu provjeru
 * vodilo kao rucni posao, iako ju je alat upravo popravio.
 */
export function untargetedResolvedChecks(statusChanges: readonly string[], targeted: readonly string[]): string[] {
  return statusChanges
    .map((change) => /^(.+):(?:fail|warn)->pass$/.exec(change)?.[1])
    .filter((id): id is string => id !== undefined && !targeted.includes(id));
}

function checkPassCount(checks: Array<{ status?: string }>): number {
  return checks.filter((check) => check.status === 'pass').length;
}

function scoreOf(result: { score?: unknown }): number | null {
  return typeof result.score === 'number' && Number.isFinite(result.score) ? result.score : null;
}

/**
 * Otisak vidljivog teksta. Odlomak samo od razmaka nije tekst: `empty-paragraph-fixer` ga smije ukloniti, pa se
 * takvi odlomci preskacu. Razmak u odlomku koji ima ijedan drugi znak i dalje se broji.
 */
export function corpusTextFingerprint(entries: Array<{ name: string; data: Uint8Array }>): string {
  const text = entries
    .filter((entry) => entry.name === 'word/document.xml' || entry.name === 'word/footnotes.xml')
    .map((entry) => new TextDecoder().decode(entry.data))
    .join('\n')
    .replace(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g, '$1')
    .split('</w:p>')
    .map((paragraph) => paragraph.replace(/<[^>]+>/g, ''))
    .filter((paragraph) => paragraph.trim() !== '')
    .join('')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Zapisi iz ulaza kojih nema u izlazu, podijeljeni na DEKLARIRANE (fixer ih je prijavio kao uklonjene) i
 * IZGUBLJENE (nitko ih nije prijavio). Samo drugo je kvar. Deklaracija bez stvarnog uklanjanja se ne broji
 * nikamo: zapis je i dalje tu.
 */
export function classifyMissingEntries(
  beforeNames: readonly string[],
  afterNames: ReadonlySet<string>,
  declaredRemoved: readonly string[],
): { dropped: string[]; removedByFixers: string[] } {
  const declared = new Set(declaredRemoved);
  const missing = beforeNames.filter((name) => !afterNames.has(name));
  return {
    dropped: missing.filter((name) => !declared.has(name)),
    removedByFixers: missing.filter((name) => declared.has(name)),
  };
}

/** Ishod jednog dokumenta plus imena koja `RealCorpusResult` ne serijalizira (treba ih samo skup svjedoka). */
export interface RunDetail {
  result: RealCorpusResult;
  targeted: string[];
  awaitingConfirmation: string[];
  /** Provjere PRIJE popravka i popravljeni bajtovi, za `scripts/skupno-testiranje-radnik.mts`; `null` kad je obrada pukla. */
  beforeChecks: Array<{ id?: string; status?: string; max?: number }> | null;
  repairedBytes: Uint8Array | null;
  /** `allowed` znaci da je tekst promijenio fixer koji to po ugovoru smije (src/repair/CLAUDE.md). */
  textChange: 'none' | 'allowed' | 'unexpected' | null;
}

/** Slozeni profil i postavke koje analiza dobiva umjesto sirovog `resolveProfile`. */
export interface RunOverride {
  profile: Record<string, unknown>;
  settings: Record<string, unknown>;
}

async function runOne(entry: RealCorpusManifestEntry, root: string, outputDir?: string): Promise<RealCorpusResult> {
  return (await runOneDetailed(entry, root, outputDir)).result;
}

export async function runOneDetailed(entry: RealCorpusManifestEntry, root: string, outputDir?: string, override?: RunOverride): Promise<RunDetail> {
  const base = {
    documentId: entry.documentId,
    fileName: entry.fileName,
    profileId: entry.profileId,
    holdout: entry.holdout,
    expectationProvenance: entry.expectationProvenance,
    outcome: 'fail' as const,
    before: { checkCount: 0, passCount: 0, score: null },
    after: null,
    beforeEntryCount: 0,
    afterEntryCount: 0,
    droppedEntryCount: 0,
    removedByFixers: [],
    offeredFixerIds: [],
    changedFixerIds: [],
    targetedCheckCount: 0,
    targetedResolvedCount: 0,
    targetedUnresolvedCount: 0,
    autoUnresolvedCount: 0,
    autoUnresolvedChecks: [] as string[],
    assistedUnresolvedCount: 0,
    assistedUnresolvedChecks: [] as string[],
    awaitingConfirmationCount: 0,
    manualOnlyCount: 0,
    unmappedMatchKeys: [] as string[],
    untargetedResolvedChecks: [] as string[],
    passRegressionCount: 0,
    passRegressionChecks: [] as string[],
    outputReadable: false,
    packageWellFormed: false,
    malformedParts: [] as string[],
    secondPassNoOp: false,
    integrityFailure: null as string | null,
    manualReviewRequired: false,
    manualReviewReasons: [] as string[],
    visibleTextProblems: [] as string[],
    error: null as string | null,
  };

  try {
    const bytes = new Uint8Array(readFileSync(join(root, entry.fileName)));
    const beforeFile = new File([bytes], entry.fileName, { type: DOCX_MIME });
    const before = await analyzeFixture(beforeFile, { profileId: entry.profileId, ...override });
    const profile = override?.profile ?? resolveProfile(entry.profileId);
    // ISTI sastavljac koji koristi sucelje (src/ui/repair-item-assembly.ts). Prije je harness
    // zvao samo dva graditelja, pa je mjerio uzu povrsinu od one koju korisnik stvarno dobije:
    // sirenje korpusa s 12 na 50 stvarnih radova nije pomaklo pokrivenost s 4 fixera jer
    // numeriranje, sadrzaj, naslovnica, natpisi, bibliografija i sekcije nikad nisu ni ponudjeni.
    // "ISTI" je istina tek od E2 (2026-09-12): do tada je app.ts imao vlastiti inline sastav koji se
    // od modula razlikovao u redoslijedu i clanstvu (gard: tests/repair-item-assembly-single-source).
    // Stavke koje mijenjaju tekst ostaju u ponudi. Bez zasebnog pristanka ne ulaze
    // u zadani odabir, jednako kao u sučelju.
    const items = buildAllRepairableItems({
      result: before,
      profile,
      entries: repairEntriesFor(entry.profileId),
      titleTemplate: null, // naslovnica trazi odabir predloska (UI korak), pa je izvan mjerenja
    });
    // Zadani odabir i dubinska primjena moraju pratiti panel. Preporuke i napredni
    // zahvati s potvrdom ostaju isključeni dok ih korisnik izričito ne odabere.
    const selected = defaultSelectedItems(items);
    const requests: FixerRequest[] = buildDefaultRepairRequests(items);
    const beforeEntries = await readZip(bytes);
    const beforeText = corpusTextFingerprint(beforeEntries);
    const applied = await applyFixers(bytes, requests);
    const afterEntries = await readZip(applied.docxBytes);
    const afterNames = new Set(afterEntries.map((item) => item.name));
    // Deklarirano uklanjanje (removedPackageParts) NIJE izgubljen zapis. Izmjereno 2026-09-05 na 95 stvarnih
    // radova: 15 padova, svih 15 isti potpis, prazan `word/comments.xml` koji je final-document-inspector
    // uklonio i to prijavio; vrata integriteta i strukture su prosla. Mjera je brojala popravak kao gubitak.
    const missing = classifyMissingEntries(
      beforeEntries.map((item) => item.name),
      afterNames,
      applied.removedPackageParts ?? [],
    );
    const droppedEntryCount = missing.dropped.length;
    const outputReadable = afterEntries.some((item) => item.name === 'word/document.xml' && item.data.length > 0);
    const malformedParts = inspectDocxParts(afterEntries)
      .filter((part) => !part.ok)
      .map((part) => `${part.part}: ${part.problem} (offset ${part.offset})`);
    const afterFile = new File([applied.docxBytes], `${entry.documentId}-repaired.docx`, { type: DOCX_MIME });
    const after = await analyzeFixture(afterFile, { profileId: entry.profileId, ...override });
    const afterText = corpusTextFingerprint(afterEntries);
    // ISTI izracun koji koristi sucelje (src/repair/repair-outcome.ts), da se dva prikaza
    // istog ishoda ne mogu razici.
    const outcome = summarizeRepairOutcome({
      before: before.checks ?? [],
      after: after.checks ?? [],
      selected,
    });
    const unresolved = outcome.unresolved.length;

    // Ista funkcija koju koristi produkcija (kljuca po stabilnom id-u, fallback naslov),
    // umjesto vlastite kopije logike koja je znala izracunati isto na svoj nacin.
    // Ustajalo TOC polje nije steta: Word ga regenerira pri otvaranju (vidi dropStaleFieldRegressions).
    const regressionList = dropStaleFieldRegressions(
      detectPassRegressions(before.checks ?? [], after.checks ?? []),
      after,
    );
    const regressions = regressionList.length;
    const second = await applyFixers(applied.docxBytes, requests);
    const secondPassNoOp = second.changelog.length === 0 && second.docxBytes === applied.docxBytes;
    const changed = applied.changelog.length > 0;
    const manualReviewReasons = [
      ...(changed ? ['vizualno-provjeriti-promjene-u-Wordu-ili-LibreOfficeu'] : []),
      ...(unresolved ? ['ciljani-check-nije-u-potpunosti-riješen'] : []),
      ...(items.some((item) => item.requiresConfirmation) ? ['postoji-asistirana-stavka-koja-traži-potvrdu'] : []),
    ];
    const integrityFailure = applied.integrityFailure
      ? `${applied.integrityFailure.part}: ${applied.integrityFailure.problem}`
      : null;
    // TEST VIDLJIVOG TEKSTA (CLAUDE.md): popravak ne smije promijeniti tekst koji korisnik vidi.
    // Cetiri mehanizma to SMIJU i to je namjerno, jer su format a ne argumentacija: velika slova
    // naslova, hrvatska tehnicka tipografija, kanonizacija DOI-ja i polje sadrzaja (tekst sadrzaja
    // GENERIRA Word iz polja, nije autorov). Bez izuzeca harness prijavljuje lazni pad.
    const changedFixerIds = [...new Set(applied.changelog.map((change) => change.fixerId))];
    /**
     * `required-section-fixer` je dodan 2026-08-30, uz odluku vlasnika.
     *
     * Umece ISKLJUCIVO naslov koji propisuje verificirano pravilo profila (`required-section-rules`
     * sa `sourceId`, `sourcePage` i doslovnim citatom), nikakav sadrzaj: izmjereno na
     * `local-36-diplomski` razlika je 25 znakova, i to naslov "kljucne rijeci / keywords". Rezervirani
     * tekst i komentar se umecu samo kad ih profil izricito trazi, i stavka uvijek trazi izricitu
     * korisnikovu potvrdu (`requiresConfirmation: true`).
     *
     * Granica ostaje ista: umece se natpis koji je fakultet sam propisao, nikad recenica rada.
     */
    /**
     * `croatian-typography-fixer` i `bibliography-repair-fixer` vise NISU izuzeti za cijeli dokument
     * (audit placenog popravka, 2026-12-09): izuzece je skrivalo "1,5" -> "1, 5", "d.o.o." ->
     * "d. o. o." i "u .doc" -> "u.doc". Njihova promjena se provjerava po dopustenom skupu
     * (`visibleTextContractProblems`); izuzeti ostaju samo fixeri s vlastitom semantikom teksta.
     */
    const textChangeAllowed = changedFixerIds.some((id) => EXEMPT_TEXT_FIXERS.has(id) || CONTRACT_TEXT_FIXERS.has(id));
    const documentXmlOf = (entries: Array<{ name: string; data: Uint8Array }>) =>
      new TextDecoder().decode(entries.find((item) => item.name === 'word/document.xml')?.data ?? new Uint8Array());
    const typographyParams = requests.find((request) => request.fixerId === 'croatian-typography-fixer')?.params as { categories?: Array<{ category?: unknown }> } | undefined;
    const bibliographyParams = requests.find((request) => request.fixerId === 'bibliography-repair-fixer')?.params as { entries?: Array<{ paragraphIndices?: unknown }>; suffixes?: Array<{ citationParagraphIndices?: unknown }> } | undefined;
    const visibleTextProblems = visibleTextContractProblems({
      beforeXml: documentXmlOf(beforeEntries),
      afterXml: documentXmlOf(afterEntries),
      changedFixerIds,
      typographyCategories: (typographyParams?.categories ?? []).map((category) => String(category.category)),
      bibliographyParagraphs: [
        ...(bibliographyParams?.entries ?? []).flatMap((entry) => (Array.isArray(entry.paragraphIndices) ? entry.paragraphIndices.map(Number) : [])),
        ...(bibliographyParams?.suffixes ?? []).flatMap((suffix) => (Array.isArray(suffix.citationParagraphIndices) ? suffix.citationParagraphIndices.map(Number) : [])),
      ],
    });
    const unexpectedTextChange = (beforeText !== afterText && !textChangeAllowed) || visibleTextProblems.length > 0;
    const finalResult: RealCorpusResult = {
      ...base,
      /**
       * `pass` je do sada bio NEDOSTIZAN: izraz je glasio `unresolved ? 'review' : changed ?
       * 'review' : 'no-op'`, pa je svaki promijenjen dokument zavrsavao na `review` i
       * `passCount` je uvijek bio 0. "Gotovo je kada svi prolaze" time nije imalo definiciju.
       *
       * Sada: `pass` znaci da je bilo sto mjeriti (barem jedna ciljana provjera je padala) i da
       * je sve ciljano razrijeseno, bez regresije i uz ispravan paket. Dokument koji se
       * promijenio a nije imao nijednu ciljanu provjeru ostaje `review`, jer je promjena
       * stvarna ali je nijedan bodovan check ne potvrdjuje.
       *
       * `manualReviewRequired` je ODVOJEN od ovoga: strojni `pass` ne ukida vizualni pregled u
       * Wordu ili LibreOfficeu (Tier 1.5/2), on je i dalje uvjet za razinu A u ledgeru.
       */
      outcome: integrityFailure || regressions || !outputReadable || malformedParts.length > 0 || droppedEntryCount > 0 || !secondPassNoOp || unexpectedTextChange
        ? 'fail'
        : unresolved > 0
          ? 'review'
          : outcome.targeted.length > 0
            ? 'pass'
            : changed
              ? 'review'
              : 'no-op',
      before: { checkCount: before.checks?.length ?? 0, passCount: checkPassCount(before.checks ?? []), score: scoreOf(before) },
      statusChanges: statusChangesOf(before.checks ?? [], after.checks ?? []),
      untargetedResolvedChecks: untargetedResolvedChecks(statusChangesOf(before.checks ?? [], after.checks ?? []), [...outcome.targeted, ...outcome.awaitingConfirmation]),
      after: { checkCount: after.checks?.length ?? 0, passCount: checkPassCount(after.checks ?? []), score: scoreOf(after) },
      beforeEntryCount: beforeEntries.length,
      afterEntryCount: afterEntries.length,
      droppedEntryCount,
      removedByFixers: missing.removedByFixers,
      offeredFixerIds: [...new Set(items.map((item) => item.fixerId))],
      changedFixerIds,
      targetedCheckCount: outcome.targeted.length,
      targetedResolvedCount: outcome.resolved.length,
      targetedUnresolvedCount: unresolved,
      autoUnresolvedCount: outcome.autoUnresolved.length,
      autoUnresolvedChecks: outcome.autoUnresolved,
      assistedUnresolvedCount: outcome.assistedUnresolved.length,
      assistedUnresolvedChecks: outcome.assistedUnresolved,
      awaitingConfirmationCount: outcome.awaitingConfirmation.length,
      manualOnlyCount: outcome.manualOnly.length,
      unmappedMatchKeys: outcome.unmappedMatchKeys,
      passRegressionCount: regressions,
      passRegressionChecks: regressionList.map((r) => r.id ?? r.title).sort(),
      outputReadable,
      packageWellFormed: malformedParts.length === 0,
      malformedParts,
      secondPassNoOp,
      integrityFailure,
      manualReviewRequired: manualReviewReasons.length > 0,
      manualReviewReasons,
      visibleTextProblems,
      error: null,
    };
    if (outputDir && finalResult.manualReviewRequired && changed) {
      writeFileSync(join(outputDir, `${entry.documentId}__repaired.docx`), applied.docxBytes);
    }
    return {
      result: finalResult,
      targeted: outcome.targeted,
      awaitingConfirmation: outcome.awaitingConfirmation,
      beforeChecks: before.checks ?? [],
      repairedBytes: applied.docxBytes,
      textChange: unexpectedTextChange ? 'unexpected' : beforeText !== afterText ? 'allowed' : 'none',
    };
  } catch (error) {
    return {
      result: { ...base, error: error instanceof Error ? error.message : String(error) },
      targeted: [],
      awaitingConfirmation: [],
      beforeChecks: null,
      repairedBytes: null,
      textChange: null,
    };
  }
}

/**
 * Svjedok se mjeri ISTIM `runOneDetailed` kao stvarni rad; dodaje se samo ono sto zna sidecar
 * svjedoka, a obican rad ne: koja su pravila namjerno prekrsena.
 */
async function runWitness(entry: WitnessManifestEntry, root: string): Promise<WitnessResult> {
  const { result, targeted, awaitingConfirmation } = await runOneDetailed(entry, root);
  const intendedUntargeted = witnessUntargeted(entry.intendedChecks, targeted, awaitingConfirmation);
  const prijelazi = witnessTransitions(entry.intendedChecks, intendedUntargeted, entry.expectedBefore ?? {}, result.statusChanges);
  return {
    ...result,
    intendedChecks: entry.intendedChecks,
    intendedUntargeted,
    expectedTransitions: prijelazi.expected,
    transitionMismatches: prijelazi.mismatches,
    needsAssistance: [
      ...result.assistedUnresolvedChecks.map((checkId) => ({ checkId, reason: 'asistirana-stavka-trazi-rucnu-potvrdu' as const })),
      ...awaitingConfirmation.map((checkId) => ({ checkId, reason: 'ceka-odabir-korisnika' as const })),
    ],
    unexplainedUnresolved: [...result.autoUnresolvedChecks],
  };
}

/** Sazetak skupa svjedoka: isti zbrojevi istih polja koje `summarizeResults` racuna za realni skup. */
export function summarizeWitnesses(results: readonly WitnessResult[]): WitnessSummary {
  return {
    documents: results.length,
    targetedCheckCount: results.reduce((n, r) => n + r.targetedCheckCount, 0),
    resolved: results.reduce((n, r) => n + r.targetedResolvedCount, 0),
    needsAssistance: results.reduce((n, r) => n + r.needsAssistance.length, 0),
    regressions: results.reduce((n, r) => n + r.passRegressionCount, 0),
    secondPassNoOp: results.filter((r) => r.secondPassNoOp).length,
    unexplainedUnresolved: results.reduce((n, r) => n + r.unexplainedUnresolved.length, 0),
    intendedUntargeted: results.reduce((n, r) => n + r.intendedUntargeted.length, 0),
    failToPass: results.reduce((n, r) => n + r.expectedTransitions.filter((t) => t.endsWith(':fail->pass')).length, 0),
    warnToPass: results.reduce((n, r) => n + r.expectedTransitions.filter((t) => t.endsWith(':warn->pass')).length, 0),
    transitionMismatches: results.reduce((n, r) => n + r.transitionMismatches.length, 0),
  };
}

/**
 * Putanja relativna korijenu repozitorija, s kosim crtama, za SERIJALIZIRANI izvjestaj.
 *
 * `manifest[].root` je apsolutan jer se iz njega stvarno cita s diska. Kad je takav zavrsio u
 * commitanom `docs/generated/repair-real-corpus.json`, artefakt je postao vezan uz JEDAN stroj:
 * lokalno je pisalo `C:\Users\...`, a CI racunao `/home/runner/...`, pa `toEqual` nije mogao
 * proci nigdje osim ondje gdje je generiran. Test je zato bio zelen lokalno i crven u CI-ju bez
 * ijedne stvarne razlike u ponasanju popravka.
 */
function repoRelative(absolute: string): string {
  return relative(join(HERE, '..', '..'), absolute).split(sep).join('/');
}

/**
 * OGRANICEN PARALELIZAM. `Promise.all` nad cijelim manifestom je pokretao analizu i popravak SVIH dokumenata
 * odjednom; izmjereno 2026-09-10: 128 lokalnih + 187 vanjskih radova srusilo je Node s "heap out of memory"
 * (mark-compacts near heap limit) na stroju s 8 GB, a 54 dokumenta su prolazila. Redoslijed rezultata ostaje
 * redoslijed manifesta, pa se artefakt ne mijenja; mijenja se samo koliko dokumenata zivi u memoriji odjednom.
 * `LEKTA_CORPUS_CONCURRENCY` postoji za mjerenje, ne za zaobilazenje: zadano 4 je ispod broja jezgri.
 */
export const CORPUS_CONCURRENCY = Math.max(1, Number(process.env.LEKTA_CORPUS_CONCURRENCY) || 4);

export async function mapLimited<T, R>(items: readonly T[], fn: (item: T) => Promise<R>, limit = CORPUS_CONCURRENCY): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Sazetak nad BILO KOJIM skupom rezultata; dijele ga dopusteni i iskljuceni korpus. */
function summarizeResults(results: RealCorpusResult[]): RealCorpusReport['summary'] {
  return {
    documentCount: results.length,
    passCount: results.filter((result) => result.outcome === 'pass').length,
    reviewCount: results.filter((result) => result.outcome === 'review').length,
    failCount: results.filter((result) => result.outcome === 'fail').length,
    integrityFailureCount: results.filter((result) => result.integrityFailure !== null).length,
    noOpCount: results.filter((result) => result.outcome === 'no-op').length,
    changedDocumentCount: results.filter((result) => result.changedFixerIds.length > 0).length,
    manualReviewCount: results.filter((result) => result.manualReviewRequired).length,
    passRegressionCount: results.reduce((total, result) => total + result.passRegressionCount, 0),
    passRegressionChecks: [...new Set(results.flatMap((result) => result.passRegressionChecks))].sort(),
    targetedCheckCount: results.reduce((total, result) => total + result.targetedCheckCount, 0),
    targetedResolvedCount: results.reduce((total, result) => total + result.targetedResolvedCount, 0),
    autoUnresolvedCount: results.reduce((total, result) => total + result.autoUnresolvedCount, 0),
    autoUnresolvedChecks: [...new Set(results.flatMap((result) => result.autoUnresolvedChecks))].sort(),
    assistedUnresolvedCount: results.reduce((total, result) => total + result.assistedUnresolvedCount, 0),
    awaitingConfirmationCount: results.reduce((total, result) => total + result.awaitingConfirmationCount, 0),
    manualOnlyCount: results.reduce((total, result) => total + result.manualOnlyCount, 0),
    holdoutCount: results.filter((result) => result.holdout).length,
    independentlyConfirmedCount: results.filter((result) => result.expectationProvenance === 'independent').length,
  };
}

export interface ManifestDuplicate {
  documentId: string;
  /** Korijen cija je kopija zadrzana, pa korijeni izbacenih kopija, tim redom. */
  roots: string[];
}

/**
 * JEDAN DOKUMENT, JEDAN GLAS (T83).
 *
 * Zasto postoji, izmjereno 2026-09-27 na radnoj stanici: `tests/fixtures/docx-local` (127 radova) i
 * vanjski korpus iz `LEKTA_CORPUS_SOURCE` (`03-ingest`, 187) dijele 102 ista `documentId`-a, i sva
 * 102 su bajt po bajt ista datoteka. Manifest je bio obican spoj triju popisa, pa se svaki od njih
 * mjerio dvaput: mjerenje je javljalo 321 dokument, a razlicitih je 219. Potpisana ovjera od 10. 9.
 * nosi isti zbroj 321, dakle i ona je dvostruko brojala; `documentCount` i `cleanCount` po skupini
 * bili su napuhani, a da nista nije palo.
 *
 * Pravilo: zadrzava se prva pojava (redom commitani, `docx-local`, vanjski korijen). Kopija s istim
 * bajtovima i istim metapodacima (profil, izdvojeni skup, porijeklo ocekivanja) je duplikat i broji se
 * u `duplicates`. Sve ostalo nije duplikat nego kvar podataka, pa BACA:
 * - isti `documentId` s razlicitim sadrzajem ili metapodacima: tiho odabrati jednu verziju znacilo bi
 *   mjeriti dokument koji mozda nije onaj na koji se ovjera poziva, a redoslijed korijena bi odlucivao
 *   je li rad izdvojen (Codex #185, T83-02);
 * - isti bajtovi pod razlicitim `documentId`-ovima: isti rad bi opet ulazio dvaput, samo pod drugim
 *   imenom (Codex #185, T83-01). U korpusu 27. 9. takvih nema (0 od 335 datoteka), gard je preventivan.
 */
export function dedupeManifest(
  entries: RealCorpusManifestEntry[],
  readBytes: (entry: RealCorpusManifestEntry) => Uint8Array = (entry) =>
    readFileSync(join(entry.root ?? REAL_CORPUS_ROOT, entry.fileName)),
): { entries: RealCorpusManifestEntry[]; duplicates: ManifestDuplicate[] } {
  const kept = new Map<string, { entry: RealCorpusManifestEntry; digest: string }>();
  const byDigest = new Map<string, string>();
  const duplicates = new Map<string, ManifestDuplicate>();
  const out: RealCorpusManifestEntry[] = [];
  const digestOf = (entry: RealCorpusManifestEntry) => createHash('sha256').update(readBytes(entry)).digest('hex');
  for (const entry of entries) {
    const digest = digestOf(entry);
    const first = kept.get(entry.documentId);
    if (!first) {
      const otherId = byDigest.get(digest);
      if (otherId !== undefined) {
        throw new Error(
          `Korpus: isti sadrzaj postoji pod documentId ${otherId} i ${entry.documentId}; ` +
          'isti rad pod dva imena broji se dvaput, pa se mjerenje ne izvodi.',
        );
      }
      byDigest.set(digest, entry.documentId);
      kept.set(entry.documentId, { entry, digest });
      out.push(entry);
      continue;
    }
    const a = first.entry;
    if (
      digest !== first.digest ||
      entry.profileId !== a.profileId ||
      entry.holdout !== a.holdout ||
      entry.expectationProvenance !== a.expectationProvenance
    ) {
      throw new Error(
        `Korpus: documentId ${entry.documentId} postoji u vise korijena s razlicitim sadrzajem ili metapodacima ` +
        '(profil, izdvojeni skup, porijeklo ocekivanja); mjerenje se ne izvodi dok se ne razrijesi koja je verzija prava.',
      );
    }
    const dup = duplicates.get(entry.documentId) ?? { documentId: entry.documentId, roots: [first.entry.root ?? ''] };
    dup.roots.push(entry.root ?? '');
    duplicates.set(entry.documentId, dup);
  }
  return { entries: out, duplicates: [...duplicates.values()] };
}

export async function runRealCorpus(
  root = REAL_CORPUS_ROOT,
  options: {
    outputDir?: string;
    includeLocal?: boolean;
    /** Za test kroz stvarno mjerenje (T83-06); produkcija koristi `LOCAL_CORPUS_ROOT` i `LEKTA_CORPUS_SOURCE`. */
    localRoot?: string;
    externalRoot?: string | null;
  } = {},
): Promise<RealCorpusReport> {
  // Lokalni korpus se DODAJE commitanom, ne zamjenjuje ga: mjerenje mora obuhvatiti i anonimne
  // fixture koje CI vidi i stvarne radove koji nikad ne napustaju disk.
  const localRoot = options.localRoot ?? LOCAL_CORPUS_ROOT;
  const externalRoot = options.externalRoot === undefined ? EXTERNAL_CORPUS_ROOT : options.externalRoot;
  await ensureRepairMapHeavy();
  const { entries: manifest, duplicates } = dedupeManifest([
    ...discoverRealCorpus(root),
    ...(options.includeLocal ? discoverRealCorpus(localRoot) : []),
    ...(options.includeLocal && externalRoot ? discoverRealCorpus(externalRoot) : []),
  ]);
  if (options.outputDir) mkdirSync(options.outputDir, { recursive: true });
  const results = await mapLimited(manifest, (entry) => runOne(entry, entry.root ?? root, options.outputDir));
  // Iskljuceni (sinteticki) idu ZASEBNO i bez `outputDir`: sluze detekciji regresije, ne dokazu.
  const { entries: excluded } = dedupeManifest([
    ...discoverExcludedCorpus(root),
    ...(options.includeLocal ? discoverExcludedCorpus(localRoot) : []),
  ]);
  const syntheticResults = await mapLimited(excluded, (entry) => runOne(entry, entry.root ?? root));
  // Svjedoci (T68) idu u TRECI skup, takodjer bez `outputDir`: nikad u `results`, nikad u matricu.
  const witnessManifest = [
    ...discoverWitnessCorpus(root),
    ...(options.includeLocal ? discoverWitnessCorpus(localRoot) : []),
  ];
  const { entries: witnessEntries } = dedupeManifest(witnessManifest);
  // Prva pojava vrijedi, kao u `dedupeManifest` (otuda obrnuti redoslijed pri gradnji mape).
  const intendedById = new Map([...witnessManifest].reverse().map((entry) => [entry.documentId, entry.intendedChecks]));
  const witnessResults = await mapLimited(witnessEntries, (entry) =>
    runWitness({ ...entry, intendedChecks: intendedById.get(entry.documentId) ?? [] }, entry.root ?? root),
  );
  const localCount = options.includeLocal
    ? manifest.filter((entry) => entry.root !== undefined && resolve(entry.root) !== resolve(root)).length
    : 0;
  return {
    schemaVersion: 1,
    scope: {
      root: localCount ? 'tests/fixtures/docx + tests/fixtures/docx-local' : 'tests/fixtures/docx',
      excludesSynthetic: true,
      contentStored: false,
      ...(localCount ? { localDocumentCount: localCount } : {}),
      ...(options.includeLocal
        ? { duplicateDocumentCount: duplicates.reduce((n, d) => n + d.roots.length - 1, 0) }
        : {}),
      targetedCheckCount: results.reduce((total, result) => total + result.targetedCheckCount, 0),
      measuresRepairEffectiveness: results.some((result) => result.targetedCheckCount > 0),
      /**
       * Moze li ovaj izvjestaj UOPCE otkriti regresiju popravka, bez obzira na to smije li njome
       * potkrijepiti tvrdnju. Racuna se nad OBA skupa: sinteticki dokument ne dokazuje nista o
       * stvarnom radu, ali savrseno dobro pokazuje da je popravak prestao raditi.
       *
       * Do 2026-09-05 su te dvije stvari dijelile jednu zastavicu, pa je postenije oznacavanje
       * sidecara usput oslijepilo CI: 39 ciljanih provjera palo je na 0.
       */
      detectsRepairRegression:
        results.some((r) => r.targetedCheckCount > 0) || syntheticResults.some((r) => r.targetedCheckCount > 0),
    },
    // Serijalizira se REPO-RELATIVNA putanja; apsolutna bi izvjestaj vezala uz jedan stroj.
    manifest: manifest.map((entry) => ({ ...entry, ...(entry.root ? { root: repoRelative(entry.root) } : {}) })),
    results,
    summary: summarizeResults(results),
    syntheticResults,
    syntheticSummary: summarizeResults(syntheticResults),
    witnessResults,
    witnessSummary: summarizeWitnesses(witnessResults),
  };
}
