// @vitest-environment node
/** MUTACIJA: dio napisan kao oznaka u istom retku opet se nudi za umetanje, ili ga priznaje obicna recenica. */
import { describe, expect, it } from 'vitest';
import { inlineLabelProblems } from './helpers/required-section-inline';
import { once, withMutants } from './helpers/source-mutant';

const STRUCTURE = 'src/analysis/required-sections-structure.ts';
const TERMS = 'src/analysis/section-terms.ts';
const problems = (file?: string, from = '', to = '') => withMutants(
  [STRUCTURE, TERMS].map((relative) => ({ relative, mutate: relative === file ? (s: string) => once(s, from, to) : undefined })),
  (m) => inlineLabelProblems(m.analyzeRequiredSectionsStructure),
);

describe('mutacija: oznaka obveznog dijela u istom retku', () => {
  it('nemutirana kopija je cista (isti baseline)', async () => expect(await problems()).toEqual([]));

  it.each<[string, string, string, string, string[]]>([
    ['oznaka u retku se ne trazi', STRUCTURE, 'titles[0] ?? paragraphs.find(inline)', 'titles[0] ?? headings.find(inline)', [
      'duga oznaka s popisom: 3 before',
      'kratka oznaka sa zavrsnom tockom: 3 before',
      'razmak ispred dvotocke: 3 before',
      'engleska oznaka s crticom: 3 before',
      'dva jezika u istom zahtjevu, dugo: 4 before',
      'sazetak u istom retku: 3 before',
      'abstract u istom retku: 3 before',
      'izjava u istom retku: 3 before',
      'recenica izjave bez naslova: 3 before',
      'oznaka je susjed dijelu koji nedostaje: 4 before',
    ]],
    ['oznaka uz naslov opet je dvojba', STRUCTURE, ' && !inline(p));', ');', [
      'dva jezika u istom zahtjevu, kratko: dvojba',
      'naslov i oznaka ispod njega: dvojba',
    ]],
    ['vrijede i ugradjeni aliasi', STRUCTURE, 'const names = [label,', 'const names = [...aliases,', [
      'jedan privitak nije dio Prilozi: postoji',
    ]],
    ['stavka sadrzaja je oznaka', STRUCTURE, 'locatePart(kind, headings, content,', 'locatePart(kind, headings, paragraphs,', [
      'stavka rucnog sadrzaja: postoji',
    ]],
    ['recenica izjave se ne priznaje', STRUCTURE, "const statement = kind === 'originality-statement'", "const statement = kind === 'abstract'", [
      'recenica izjave bez naslova: 3 before',
    ]],
    ['oznaka ne trazi dvotocku ni crticu', TERMS, '[:\\u2013\\u2014-]', '', [
      'recenica koja pocinje oznakom: postoji',
      'dva naslova ostaju dvojba: postoji',
    ]],
    ['oznaka je i dio dulje rijeci', TERMS, 'return prefix === term ? end : null;', 'return end;', [
      'oznaka kao dio dulje rijeci: postoji',
    ]],
  ])('%s', async (_name, file, from, to, expected) => expect(await problems(file, from, to)).toEqual(expected));
});
