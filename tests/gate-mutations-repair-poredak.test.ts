// @vitest-environment node
/**
 * MUTACIJE: poredak djece w:sectPr i zastita okvira fiksne velicine (audit placenog popravka,
 * 2026-12-09). Kopije izvora zive u privremenom direktoriju; relativni uvozi se prepisuju na
 * apsolutne putanje stabla, osim izmedju dvije kopirane datoteke. Svaki mutant mora proizvesti
 * TOCAN popis problema koji je nalaz opisao.
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { childOrderProblems, REAL_ORDER_FIXERS, type OrderFixers } from './helpers/repair-child-order';
import { fixedBoxProblems, REAL_FRAME_FIXERS, type FrameFixers } from './helpers/fixed-box-guard';

const root = join(dirname(fileURLToPath(import.meta.url)), '..').replace(/\\/g, '/');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8').replace(/\r\n/g, '\n');

/** Kopiraj `files` (putanje iz src/repair) u privremeni direktorij, mutiraj i uvezi `entry`. */
async function withMutant<T>(files: Record<string, (src: string) => string>, entry: string, use: (mod: Record<string, unknown>) => T | Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'lekta-poredak-mut-'));
  try {
    const local = new Set(Object.keys(files));
    for (const [name, mutate] of Object.entries(files)) {
      const src = mutate(read(`src/repair/${name}`))
        .replace(/from '\.\/([^']+)'/g, (m, file: string) => (local.has(file) ? m : `from '${root}/src/repair/${file}'`))
        .replace(/from '\.\.\/([^']+)'/g, (_m, file: string) => `from '${root}/src/${file}'`);
      writeFileSync(join(dir, name), src);
    }
    return await use((await import(pathToFileURL(join(dir, entry)).href)) as Record<string, unknown>);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const SURGERY_INSERT = "  const inserted = insertChildInSchemaOrder(xml, 'sectPr', replacement, name);";
const FREEZE_BODY = '  return freezeFixedBoxParagraphs(parts.documentXml, parts.stylesXml, stylesAfter).xml;';
const FRAME_SKIP = '    if (inFixedFrame(paragraph)) return paragraph; // okvir fiksne visine: preskoci';

describe('mutacija: fixeri opet umecu na kraj w:sectPr', () => {
  it('izvor sadrzi tocno jedno mjesto svake mutacije', () => {
    expect(read('src/repair/section-surgery-fixer.ts').split(SURGERY_INSERT).length).toBe(2);
    expect(read('src/repair/fixers.ts').split(FREEZE_BODY).length).toBe(2);
    expect(read('src/repair/run-level.ts').split(FRAME_SKIP).length).toBe(2);
  });

  it('nemutirana kopija je cista (isti baseline)', async () => {
    const problems = await withMutant({ 'section-surgery-fixer.ts': (s) => s }, 'section-surgery-fixer.ts', (m) =>
      childOrderProblems({ ...REAL_ORDER_FIXERS, sectionSurgeryFixer: m.sectionSurgeryFixer as OrderFixers['sectionSurgeryFixer'] }));
    expect(problems).toEqual([]);
  });

  it('section-surgery koji dodaje ispred </w:sectPr> daje titlePg i pgNumType iza docGrid i cols', async () => {
    // Tocno zateceni kod prije popravka: samozatvarajucu sekciju pretvara u kontejner, inace dodaje ispred </w:sectPr>.
    const mutant = (s: string) => s.replace(SURGERY_INSERT, '  const inserted = /<w:sectPr\\b[^>]*\\/>/i.test(xml) ? xml.replace(/<w:sectPr\\b[^>]*\\/>/i, `<w:sectPr>${replacement}</w:sectPr>`) : xml.replace(/<\\/w:sectPr>|\\/>$/i, (close) => replacement + close);');
    const problems = await withMutant({ 'section-surgery-fixer.ts': mutant }, 'section-surgery-fixer.ts', (m) =>
      childOrderProblems({ ...REAL_ORDER_FIXERS, sectionSurgeryFixer: m.sectionSurgeryFixer as OrderFixers['sectionSurgeryFixer'] }));
    expect(problems).toEqual([
      'section-surgery: Wordova sekcija s cols i docGrid: <w:sectPr> <w:titlePg> iza <w:docGrid>',
      'section-surgery: Wordova sekcija s cols i docGrid: <w:sectPr> <w:pgNumType> iza <w:docGrid>',
      'section-surgery: samozatvarajuca sekcija s atributom: <w:sectPr> <w:pgNumType> iza <w:titlePg>',
      'section-surgery: samozatvarajuca sekcija s atributom: <w:sectPr> <w:pgSz> iza <w:titlePg>',
      'section-surgery: samozatvarajuca sekcija s atributom: <w:sectPr> <w:pgMar> iza <w:titlePg>',
    ]);
  });
});

describe('mutacija: zastita okvira fiksne velicine', () => {
  const frameFixers = (m: Record<string, unknown>): FrameFixers => ({
    ...REAL_FRAME_FIXERS,
    lineSpacingFixer: m.lineSpacingFixer as FrameFixers['lineSpacingFixer'],
    fontFixer: m.fontFixer as FrameFixers['fontFixer'],
  });

  it('nemutirana kopija je cista (isti baseline)', async () => {
    expect(await withMutant({ 'fixers.ts': (s) => s, 'run-level.ts': (s) => s }, 'fixers.ts', (m) => fixedBoxProblems(frameFixers(m)))).toEqual([]);
  }, 60_000);

  it('bez zamrzavanja okviri nasljedjuju prored i velicinu iz stila Normal', async () => {
    const problems = await withMutant({ 'fixers.ts': (s) => s.replace(FREEZE_BODY, '  return stylesAfter === parts.stylesXml ? parts.documentXml : parts.documentXml;'), 'run-level.ts': (s) => s }, 'fixers.ts', (m) => fixedBoxProblems(frameFixers(m)));
    expect(problems).toEqual([
      'prored 1,5 u stilu Normal: prored "Okvir naslovnice" je 360, ocekivano 276',
      'prored 1,5 u stilu Normal: prored "Okvir fiksne visine" je 360, ocekivano 276',
      'prored 1,5 s dubokim ciscenjem: prored "Okvir naslovnice" je 360, ocekivano 276',
      'prored 1,5 s dubokim ciscenjem: prored "Okvir fiksne visine" je 360, ocekivano 276',
      'velicina 12 pt u stilu Normal: velicina "Okvir naslovnice" je 24, ocekivano 22',
      'velicina 12 pt u stilu Normal: velicina "Okvir fiksne visine" je 24, ocekivano 22',
    ]);
  }, 60_000);

  it('duboko ciscenje koje ne preskace okvir fiksne visine brise njegov prored', async () => {
    const problems = await withMutant({ 'fixers.ts': (s) => s, 'run-level.ts': (s) => s.replace(FRAME_SKIP, '') }, 'fixers.ts', (m) => fixedBoxProblems(frameFixers(m)));
    expect(problems).toEqual([
      'prored 1,5 s dubokim ciscenjem: prored "Okvir s proredom" je 360, ocekivano 276',
      'prored 1,5 s dubokim ciscenjem: prored "Okvir fiksne visine" je 360, ocekivano 276',
    ]);
  }, 60_000);
});
