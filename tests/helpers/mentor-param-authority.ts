/**
 * MENTOROVA IZNIMKA NA SERVERSKOM POPRAVKU: tablica scenarija i usporedba sa zlatnim zapisom.
 *
 * Klijent (src/ui/repair-items.ts, `mentorOverrideParams`) za font, velicinu, prored i margine
 * salje mentorovu vrijednost kad je `selection.mentorOverride === true`. Server (`repair-docx`)
 * ciljanu vrijednost razrjesava kroz src/repair/param-authority.ts. Zlatni zapis
 * `tests/fixtures/param-authority-mentor.golden.json` biljezi sto server za svaki scenarij
 * stvarno vraca; `mentorAuthorityProblems` vraca imena scenarija koji od zapisa odstupaju
 * (prazan popis je cisto), pa ga koriste i test i mutacija.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ResolvedLike {
  params: Record<string, unknown>;
  source: string;
}

/** Oblik serverskog poziva: profil, pravilo, fixer, klijentovi parametri i oznaka zahtjeva. */
export type ResolveRequest = (
  profileRef: string | null,
  ruleId: string,
  fixerId: string,
  clientParams: Record<string, unknown>,
  mentorOverride: unknown,
) => ResolvedLike;

export interface MentorScenario {
  naziv: string;
  profil: string | null;
  pravilo: string;
  fixer: string;
  klijent: Record<string, unknown>;
  oznaka: unknown;
}

// Pravo: TNR, 12 pt, 1,5, margine 2,5 (sve cetiri). Ostali profili nose dodatne kljuceve.
const P = 'pravo-integrirani-diplomski';
const r = (check: string, profil = P) => `${profil}--${check}`;

