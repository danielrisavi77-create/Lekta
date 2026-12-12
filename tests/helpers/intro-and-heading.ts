import { analyzeDocx } from '../../src/analysis/analyze-docx';
import type { Check } from '../../src/scoring/checks';
import type { StructureEvalMeasurements } from '../../src/scoring/evaluate/measurements';
import { buildComposedProfile } from './conformance';
import { buildDocxFile, type DocSpec } from './docx-builder';

type Selection = { profileId: string; workType: string };
export const vuka = { profileId: 'vuka-strojarski-diplomski', workType: 'graduate' };

interface Variant {
  start?: number;
  frontPage?: boolean;
  page?: boolean;
  singleSection?: boolean;
  gap?: boolean;
  pageInAppendixOnly?: boolean;
  heading?: string;
  alignment?: 'center' | 'left';
}

/** Ista veza rId100 kao u graditelju podnožja. Mijenja se prisutnost polja PAGE u prednjem dijelu. */
export async function inspectIntro(selection: Selection, v: Variant) {
  const { profileId, workType } = selection;
  const profile = buildComposedProfile({ id: profileId, profileId, workType });
  const ref = v.frontPage
    ? '<w:footerReference w:type="default" r:id="rId100" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>'
    : '';
  const front = { text: '', raw: '<w:p><w:pPr><w:sectPr>' + ref + '<w:pgNumType w:fmt="lowerRoman"/></w:sectPr></w:pPr></w:p>' };
  const spec: DocSpec = {
    paragraphs: [
      { text: 'Naslovnica' },
      ...(v.singleSection ? [] : [front]),
      ...(v.gap ? [{ text: 'Predgovor' }] : []),
      { text: v.heading ?? '1. UVOD', styleId: 'Heading1', sizePt: 12, bold: true, jc: v.alignment ?? 'left' },
      { text: 'Probni odlomak za provjeru numeriranja stranica i položaja naslova.' },
      ...(v.pageInAppendixOnly ? [
        { text: '', raw: '<w:p><w:pPr><w:sectPr><w:pgNumType w:start="1"/></w:sectPr></w:pPr></w:p>' },
        { text: 'Prilozi' },
      ] : []),
    ],
    pageNumberStart: v.start,
    footer: { page: v.page ?? true, align: 'right' },
  };
  const settings = { profileId, workType, citationStyle: profile.recommendedCitation || 'fpzg',
    language: profile.documentLanguage || 'hr', strictness: 'standard', methodology: 'auto', selectionIds: {} };
  const result = await analyzeDocx(buildDocxFile(spec), profile, settings, () => {}, { skipFinalDelay: true });
  return { profile, measurements: result.details.measurements as StructureEvalMeasurements,
    checks: result.checks as Check[] };
}
