/**
 * Cista, DOM-free jezgra detekcije profila iz teksta dokumenta (BL-P0-05-8). Izvucena iz app.ts
 * (detectDocxContext) da bude jedinicno testabilna i da detekcija POKUSAVA sve institucije kataloga,
 * ne samo unizg. NE ulazi u analyzeDocx ni golden-entry (golden koristi fiksne profile), pa je bez
 * golden rizika: ovo je iskljucivo pred-popunjavanje UI izbornika, uvijek ispravljivo.
 */
import { detectTitleWorkTypeMarker } from '../report/work-title';
import { detectWords, phraseOccurs, wordsMatch } from './detect-words';
import { detectUnitOnCover, type CoverUnit } from './unit-detect';

export { detectWords };

export interface DetectUnit extends CoverUnit {
  programs?: string[];
}

export interface DetectedContext {
  institutionId: string | null;
  institutionName: string | null;
  unitId: string;
  unitName: string;
  program: string | null;
  workType: string | null;
  /**
   * Jedinica je PRETPOSTAVLJENA: ime dijeli vise sveucilista (ili mu fakultet pripada samo bez grada),
   * a naslovnica ne kaze koje. Izbornik se smije pretpopuniti, ali `isConfidentDetection` ne preskace
   * pitanje korisniku.
   */
  unitAssumed?: true;
  /** Odsjek ili predmet koji naslovnica doslovno imenuje. */
  departmentId?: string;
}

/**
 * Razina studija iz naziva ili teksta. "Preddiplomski" i "prijediplomski" su ISTA razina zapisana
 * dvama pravopisnim oblicima; bez toga bi naslovnica koja pise jedan oblik promasila katalog koji
 * nosi drugi.
 */
const LEVEL_BUCKETS: Array<[string, RegExp]> = [
  ['doktorski', /^doktorsk/],
  ['specijalisticki', /^specijalistick/],
  ['preddiplomski', /^(pred|prije)diplomsk/],
  ['diplomski', /^diplomsk/],
];

function levelOf(words: string[]): string | null {
  for (const w of words) {
    for (const [bucket, re] of LEVEL_BUCKETS) {
      if (re.test(w)) return bucket;
    }
  }
  return null;
}

/**
 * RAZLIKOVNI dio naziva studija: ono iza rijeci "studij". Katalog nosi pune sluzbene nazive
 * ("Prijediplomski studij Politologija"), a stari kod je preskakao SVAKI naziv koji sadrzi rijec
 * "studij". Izmjereno: to je 513 od 726 programa (71%), a za 82 od 134 jedinice preskocilo je
 * SVAKI program, pa te jedinice nikad nisu mogle dati pouzdanu detekciju.
 *
 * Naziv bez rijeci "studij" (npr. "Master of European Studies") ostaje cijel.
 */
const LEVEL_QUALIFIER = /^(sveucilisn|strucn|pred|prije|diplomsk|doktorsk|specijalistick|zdruzen|interdisciplinarn|integriran)/;

function programCore(name: string): string[] {
  const w = detectWords(name);
  const i = w.findIndex((x) => x === 'studij' || x === 'studija' || x === 'studiji');
  // Rezanje SAMO kad je ono ispred doista oznaka razine. Bez tog uvjeta "Odjel za hispanistiku i
  // iberske studije (diplomski rad, Zadar)" ostaje bez jezgre: rijec "studije" ondje je dio naziva
  // polja, a ne oznaka razine, pa bi jezgra postala "diplomski rad zadar" i pogadjala svaki odjel.
  if (i < 0) return w;
  const before = w.slice(0, i);
  if (before.length && !before.every((x) => LEVEL_QUALIFIER.test(x))) return w;
  return w.slice(i + 1);
}

/**
 * Heuristicki pogodi (institucija, fakultet, studij, vrsta rada) iz teksta dokumenta preko SVIH
 * jedinica kataloga. Jedinicu bira `detectUnitOnCover` (ime + sveuciliste + grad s naslovnice).
 * Vraca null ako nista ne prepozna ili ako naslovnica proturjeci (nikad ne baca, nikad ne blokira
 * analizu).
 */
