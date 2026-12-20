// @vitest-environment node
/**
 * MUTACIJE garda "tipografski cistac ne mijenja vidljivi tekst izvan dopustenog" (audit placenog
 * popravka nad d340aca9, 2026-12-09). Svaki mutant vraca JEDAN dio izvora u stanje prije popravka;
 * kopija zivi u privremenom direktoriju. Stvarni fixer, stvarni graditelj stavke i stvarna tablica
 * scenarija ostaju. Test tvrdi TOCAN popis problema koji mutant izaziva.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { analyzeTypographyStructure } from '../src/analysis/typography-structure';
import { croatianTypographyFixer } from '../src/repair/croatian-typography-fixer';
import { croatianTypographyRepairableItem } from '../src/ui/repair-items';
import { mentorOverrideProblems, typographyContractProblems, typographyPreselectionProblems, type TypographyContractDeps } from './helpers/typography-contract';
import { visibleTextScenarioProblems, type VisibleTextCheck } from './helpers/visible-text-scenarios';
import { visibleTextContractProblems } from './helpers/visible-text-contract';
import { withMutants } from './helpers/source-mutant';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ANALIZA = readFileSync(join(root, 'src/analysis/typography-structure.ts'), 'utf8').replace(/\r\n/g, '\n');
/** DAN-1654: tekstualni detektori zive u jezgri; analiza ih uvozi, pa mutant pokriva obje datoteke. */
const JEZGRA = readFileSync(join(root, 'src/core/typography.ts'), 'utf8').replace(/\r\n/g, '\n');
const SPOJ = '\n/* ---- lekta-mutant-spoj ---- */\n';
const PROVJERA = readFileSync(join(root, 'tests/helpers/visible-text-contract.ts'), 'utf8').replace(/\r\n/g, '\n');

const real: TypographyContractDeps = { analyzeTypographyStructure, croatianTypographyFixer, croatianTypographyRepairableItem };

function replaceOnce(source: string, from: string, to: string): string {
  if (source.split(from).length !== 2) throw new Error(`mutacija: uzorak nije jedinstven: ${from}`);
  return source.replace(from, to);
}

