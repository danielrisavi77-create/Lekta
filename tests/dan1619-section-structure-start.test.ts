// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseXml } from '../src/docx/parser';
import { analyzeSectionStructure } from '../src/analysis/section-structure';
import { once, withMutants } from './helpers/source-mutant';

// DAN-1619 nastavak: isti ugovor kao `analyzeDocx` (gate-mutations-page-start) vrijedi i za
// `details.sectionStructure`. Nula je izricit pocetak, nepoznata vrijednost ostaje neizmjerena.
const cases = [
  [null, undefined], ['', undefined], ['  ', undefined], ['0', 0], [' 0 ', 0], ['1', 1],
  ['5', 5], ['001', 1], ['abc', undefined], ['1e0', undefined], ['1.5', undefined],
  ['9007199254740993', undefined],
] as const;

function documentXml(): string {
  const sections = cases.map(([start], index) => {
    const startAttr = start === null ? '' : ` w:start="${start}"`;
    return `<w:p><w:pPr><w:sectPr><w:pgNumType w:fmt="decimal"${startAttr}/></w:sectPr></w:pPr><w:r><w:t>Sekcija ${index}</w:t></w:r></w:p>`;
  }).join('');
  return '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
    + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>'
    + sections + '<w:p><w:r><w:t>Kraj</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>'
    + '</w:body></w:document>';
}

type Analyze = typeof analyzeSectionStructure;

/** Vraca sirove ulaze cije je ocitanje krivo; prazan popis znaci ispravan parser. */
function problems(analyze: Analyze): Array<string | null> {
  const document = parseXml(documentXml(), 'sections');
  // Dokaz da je ulaz stvarno sadrzavao ciljanu klasu (nula, prazno, izostalo, nevaljano).
  const raw = Array.from(document.getElementsByTagName('w:pgNumType'), (el) =>
    el.hasAttribute('w:start') ? el.getAttribute('w:start') : null);
  expect(raw).toEqual(cases.map(([start]) => start));
  const result = analyze({ document, packageXmlParts: {}, paragraphs: [] });
  expect(result.sections).toHaveLength(cases.length + 1);
  const wrong = cases.flatMap(([start, expected], index) => {
    const numbering = result.sections[index].numbering;
    const hasKey = Object.prototype.hasOwnProperty.call(numbering, 'start');
    const ok = expected === undefined ? !hasKey : numbering.start === expected;
    return ok ? [] : [start];
  });
  // Negativna kontrola: zavrsna sekcija bez pgNumType nema pocetak.
  if (result.sections[cases.length].numbering.start !== undefined) wrong.push('bez-pgNumType');
  return wrong;
}

const relative = 'src/analysis/section-structure.ts';

describe('DAN-1619: pocetni broj u strukturi sekcija', () => {
  it('cita nulu i ostavlja nepoznatu vrijednost neizmjerenom', async () => {
    expect(problems(analyzeSectionStructure)).toEqual([]);
    expect(await withMutants([{ relative }], (m) => problems(m.analyzeSectionStructure))).toEqual([]);
  });

  it('zateceni parser (intAttr, samo > 0) gubi nulu i krivo cita eksponent i decimale', async () => {
    const mutate = (src: string) => once(src, "readPageStart(pageNum) ?? undefined", "intAttr(pageNum, 'w:start')");
    expect(await withMutants([{ relative, mutate }], (m) => problems(m.analyzeSectionStructure)))
      .toEqual(['0', ' 0 ', '1e0', '1.5', '9007199254740993']);
  });
});
