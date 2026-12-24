// @vitest-environment node
/**
 * B7: popravak SVIH naslova tiho je izostajao (`stale-anchor`) kad ispred naslova stoji Wordov
 * tekstualni okvir. Word ga pise dvaput (`mc:Choice` i `mc:Fallback`); analiza cita jedan zapis,
 * popravak je brojao oba, pa je isti indeks oznacavao drugi odlomak (corpus-0052: p65 naspram p100).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyFixers, type FixerRequest } from '../src/repair/apply-fixers';
import { enumerateAnalysisParagraphs } from '../src/repair/paragraph-enumeration';
import {
  buildEnumerationDocx, documentXmlOf, ENUMERATION_CASES, headingEnumerationProblems, headingRequest,
  PARITY_BODIES, parityProblems, parityXml, styledHeadings,
} from './helpers/heading-enumeration';

type Target = { paragraphIndex: number; anchorText?: string; level: number };
const box = ENUMERATION_CASES.find((c) => c.name === 'okvir s VML zamjenom')!;

/** Primijeni stvarni zahtjev s izmijenjenim metama; vraca razlog, stil naslova i je li dokument netaknut. */
async function applyWith(body: string, edit: (targets: Target[]) => Target[]) {
  const bytes = await buildEnumerationDocx(body);
  const request = (await headingRequest(bytes))!;
  const params = request.params as { targets: Target[] };
  const result = await applyFixers(bytes, [{ ...request, params: { ...params, targets: edit(params.targets) } } as FixerRequest]);
  const before = await documentXmlOf(bytes);
  const after = await documentXmlOf(result.docxBytes);
  return { result, untouched: after === before, styled: styledHeadings(after) };
}

describe('B7: analiza i popravak naslova broje iste odlomke', () => {
  it.each(ENUMERATION_CASES)('$name', async (scenario) => {
    expect(await headingEnumerationProblems(applyFixers, scenario)).toEqual([]);
  });

  it('scenarij stvarno razdvaja dva brojanja (inace gornji test ne dokazuje nista)', () => {
    const paragraphs = enumerateAnalysisParagraphs(parityXml(box.body));
    const last = paragraphs[paragraphs.length - 1];
    expect(last.rawIndex - paragraphs.length).toBe(2);
  });

  it.each(PARITY_BODIES)('istovjetnost s parserom: $name', ({ name, body }) => {
    expect(parityProblems(enumerateAnalysisParagraphs, name, parityXml(body))).toEqual([]);
  });

  it('istovjetnost s parserom na svim commitanim fixturama', async () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/docx');
    const files = readdirSync(dir).filter((file) => file.endsWith('.docx'));
    expect(files.length).toBeGreaterThan(10);
    const problems: string[] = [];
    for (const file of files) problems.push(...parityProblems(enumerateAnalysisParagraphs, file, await documentXmlOf(new Uint8Array(readFileSync(join(dir, file))))));
    expect(problems).toEqual([]);
  });

  it('nezatvorene oznake ne vode u kvadratno vrijeme', () => {
    const started = performance.now();
    for (const piece of ['<w:p ', '<!-- ', '<mc:Fallback ', '<w:p><mc:Choice>']) enumerateAnalysisParagraphs(piece.repeat(200_000));
    expect(performance.now() - started).toBeLessThan(5_000);
  }, 30_000);
});

describe('B7: zastita od krivog odlomka ostaje jednako stroga', () => {
  it('sidro na susjednom odlomku obara cijeli zahtjev i ne mijenja nista', async () => {
    const { result, untouched } = await applyWith(box.body, (targets) => targets.map((t, i) => (i === 1 ? { ...t, paragraphIndex: t.paragraphIndex + 1 } : t)));
    expect(result.skippedReasons).toEqual({ 'heading-structure-universal': 'stale-anchor' });
    expect(untouched).toBe(true);
  });

  it('indeks po starom brojanju (s udvojenim okvirom) nije prihvacen: tekst se ne prati', async () => {
    const { result, untouched } = await applyWith(box.body, (targets) => targets.map((t) => ({ ...t, paragraphIndex: t.paragraphIndex + 2 })));
    expect(result.skippedReasons).toEqual({ 'heading-structure-universal': 'stale-anchor' });
    expect(untouched).toBe(true);
  });

  it('stariji zahtjev bez sidra iza udvojenog okvira se odbija, jer se ne zna kojim je brojanjem nastao', async () => {
    const strip = (targets: Target[]) => targets.map(({ anchorText: _anchorText, ...t }) => t);
    const boxed = await applyWith(box.body, strip);
    expect(boxed.result.skippedReasons).toEqual({ 'heading-structure-universal': 'stale-anchor' });
    expect(boxed.untouched).toBe(true);
    // Bez okvira su oba brojanja jednaka, pa stari zahtjev radi kao i prije.
    const table = ENUMERATION_CASES.find((c) => c.name === 'naslovnica u tablici')!;
    expect((await applyWith(table.body, strip)).styled).toEqual(table.headings);
  });

  it('zahtjev bez sidra iza zadnjeg odlomka ne dodaje stil naslova', async () => {
    const { result, untouched } = await applyWith(box.body, (targets) => [{ level: 1, paragraphIndex: targets[2].paragraphIndex + 2 }]);
    expect(result.skippedReasons).toEqual({ 'heading-structure-universal': 'invalid-params' });
    expect(untouched).toBe(true);
  });

  it('naslov ciji se tekst ponavlja u okviru ostaje dvojben i preskace se, ostali se popravljaju', async () => {
    const body = box.body.replaceAll('Ana Anic', '2. RASPRAVA O REZULTATIMA');
    const { result, styled } = await applyWith(body, (targets) => targets);
    expect(result.integrityFailure ?? null).toBeNull();
    expect(styled).toEqual(['1. UVOD U TEMU', '1.1. Izmisljena metodologija']);
  });
});