export const MENTOR_SCENARIOS: MentorScenario[] = [
  { naziv: 'font bez oznake', profil: P, pravilo: r('font'), fixer: 'font-fixer', klijent: { fontName: 'Arial' }, oznaka: undefined },
  { naziv: 'font oznaka false', profil: P, pravilo: r('font'), fixer: 'font-fixer', klijent: { fontName: 'Arial' }, oznaka: false },
  { naziv: 'font oznaka kao string', profil: P, pravilo: r('font'), fixer: 'font-fixer', klijent: { fontName: 'Arial' }, oznaka: 'true' },
  { naziv: 'font oznaka kao broj', profil: P, pravilo: r('font'), fixer: 'font-fixer', klijent: { fontName: 'Arial' }, oznaka: 1 },
  { naziv: 'font mentor Arial', profil: P, pravilo: r('font'), fixer: 'font-fixer', klijent: { fontName: 'Arial' }, oznaka: true },
  { naziv: 'font mentor malim slovima i razmacima', profil: P, pravilo: r('font'), fixer: 'font-fixer', klijent: { fontName: '  arial ' }, oznaka: true },
  { naziv: 'font mentor izvan dopustenog skupa', profil: P, pravilo: r('font'), fixer: 'font-fixer', klijent: { fontName: 'Comic Sans MS' }, oznaka: true },
  { naziv: 'font mentor prazan', profil: P, pravilo: r('font'), fixer: 'font-fixer', klijent: { fontName: '' }, oznaka: true },
  { naziv: 'font mentor bez vrijednosti', profil: P, pravilo: r('font'), fixer: 'font-fixer', klijent: {}, oznaka: true },
  { naziv: 'font mentor s podmetnutom velicinom', profil: P, pravilo: r('font'), fixer: 'font-fixer', klijent: { fontName: 'Arial', fontSizePt: 42, fontNameAllowed: ['Comic Sans MS'] }, oznaka: true },
  { naziv: 'font mentor uz deep', profil: P, pravilo: r('font'), fixer: 'font-fixer', klijent: { fontName: 'Arial', deep: true }, oznaka: true },
  { naziv: 'velicina mentor 11', profil: P, pravilo: r('font-size'), fixer: 'font-fixer', klijent: { fontSizePt: 11 }, oznaka: true },
  { naziv: 'velicina mentor donja granica 8', profil: P, pravilo: r('font-size'), fixer: 'font-fixer', klijent: { fontSizePt: 8 }, oznaka: true },
  { naziv: 'velicina mentor gornja granica 16', profil: P, pravilo: r('font-size'), fixer: 'font-fixer', klijent: { fontSizePt: 16 }, oznaka: true },
  { naziv: 'velicina mentor ispod granice', profil: P, pravilo: r('font-size'), fixer: 'font-fixer', klijent: { fontSizePt: 7.5 }, oznaka: true },
  { naziv: 'velicina mentor iznad granice', profil: P, pravilo: r('font-size'), fixer: 'font-fixer', klijent: { fontSizePt: 16.5 }, oznaka: true },
  { naziv: 'velicina mentor kao string', profil: P, pravilo: r('font-size'), fixer: 'font-fixer', klijent: { fontSizePt: '11' }, oznaka: true },
  { naziv: 'velicina mentor NaN', profil: P, pravilo: r('font-size'), fixer: 'font-fixer', klijent: { fontSizePt: Number.NaN }, oznaka: true },
  { naziv: 'velicina mentor s podmetnutim fontom', profil: P, pravilo: r('font-size'), fixer: 'font-fixer', klijent: { fontSizePt: 11, fontName: 'Arial' }, oznaka: true },
  { naziv: 'velicina bez oznake', profil: P, pravilo: r('font-size'), fixer: 'font-fixer', klijent: { fontSizePt: 11 }, oznaka: undefined },
  { naziv: 'velicina mentor preko dopustenog popisa fakulteta', profil: 'fesb-diplomski', pravilo: r('font-size', 'fesb-diplomski'), fixer: 'font-fixer', klijent: { fontSizePt: 14 }, oznaka: true },
  { naziv: 'prored mentor 1', profil: P, pravilo: r('line-spacing'), fixer: 'line-spacing-fixer', klijent: { multiplier: 1 }, oznaka: true },
  { naziv: 'prored mentor gornja granica 3', profil: P, pravilo: r('line-spacing'), fixer: 'line-spacing-fixer', klijent: { multiplier: 3 }, oznaka: true },
  { naziv: 'prored mentor iznad granice', profil: P, pravilo: r('line-spacing'), fixer: 'line-spacing-fixer', klijent: { multiplier: 3.5 }, oznaka: true },
  { naziv: 'prored mentor ispod granice', profil: P, pravilo: r('line-spacing'), fixer: 'line-spacing-fixer', klijent: { multiplier: 0.5 }, oznaka: true },
  { naziv: 'prored mentor beskonacan', profil: P, pravilo: r('line-spacing'), fixer: 'line-spacing-fixer', klijent: { multiplier: Number.POSITIVE_INFINITY }, oznaka: true },
  { naziv: 'prored mentor uz deep', profil: P, pravilo: r('line-spacing'), fixer: 'line-spacing-fixer', klijent: { multiplier: 2, deep: true }, oznaka: true },
  { naziv: 'margine mentor 3', profil: P, pravilo: r('margins'), fixer: 'margins-fixer', klijent: { top: 3, right: 3, bottom: 3, left: 3 }, oznaka: true },
  { naziv: 'margine mentor granice 1 i 5', profil: P, pravilo: r('margins'), fixer: 'margins-fixer', klijent: { top: 1, right: 5, bottom: 1, left: 5 }, oznaka: true },
  { naziv: 'margine mentor jedna iznad granice', profil: P, pravilo: r('margins'), fixer: 'margins-fixer', klijent: { top: 3, right: 3, bottom: 5.5, left: 3 }, oznaka: true },
  { naziv: 'margine mentor jedna ispod granice', profil: P, pravilo: r('margins'), fixer: 'margins-fixer', klijent: { top: 3, right: 0.5, bottom: 3, left: 3 }, oznaka: true },
  { naziv: 'margine mentor bez donje', profil: P, pravilo: r('margins'), fixer: 'margins-fixer', klijent: { top: 3, right: 3, left: 3 }, oznaka: true },
  { naziv: 'margine mentor s podmetnutim minimumom', profil: P, pravilo: r('margins'), fixer: 'margins-fixer', klijent: { top: 3, right: 3, bottom: 3, left: 3, minimum: true }, oznaka: true },
  { naziv: 'margine mentor preko fakultetskog minimuma', profil: 'forenzika-diplomski', pravilo: r('margins', 'forenzika-diplomski'), fixer: 'margins-fixer', klijent: { top: 3, right: 3, bottom: 3, left: 3 }, oznaka: true },
  { naziv: 'margine mentor gdje fakultet propisuje samo bocne', profil: 'vef-diplomski', pravilo: r('margins', 'vef-diplomski'), fixer: 'margins-fixer', klijent: { top: 3, right: 3, bottom: 3, left: 3 }, oznaka: true },
  { naziv: 'margine bez oznake', profil: P, pravilo: r('margins'), fixer: 'margins-fixer', klijent: { top: 3, right: 3, bottom: 3, left: 3 }, oznaka: undefined },
  { naziv: 'poravnanje s oznakom nije mentorova dimenzija', profil: P, pravilo: r('justify'), fixer: 'alignment-fixer', klijent: { val: 'left' }, oznaka: true },
  { naziv: 'pravilo bez fakultetskog zapisa s oznakom', profil: P, pravilo: 'pravilo-koje-ne-postoji', fixer: 'font-fixer', klijent: { fontName: 'Arial' }, oznaka: true },
  { naziv: 'tudji fixer za fakultetsko pravilo s oznakom', profil: P, pravilo: r('font'), fixer: 'line-spacing-fixer', klijent: { multiplier: 2 }, oznaka: true },
  { naziv: 'bez profila s oznakom', profil: null, pravilo: r('font'), fixer: 'font-fixer', klijent: { fontName: 'Arial' }, oznaka: true },
];

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MENTOR_GOLDEN_PATH = join(root, 'tests/fixtures/param-authority-mentor.golden.json');

export interface MentorGoldenRow {
  naziv: string;
  source: string;
  params: Record<string, unknown>;
}

export function mentorGoldenRows(resolve: ResolveRequest): MentorGoldenRow[] {
  return MENTOR_SCENARIOS.map((s) => {
    const out = resolve(s.profil, s.pravilo, s.fixer, { ...s.klijent }, s.oznaka);
    return { naziv: s.naziv, source: out.source, params: out.params };
  });
}

export function readMentorGolden(): MentorGoldenRow[] {
  return JSON.parse(readFileSync(MENTOR_GOLDEN_PATH, 'utf8').replace(/\r\n/g, '\n')) as MentorGoldenRow[];
}

/** Imena scenarija ciji izlaz odstupa od zlatnog zapisa; prazno je cisto. */
export function mentorAuthorityProblems(resolve: ResolveRequest): string[] {
  const golden = new Map(readMentorGolden().map((row) => [row.naziv, row]));
  const problems: string[] = [];
  for (const row of mentorGoldenRows(resolve)) {
    const want = golden.get(row.naziv);
    if (!want) problems.push(`${row.naziv}: nema zlatnog zapisa`);
    else if (JSON.stringify(want) !== JSON.stringify(row)) problems.push(row.naziv);
  }
  if (golden.size !== MENTOR_SCENARIOS.length) problems.push(`zlatni zapis ima ${golden.size} redaka, scenarija je ${MENTOR_SCENARIOS.length}`);
  return problems;
}
