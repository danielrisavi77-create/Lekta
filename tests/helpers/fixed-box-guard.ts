/**
 * Gard: promjena stila Normal i docDefaults ne smije stici do odlomaka u okvirima fiksne velicine.
 *
 * Nalaz audita 2026-12-09: `line-spacing-fixer` je stilu Normal upisao prored 1,5, odlomci
 * naslovnice u `w:txbxContent` su ga naslijedili, tekst se prelio i odrezao (LibreOffice PDF
 * `vub-tehnicki-upute-zavrsni` bez oko 80 rijeci). Helper vrti tablicu scenarija nad stvarnim (ili
 * mutiranim) fixerima i vraca popis problema; prazan popis je cisto.
 *
 * Djelotvorna vrijednost se ovdje racuna NEOVISNO o `fixed-box-guard.ts` (izravno, pa stil Normal,
 * pa docDefaults, pa zadano), jer bi mjerenje istim kodom koji se provjerava bilo kruzno. Svaki
 * scenarij uz to tvrdi da se TIJELO stvarno promijenilo, inace bi cist popis bio vakuumski.
 */
import {
  alignmentFixer as realAlignment,
  fontFixer as realFont,
  lineSpacingFixer as realLineSpacing,
  paragraphSpacingFixer as realParagraphSpacing,
  type DocxXmlParts,
} from '../../src/repair/fixers';

export interface FrameFixers {
  lineSpacingFixer: typeof realLineSpacing;
  fontFixer: typeof realFont;
  alignmentFixer: typeof realAlignment;
  paragraphSpacingFixer: typeof realParagraphSpacing;
}

export const REAL_FRAME_FIXERS: FrameFixers = {
  lineSpacingFixer: realLineSpacing,
  fontFixer: realFont,
  alignmentFixer: realAlignment,
  paragraphSpacingFixer: realParagraphSpacing,
};

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml"';

export const FRAME_STYLES = `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="200" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:style></w:styles>`;