export function detectContextFromText(units: DetectUnit[], rawText: string): DetectedContext | null {
  const found = detectUnitOnCover(units, rawText);
  if (!found) return null;
  const unit = found.unit;
  const textWords = detectWords(rawText);
  const workType = detectTitleWorkTypeMarker(rawText);
  // Studij se bira po RAZLIKOVNOM dijelu naziva, uz razinu kao razrjesitelja. Dva studija istog
  // imena razlikuje samo razina ("Prijediplomski studij Politologija" i "Diplomski studij
  // Politologija"), pa bez nje izbor ovisi o poretku u katalogu.
  const textLevel = levelOf(textWords) ?? (workType === 'doctoral' ? 'doktorski' : null);
  let program: string | null = null;
  let pbest = -1;
  const unitWords = detectWords(unit.name);
  for (const p of unit.programs || []) {
    if (/^Opći/.test(p)) continue; // krovni profil nije studij koji se moze prepoznati iz teksta
    const core = programCore(p);
    const key = core.join('');
    const pw = detectWords(p);
    // "Diplomski studiji EFST" ima kratku jezgru. Za takav naziv tražimo
    // potpun slijed riječi, uključujući razinu i studij, nikad samu kraticu.
    const shortName = key.length < 5;
    if (shortName && (!key || !levelOf(pw) || pw.length < 3 || !phraseOccurs(textWords, pw))) continue;
    // Naziv cija je razlikovna jezgra samo IME FAKULTETA ("Diplomski studiji Akademije likovnih
    // umjetnosti") ne govori nista o studiju: pogodio bi svaku naslovnicu te ustanove i pobijedio
    // konkretan studij. Izmjereno: takvi nazivi davali su 85 krivih pogodaka na 668 programa.
    if (phraseOccurs(unitWords, core)) continue;
    if (!phraseOccurs(textWords, core)) continue;
    const candidateLevel = levelOf(pw);
    // Jednako nazvani studij druge razine nije dokaz. Nepoznata razina ima
    // prednost pred proturječnom, ali samo eksplicitan pogodak dobiva bonus.
    if (textLevel && candidateLevel && candidateLevel !== textLevel) continue;
    const levelMatch = textLevel && candidateLevel === textLevel ? 1 : 0;
    // "Strucni" i "Sveucilisni" studij istog imena razlikuje SAMO ta rijec, pa je ona dio odluke.
    const kindWord = pw.find((x) => /^(strucn|sveucilisn)/.test(x));
    const kindMatch = kindWord && textWords.some((x) => wordsMatch(x, kindWord)) ? 1 : 0;
    const score = levelMatch * 1000 + kindMatch * 500 + key.length;
    if (score > pbest) {
      program = p;
      pbest = score;
    } else if (score === pbest && p !== program) {
      // Izjednačenje traži odabir korisnika, ne prvi redak registra.
      program = null;
    }
  }
  return {
    institutionId: unit.institutionId ?? null,
    institutionName: unit.institutionName ?? null,
    unitId: unit.id,
    unitName: unit.name,
    program,
    workType,
    ...(found.assumed ? { unitAssumed: true as const } : {}),
  };
}

/**
 * Treba li potvrda profila prije analize: verificiran (scored, fakultetski specifican) profil koji
 * korisnik nije svjesno potvrdio (nije mijenjao izbornike, nema spremljenih preferenci, nije bilo
 * detekcije iz dokumenta). Sprjecava da netaknuti default (npr. FPZG) tiho zabodova tudji rad.
 */
export function needsProfileConfirmation(statusKey: string, confirmed: boolean): boolean {
  return statusKey === 'verified' && !confirmed;
}

/**
 * Je li automatska detekcija dovoljno pouzdana da se profil smatra korisnicki potvrdjenim BEZ
 * eksplicitne radnje. Samo kad je studij (program) stvarno prepoznat iz teksta dokumenta: kad
 * detekcija pogodi ustanovu/fakultet ali ne i program, izbornik studija ostaje na proizvoljnom
 * (alfabetski prvom) fallbacku iz populatePrograms, pa taj slucaj NE smije tiho ugasiti
 * needsProfileConfirmation gate za verificirane profile (AUDIT_MASTER.md, poglavlje 7). Isto vrijedi
 * za pretpostavljenu jedinicu: "Medicinski fakultet" bez sveucilista postoji u vise gradova.
 */
export function isConfidentDetection(ctx: DetectedContext | null): boolean {
  return !!ctx?.program && !ctx.unitAssumed;
}
