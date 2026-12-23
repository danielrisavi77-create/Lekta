// @vitest-environment node
// Golden zatecenog ponasanja citatnih alata (src/citations/CLAUDE.md: prvo golden, pa promjena).
// Potpuno ispunjen unos mora ostati isti kroz svaki popravak ciscenja praznih polja, a parser koji
// cita i analizator (bibliography-structure, bibliography-repair-fixer) mora vracati ista polja.
// Namjerna promjena se osvjezava s `npx vitest run tests/citation-tools-golden.test.ts -u` i cita u diffu.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { formatFromSpec, type CitationSpec } from '../src/citations/citation-spec';
import { formatCitation, type CitationInput, type CitationStyle, type SourceType } from '../src/tools/citation';
import { parseReference } from '../src/citations/parse-reference';

const VERIFIED = path.resolve(__dirname, '../data/tools/citation-specs/verified');
const TYPES: SourceType[] = ['knjiga', 'poglavlje', 'clanak', 'mrezni', 'zavrsni', 'propis'];
const STYLES: CitationStyle[] = ['autor-godina', 'apa', 'harvard', 'chicago-author-date', 'fusnota', 'ieee', 'vancouver'];
const FULL: Omit<CitationInput, 'type'> = {
  authors: 'Ivić, Ivan; Horvat, Ana', title: 'Naslov djela', container: 'Zbornik radova', editor: 'M. Kovač',
  year: '2022', publisher: 'Naklada', place: 'Zagreb', volume: '12', issue: '3', pages: '10-20',
  url: 'https://primjer.hr/a', doi: '10.1234/abc', accessed: '2. 7. 2026.', institution: 'Fakultet',
};
const REFERENCES = [
  'Zakon o radu, Narodne novine, 93/14, 127/17, 98/19.',
  'Zakon o radu. Narodne novine, 93/14.',
  'Ivić, I. (2020). Naslov knjige. Zagreb: Izdavač.',
  'Horvat, A. (2019). Naslov članka. Časopis, 28(3), 45-67.',
  'Kovač, M. (2021). Naslov poglavlja. U: A. Urednik (ur.), Naslov zbornika (str. 33-50). Zagreb: Naklada.',
  'Ivić, I. (2022). Naslov stranice. https://primjer.hr/a (pristupljeno 3. 7. 2026.)',
  'Ivić, I. (2018). Naslov rada (diplomski rad). Zagreb: Fakultet političkih znanosti.',
  'Horvat A, Ivić I. Naslov članka. Lijec Vjesn. 2019;141(3):45-52.',
  'A. Horvat and I. Ivić, "Naslov rada," IEEE Trans. Test, vol. 5, no. 2, pp. 10-20, 2019.',
  'Horvat, Ana. "Naslov članka." Časopis 12, no. 3 (2019): 45-67.',
];

describe('golden citatnih alata', () => {
  it('potpuno ispunjen unos kroz svaki spec i opci stil', async () => {
    const lines: string[] = [];
    for (const f of fs.readdirSync(VERIFIED).filter((x) => x.endsWith('.json')).sort()) {
      const spec = JSON.parse(fs.readFileSync(path.join(VERIFIED, f), 'utf-8')) as CitationSpec;
      if (spec.outcome !== 'custom-spec') continue;
      for (const type of TYPES) {
        const r = formatFromSpec(spec, { type, ...FULL });
        lines.push(`${f} ${type} | ${r.citation} | ${r.inText}`);
      }
    }
    for (const style of STYLES) for (const type of TYPES) {
      const r = formatCitation({ type, ...FULL }, style);
      lines.push(`${style} ${type} | ${r.citation} | ${r.inText}`);
    }
    await expect(lines.join('\n') + '\n').toMatchFileSnapshot('./fixtures/citation-tools-golden.txt');
  });

  it('parseReference vraca ista polja', async () => {
    const out = REFERENCES.map((raw) => ({ raw, ...parseReference(raw) }));
    await expect(JSON.stringify(out, null, 2) + '\n').toMatchFileSnapshot('./fixtures/parse-reference-golden.json');
  });
});