const body = (text: string, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const textBox = (text: string) => `<w:p><w:r><w:pict><v:shape style="width:300pt;height:60pt"><v:textbox><w:txbxContent>${body(text)}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`;
const frame = (rule: 'exact' | 'atLeast', text: string, extra = '') => body(text, `<w:framePr w:w="5000" w:h="800" w:hRule="${rule}" w:hAnchor="page" w:vAnchor="page" w:x="1400" w:y="2000"/>${extra}`);

/** Tijelo, tekstualni okvir, okvir fiksne visine i okvir koji raste (kontrola: on se SMIJE mijenjati). */
export const FRAME_DOCUMENT = `<w:document ${NS}><w:body>${body('Tijelo jedan')}${body('Tijelo dva')}${textBox('Okvir naslovnice')}${frame('exact', 'Okvir fiksne visine')}${frame('atLeast', 'Okvir koji raste')}${body('Tijelo s proredom', '<w:spacing w:line="276" w:lineRule="auto"/>')}${frame('exact', 'Okvir s proredom', '<w:spacing w:line="276" w:lineRule="auto"/>')}<w:sectPr/></w:body></w:document>`;

/** Najdublji odlomak s tekstom `text` (bez ugnijezdenog odlomka). */
function paragraphWith(xml: string, text: string): string {
  for (const m of xml.matchAll(/<w:p\b[^>]*>((?:(?!<w:p\b)[\s\S])*?)<\/w:p>/g)) if (m[1].includes(`>${text}<`)) return m[0];
  throw new Error(`nema odlomka "${text}"`);
}

const normalBlock = (styles: string) => /<w:style\b[^>]*w:styleId="Normal"[\s\S]*?<\/w:style>/.exec(styles)?.[0] ?? '';
const docDefaults = (styles: string) => /<w:docDefaults>[\s\S]*?<\/w:docDefaults>/.exec(styles)?.[0] ?? '';
const firstAttr = (xml: string, element: string, name: string) => new RegExp(`<w:${element}\\b[^>]*\\b${name}="([^"]*)"`).exec(xml)?.[1] ?? null;

/** Djelotvorni prored (`w:line`) odlomka: izravno, stil Normal, docDefaults, zadano 240. */
function effectiveLine(parts: DocxXmlParts, text: string): string {
  const pPr = /<w:pPr\b[\s\S]*?<\/w:pPr>/.exec(paragraphWith(parts.documentXml, text))?.[0] ?? '';
  const normalPPr = /<w:pPr\b[\s\S]*?<\/w:pPr>/.exec(normalBlock(parts.stylesXml))?.[0] ?? '';
  const ddPPr = /<w:pPrDefault>[\s\S]*?<\/w:pPrDefault>/.exec(docDefaults(parts.stylesXml))?.[0] ?? '';
  return firstAttr(pPr.replace(/<w:rPr\b[\s\S]*?<\/w:rPr>/g, ''), 'spacing', 'w:line') ?? firstAttr(normalPPr, 'spacing', 'w:line') ?? firstAttr(ddPPr, 'spacing', 'w:line') ?? '240';
}

/** Djelotvorna velicina (`w:sz`) prvog runa: izravno, stil Normal, docDefaults, zadano 20. */
function effectiveSize(parts: DocxXmlParts, text: string): string {
  const run = /<w:r\b[^>]*>[\s\S]*?<\/w:r>/.exec(paragraphWith(parts.documentXml, text).replace(/<w:pPr\b[\s\S]*?<\/w:pPr>/, ''))?.[0] ?? '';
  const normalRPr = /<w:rPr\b[\s\S]*?<\/w:rPr>/.exec(normalBlock(parts.stylesXml).replace(/<w:pPr\b[\s\S]*?<\/w:pPr>/, ''))?.[0] ?? '';
  const ddRPr = /<w:rPrDefault>[\s\S]*?<\/w:rPrDefault>/.exec(docDefaults(parts.stylesXml))?.[0] ?? '';
  return firstAttr(run, 'sz', 'w:val') ?? firstAttr(normalRPr, 'sz', 'w:val') ?? firstAttr(ddRPr, 'sz', 'w:val') ?? '20';
}

interface Expectation { text: string; measure: 'prored' | 'velicina'; want: string }
interface Scenario { id: string; run: (f: FrameFixers, parts: DocxXmlParts) => ReturnType<FrameFixers['lineSpacingFixer']>; expect: Expectation[] }

const LINE = (text: string, want: string): Expectation => ({ text, measure: 'prored', want });
const SIZE = (text: string, want: string): Expectation => ({ text, measure: 'velicina', want });

export const FRAME_SCENARIOS: readonly Scenario[] = [
  {
    id: 'prored 1,5 u stilu Normal',
    run: (f, parts) => f.lineSpacingFixer(parts, 1.5),
    expect: [LINE('Tijelo jedan', '360'), LINE('Okvir koji raste', '360'), LINE('Okvir naslovnice', '276'), LINE('Okvir fiksne visine', '276')],
  },
  {
    id: 'prored 1,5 s dubokim ciscenjem',
    run: (f, parts) => f.lineSpacingFixer(parts, 1.5, true),
    expect: [LINE('Tijelo s proredom', '360'), LINE('Okvir s proredom', '276'), LINE('Okvir naslovnice', '276'), LINE('Okvir fiksne visine', '276')],
  },
  {
    id: 'velicina 12 pt u stilu Normal',
    run: (f, parts) => f.fontFixer(parts, { fontSizePt: 12 }),
    expect: [SIZE('Tijelo jedan', '24'), SIZE('Okvir koji raste', '24'), SIZE('Okvir naslovnice', '22'), SIZE('Okvir fiksne visine', '22')],
  },
];

/** Problemi: neprimijenjen fixer, pogresna djelotvorna vrijednost ili drugi prolaz koji nije no-op. */
export function fixedBoxProblems(fixers: FrameFixers = REAL_FRAME_FIXERS): string[] {
  const problems: string[] = [];
  const input: DocxXmlParts = { documentXml: FRAME_DOCUMENT, stylesXml: FRAME_STYLES };
  for (const scenario of FRAME_SCENARIOS) {
    const first = scenario.run(fixers, input);
    if (!first.applied) { problems.push(`${scenario.id}: fixer nije primijenjen (${first.reason ?? 'bez razloga'})`); continue; }
    for (const e of scenario.expect) {
      const got = e.measure === 'prored' ? effectiveLine(first.parts, e.text) : effectiveSize(first.parts, e.text);
      if (got !== e.want) problems.push(`${scenario.id}: ${e.measure} "${e.text}" je ${got}, ocekivano ${e.want}`);
    }
    const second = scenario.run(fixers, first.parts);
    if (second.applied || second.parts.documentXml !== first.parts.documentXml || second.parts.stylesXml !== first.parts.stylesXml) {
      problems.push(`${scenario.id}: drugi prolaz nije no-op`);
    }
  }
  return problems;
}
