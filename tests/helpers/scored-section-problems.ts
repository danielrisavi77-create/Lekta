import { bodyParagraphs, parseXml } from '../../src/docx/parser';
import type { detectScoredSections } from '../../src/analysis/scored-sections';

export function scoredSectionProblems(detect: typeof detectScoredSections): string[] {
  const cases = [
    { id: 'stil', text: 'Uvod', styleName: 'Sadržaj 1', basic: false, profile: false },
    { id: 'ručni', text: 'Uvod\t3', basic: false, profile: false },
    { id: 'prefiks', text: '1. Uvodnik', basic: false, profile: false },
    { id: 'rečenica', text: 'Uvod je izostavljen.', basic: false, profile: false },
    { id: 'podnaslov', text: 'Uvod u temu', basic: false, profile: true },
    { id: 'naslov', text: '1. Uvod', basic: true, profile: true },
  ];
  const problems: string[] = [];
  for (const { id, basic, profile, ...p } of cases) {
    const result = detect([{ ...p, index: 1 }], 'hr', [{ label: 'Uvod', terms: ['uvod'] }]);
    if (result.basic.found.intro !== basic) problems.push(id + ' (opća)');
    if (result.required[0]?.found !== profile) problems.push(id + ' (profilna)');
  }
  const doc = parseXml('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + '<w:body><w:p><w:fldSimple w:instr="TOC"><w:r><w:t>Uvod</w:t></w:r></w:fldSimple></w:p></w:body></w:document>');
  const field = detect([{ index: 1, text: 'Uvod' }], 'hr', [{ label: 'Uvod', terms: ['uvod'] }], bodyParagraphs(doc));
  if (field.basic.found.intro || field.required[0]?.found) problems.push('polje bez stila');
  const hr = { label: 'HR', terms: ['sažetak na hrvatskom'] };
  const en = { label: 'EN', terms: ['sažetak na engleskom'] };
  const titles = [{ text: 'Sažetak', index: 1 }, { text: 'Abstract', index: 2 }];
  const pair = detect(titles, 'hr', [hr, en]).required;
  if (!pair[0]?.found || !pair[1]?.found) problems.push('kratki naslovi');
  const one = detect([{ text: 'Sažetak na engleskom', index: 1 }], 'hr',
    [{ ...hr, terms: [...hr.terms, 'sažetak'] }, en]).required;
  if (one[0]?.found || !one[1]?.found) problems.push('dvostruko priznanje');
  const other = detect(titles, 'hr', [hr, { label: 'SV', terms: ['sažetak na švedskom'] }]).required;
  if (other.some(r => r.found)) problems.push('drugi jezici');
  return problems;
}