async function importCopy<T>(name: string, source: string): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'lekta-tipo-mut-'));
  try {
    const put = join(dir, name);
    writeFileSync(put, source);
    return (await import(pathToFileURL(put).href)) as T;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Analiza i jezgra kao jedan tekst: mutacija pogadja uzorak gdje god zivi (i preko obje datoteke),
 * a kopije se pisu zasebno, tako da analiza uvozi mutiranu jezgru.
 */
function splitMutant(mutate: (src: string) => string): { analiza: string; jezgra: string } {
  const parts = mutate(ANALIZA + SPOJ + JEZGRA).split(SPOJ);
  if (parts.length !== 2) throw new Error('mutacija je unistila spoj analize i jezgre');
  return { analiza: parts[0] as string, jezgra: parts[1] as string };
}

async function analysisModule<T>(mutate: (src: string) => string, run: (m: { analyzeTypographyStructure: TypographyContractDeps['analyzeTypographyStructure'] }) => T | Promise<T>): Promise<T> {
  const { analiza, jezgra } = splitMutant(mutate);
  return withMutants([
    { relative: 'src/analysis/typography-structure.ts', mutate: () => analiza },
    { relative: 'src/core/typography.ts', mutate: () => jezgra },
  ], run);
}

async function analysisMutant(mutate: (src: string) => string): Promise<string[]> {
  return analysisModule(mutate, (modul) => typographyContractProblems({ ...real, analyzeTypographyStructure: modul.analyzeTypographyStructure }));
}

/**
 * Od 2026-12-09 isti kvar brani i fixer (`joinsFollowingToken`), pa mutant analize sam vise ne
 * mijenja vidljivi tekst. Mutant ugovora zato gasi OBJE brane; svaku zasebno obara
 * `tests/gate-mutations-repair-dorada2.test.ts`.
 */
async function tokenStartMutant(): Promise<string[]> {
  return analysisModule((s) => replaceOnce(s, TOKEN_START_GUARD, ''), (modul) =>
    withMutants([{ relative: 'src/repair/croatian-typography-fixer.ts', mutate: (src: string) => replaceOnce(src, FIXER_TOKEN_GUARD, '    return true;') }],
      (m) => typographyContractProblems({ ...real, analyzeTypographyStructure: modul.analyzeTypographyStructure, croatianTypographyFixer: m.croatianTypographyFixer })));
}

const FIXER_TOKEN_GUARD = '    return !paragraph || !joinsFollowingToken(paragraph.xml, operation);';
const DECIMAL_GUARD = "    if ((match[1] === ',' || match[1] === ';') && /\\d/.test(previous) && /\\d/.test(text[index + 1] ?? '')) continue;\n";
const SENTENCE_GUARD = '    if (!sentenceBoundaryDot(text, match.index ?? 0)) continue;\n';
const TOKEN_START_GUARD = '    if (/^[\\p{L}\\p{N}]/u.test(text.slice(end) + following)) continue;\n';
const ELLIPSIS_BOUNDARY = '/(?<!\\.)\\.\\.\\.(?!\\.)/g';
const LAYOUT_GUARD = 'if (!layout && !alignment) {';
const CONFIDENCE_GUARD = "candidate.confidence === 'high' && !WHITESPACE_ONLY_CATEGORIES.has(candidate.category) ? 'medium' : candidate.confidence";

afterEach(() => {
  vi.doUnmock('../src/analysis/typography-structure');
  vi.resetModules();
});

describe('mutacije: tipografski cistac i ugovor vidljivog teksta', () => {
  it('nemutirana kopija analize iz privremenog direktorija je cista (isti baseline)', async () => {
    expect(await analysisMutant((s) => s)).toEqual([]);
    expect(typographyContractProblems(real)).toEqual([]);
  });

  it('zarez i tocka-zarez izmedu znamenki opet dobivaju razmak', async () => {
    expect(await analysisMutant((s) => replaceOnce(s, DECIMAL_GUARD, ''))).toEqual([
      'decimalni zarez (zadano): ocekivano ["Vrijednost je porasla za 1,5 posto."], dobiveno ["Vrijednost je porasla za 1, 5 posto."]',
      'decimalni zarez (sve): ocekivano ["Vrijednost je porasla za 1,5 posto."], dobiveno ["Vrijednost je porasla za 1, 5 posto."]',
      'Vancouver zapis (zadano): ocekivano ["Horvat A. Naslov. Lijec Vjesn. 2019;24(2):100-5."], dobiveno ["Horvat A. Naslov. Lijec Vjesn. 2019; 24(2):100-5."]',
      'Vancouver zapis (sve): ocekivano ["Horvat A. Naslov. Lijec Vjesn. 2019;24(2):100-5."], dobiveno ["Horvat A. Naslov. Lijec Vjesn. 2019; 24(2):100-5."]',
      'decimalna tocka u zarez bez razbijanja (sve): drugi prolaz nije no-op (["Vrijednost je porasla za 1, 5 posto."])',
    ]);
  });

  it('tocka ispred slova bez provjere tokena razbija kratice, inicijale, domene i nastavke', async () => {
    expect(await analysisMutant((s) => replaceOnce(s, SENTENCE_GUARD, ''))).toEqual([
      'kratica d.o.o. (zadano): ocekivano ["Tvrtka Primjer d.o.o. posluje u Zagrebu."], dobiveno ["Tvrtka Primjer d. o. o. posluje u Zagrebu."]',
      'kratica d.o.o. (sve): ocekivano ["Tvrtka Primjer d.o.o. posluje u Zagrebu."], dobiveno ["Tvrtka Primjer d. o. o. posluje u Zagrebu."]',
      'kratica n.d. (zadano): ocekivano ["Navedeno prema (Horvat, n.d.) i drugima."], dobiveno ["Navedeno prema (Horvat, n. d.) i drugima."]',
      'kratica n.d. (sve): ocekivano ["Navedeno prema (Horvat, n.d.) i drugima."], dobiveno ["Navedeno prema (Horvat, n. d.) i drugima."]',
      'inicijali (zadano): ocekivano ["Autor je I.B. Horvat iz Splita."], dobiveno ["Autor je I. B. Horvat iz Splita."]',
      'inicijali (sve): ocekivano ["Autor je I.B. Horvat iz Splita."], dobiveno ["Autor je I. B. Horvat iz Splita."]',
      'domena (zadano): ocekivano ["Podaci su sa stranice Cancer-Pain.org i drugih."], dobiveno ["Podaci su sa stranice Cancer-Pain. org i drugih."]',
      'domena (sve): ocekivano ["Podaci su sa stranice Cancer-Pain.org i drugih."], dobiveno ["Podaci su sa stranice Cancer-Pain. org i drugih."]',
      'ekstenzija (zadano): ocekivano ["Datoteku rad.docx predaj na vrijeme."], dobiveno ["Datoteku rad. docx predaj na vrijeme."]',
      'ekstenzija (sve): ocekivano ["Datoteku rad.docx predaj na vrijeme."], dobiveno ["Datoteku rad. docx predaj na vrijeme."]',
      'razmak ispred ekstenzije (zadano): ocekivano ["Spremi rad u .doc ili .pdf formatu."], dobiveno ["Spremi rad u . doc ili . pdf formatu."]',
      'razmak ispred ekstenzije (sve): ocekivano ["Spremi rad u .doc ili .pdf formatu."], dobiveno ["Spremi rad u . doc ili . pdf formatu."]',
    ]);
  });

  it('razmak ispred interpunkcije koja pocinje token se opet brise (analiza i brana fixera)', async () => {
    expect(await tokenStartMutant()).toEqual([
      'razmak ispred ekstenzije (zadano): ocekivano ["Spremi rad u .doc ili .pdf formatu."], dobiveno ["Spremi rad u.doc ili.pdf formatu."]',
      'razmak ispred ekstenzije (sve): ocekivano ["Spremi rad u .doc ili .pdf formatu."], dobiveno ["Spremi rad u.doc ili.pdf formatu."]',
    ]);
  });

  it('trotocka opet hvata niz od cetiri i vise tocaka', async () => {
    expect(await analysisMutant((s) => replaceOnce(s, ELLIPSIS_BOUNDARY, '/\\.\\.\\./g'))).toEqual([
      'niz od pet tocaka (sve): ocekivano ["Popuni crtu..... i potpisi."], dobiveno ["Popuni crtu….. i potpisi."]',
    ]);
  });

  it('tabulator i prijelom opet se nude u rasporedu (sadrzaj, naslov, tab-stop, naslovnica)', async () => {
    expect(await analysisMutant((s) => replaceOnce(s, LAYOUT_GUARD, 'if (true) {'))).toEqual([
      'tabulator u stilu sadrzaja (sve): ocekivano ["Uvod\\t3"], dobiveno ["Uvod 3"]',
      'tabulator u rucnom sadrzaju (sve): ocekivano ["Sadržaj","1. Uvod\\t3","2. Metode\\t7"], dobiveno ["Sadržaj","1. Uvod 3","2. Metode 7"]',
      'tabulator u numeriranom naslovu (sve): ocekivano ["1.\\tUvod"], dobiveno ["1. Uvod"]',
      'tabulator uz tab-stop (sve): ocekivano ["Mentor:\\tStudent:"], dobiveno ["Mentor: Student:"]',
      'prijelom na naslovnici (sve): ocekivano ["Sveučilište u Zagrebu\\nFakultet političkih znanosti","Ime Prezime\\nZavršni rad","\\n","Uvod u rad koji slijedi."], dobiveno ["Sveučilište u Zagrebu Fakultet političkih znanosti","Ime Prezime Završni rad","\\n","Uvod u rad koji slijedi."]',
    ]);
  });

  it('kategorije koje mijenjaju znakove opet su high', async () => {
    const mutant = (s: string) => replaceOnce(replaceOnce(replaceOnce(s, CONFIDENCE_GUARD, 'candidate.confidence'),
      "match[1], 'medium', ['ponovljen", "match[1], 'high', ['ponovljen"),
      "'…', 'medium', ['tri", "'…', 'high', ['tri");
    // Graditelj stavke ih i dalje ne predodabire (druga brana, zaseban test ispod), pa je jedini
    // signal izravna provjera pouzdanosti analize.
    expect(await analysisMutant(mutant)).toEqual([
      'znakovi se mijenjaju samo uz izricit odabir: high za kategoriju koja mijenja znakove (ellipsis, repeated-punctuation)',
    ]);
  });

  it('graditelj stavke: bez druge brane predodabire znakovne kategorije iz zastarjelog rezultata', async () => {
    expect(typographyPreselectionProblems(croatianTypographyRepairableItem)).toEqual([]);
    vi.resetModules();
    vi.doMock('../src/analysis/typography-structure', async (importOriginal) => {
      const original = await importOriginal<typeof import('../src/analysis/typography-structure')>();
      // Mutant presude: skup "samo razmak" prihvaca svaku kategoriju.
      return { ...original, WHITESPACE_ONLY_CATEGORIES: { has: () => true } };
    });
    const { croatianTypographyRepairableItem: mutant } = await import('../src/ui/repair-items');
    expect(typographyPreselectionProblems(mutant)).toEqual([
      'quotation-marks: predodabrano iako mijenja znakove',
      'dash-consistency: predodabrano iako mijenja znakove',
      'ellipsis: predodabrano iako mijenja znakove',
      'nonbreaking-spaces: predodabrano iako mijenja znakove',
      'decimal-comma: predodabrano iako mijenja znakove',
      'percent-format: predodabrano iako mijenja znakove',
      'date-format: predodabrano iako mijenja znakove',
      'nested-quotes: predodabrano iako mijenja znakove',
      'ordinal-numbers: predodabrano iako mijenja znakove',
      'number-unit-spacing: predodabrano iako mijenja znakove',
      'abbreviation-consistency: predodabrano iako mijenja znakove',
      'repeated-punctuation: predodabrano iako mijenja znakove',
      'text-tabs: predodabrano iako mijenja znakove',
      'manual-line-breaks: predodabrano iako mijenja znakove',
    ]);
  });

  it('harness: izuzece za cijeli dokument (stari TEXT_CHANGING_BY_DESIGN) skriva svako krsenje', async () => {
    expect(visibleTextScenarioProblems(visibleTextContractProblems)).toEqual([]);
    const from = '  if (![...CONTRACT_TEXT_FIXERS].some((id) => changed.has(id))) return [];\n';
    const modul = await importCopy<{ visibleTextContractProblems: VisibleTextCheck }>('visible-text-contract.ts', replaceOnce(PROVJERA, from, '  return [];\n'));
    expect(visibleTextScenarioProblems(modul.visibleTextContractProblems)).toEqual([
      'decimalni zarez razbijen: krsenje nije prijavljeno',
      'Vancouver razbijen: krsenje nije prijavljeno',
      'kratica razbijena: krsenje nije prijavljeno',
      'domena razbijena: krsenje nije prijavljeno',
      'nastavak slijepljen: krsenje nije prijavljeno',
      'trotocka bez odabira kategorije: krsenje nije prijavljeno',
    ]);
  });
});

describe('mutacija: mentorova iznimka', () => {
  it('bez mentorove iznimke popravak cilja vrijednost fakulteta', async () => {
    const { buildRepairableItems } = await import('../src/ui/repair-items');
    expect(mentorOverrideProblems(buildRepairableItems as never)).toEqual([]);
    vi.resetModules();
    // Mutant presude: stari kvar, mentorova iznimka nikad ne vrijedi.
    vi.doMock('../src/ui/mentor-override', () => ({ MENTOR_OVERRIDE_CHECKS: new Set(), mentorOverrideApplies: () => false }));
    const { buildRepairableItems: mutant } = await import('../src/ui/repair-items');
    expect(mentorOverrideProblems(mutant as never)).toEqual([
      'f--font: ocekivano font Arial, dobiveno {"fontName":"Times New Roman"}',
      'f--size: ocekivano velicina 11, dobiveno {"fontSizePt":12}',
      'f--spacing: ocekivano prored 1, dobiveno {"multiplier":1.5}',
      'f--margins: ocekivano margine tocno 3, dobiveno {"top":2.5,"right":2.5,"bottom":2.5,"left":2.5}',
    ]);
    vi.doUnmock('../src/ui/mentor-override');
  });
});
