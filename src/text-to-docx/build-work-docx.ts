/**
 * PROTOTIP "tekst u Word": autorov cisti tekst + podaci naslovnice -> .docx po pravilima profila.
 *
 * Cista jezgra bez DOM-a, mreze i modela. NIJE ozicena u aplikaciju; poziva je samo
 * scripts/tekst-u-word.mts. Lekta ovdje slaze FORMU: autorski odlomci ulaze doslovno i istim redom,
 * a sve sto generator doda (naslovnica, "Sadržaj", polje sadrzaja, prazan nositelj odjeljka) je
 * nabrojano u `generated`. `assertExactText` prije isporuke cita gotov XML i odbija svaku razliku.
 *
 * Vrijednosti forme dolaze iz slozenog profila. Sto profil ne propisuje, a dokument mora imati, je u
 * ASSUMED i vraca se korisniku u `assumptions`.
 */
import { titlePageDoc, zipStore, type ZipFile } from '../docx/docx-writer';
import { buildFooterPageXml, buildTocFieldXml } from '../repair/xml-patch';
import { buildTitlePage, type TitlePageInput } from '../tools/title-page';
import type { TitlePageTemplate } from '../title-pages/template-schema';
import { sectionName } from '../utils/helpers';
import { illegalCharacter, parseText, type SectionTerm, type TextBlock } from './parse-text';

/** Vrijednost verificiranog zapisa `section-surgery-rules`. */
export interface NumberingRule {
  frontMatter?: { numbering?: string; removePageNumberFromTitlePage?: boolean };
  mainMatter?: { numbering?: string; startAt?: number };
}

export interface WorkDocxInput {
  text: string;
  titlePage: TitlePageInput;
  template?: TitlePageTemplate | null;
  /** Profil iz composeAnalysisProfile. */
  profile: Record<string, unknown>;
  numbering?: NumberingRule | null;
}

export interface WorkDocxResult {
  bytes: Uint8Array<ArrayBuffer>;
  /** Prepoznati naslovi, da autor provjeri svaku odluku. */
  headings: TextBlock[];
  /** Sav tekst koji nije autorov, redom kojim stoji u dokumentu. */
  generated: string[];
  missingTitleFields: string[];
  omittedTitleFields: string[];
  /** Obvezni dijelovi profila kojih u tekstu nema; ne umecu se, jer su sadrzaj. */
  missingSections: string[];
  warnings: string[];
  assumptions: string[];
}

/** Sto FPZG profil ne propisuje. Svaka vrijednost ima redak u `assumptions`. */
const ASSUMED = {
  marginCm: 2.5,
  headingSizePt: [14, 12, 12, 12],
  headingBeforePt: 12,
  headingAfterPt: 6,
  paragraphAfterPt: 6,
  referenceHangingCm: 1.25,
  pageNumberAlign: 'center' as const,
};

const TOC_TITLE = 'Sadržaj';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const DOC_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WORD_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

const twips = (cm: number): number => Math.round(cm * 567);
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Tabulator mora biti `w:tab`; goli znak u `w:t` Word prikaze kao razmak. */
const run = (text: string, rPr = ''): string =>
  `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${text.split('\t').map((t) => (t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : '')).join('<w:tab/>')}</w:r>`;
const para = (pPr: string, text: string, rPr = ''): string =>
  `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${text ? run(text, rPr) : ''}</w:p>`;

interface Form {
  font: string;
  sizePt: number;
  spacing: number;
  justify: boolean;
  margins: { top: number; right: number; bottom: number; left: number };
}

/** Font, velicina i prored moraju doci iz profila; bez njih generator nema sto primijeniti i staje. */
function readForm(profile: Record<string, unknown>, assumptions: string[]): Form {
  const font = Array.isArray(profile.font) ? profile.font[0] : undefined;
  const sizePt = Array.isArray(profile.size) ? profile.size[0] : undefined;
  if (typeof font !== 'string' || typeof sizePt !== 'number' || typeof profile.spacing !== 'number') {
    throw new Error('Profil ne propisuje font, veličinu slova ili prored; dokument se ne može složiti po pravilima.');
  }
  if (profile.requireA4 !== true) assumptions.push('Format papira A4 (profil ga ne propisuje).');
  const margins = profile.margins as Form['margins'] | undefined;
  if (!margins) assumptions.push(`Margine ${ASSUMED.marginCm} cm (profil ih ne navodi).`);
  else if (profile.checkMargins !== true) assumptions.push('Margine su iz profila, ali profil ih ne boduje: vrijednost nije potvrđena kao propis.');
  if (profile.justify !== true) assumptions.push('Lijevo poravnanje teksta (profil ne propisuje poravnanje).');
  const m = ASSUMED.marginCm;
  return { font, sizePt, spacing: profile.spacing, justify: profile.justify === true, margins: margins ?? { top: m, right: m, bottom: m, left: m } };
}

function stylesXml(f: Form): string {
  const fonts = `<w:rFonts w:ascii="${esc(f.font)}" w:hAnsi="${esc(f.font)}" w:eastAsia="${esc(f.font)}" w:cs="${esc(f.font)}"/>`;
  const size = (pt: number) => `<w:sz w:val="${Math.round(pt * 2)}"/><w:szCs w:val="${Math.round(pt * 2)}"/>`;
  const line = `w:line="${Math.round(f.spacing * 240)}" w:lineRule="auto"`;
  const style = (id: string, name: string, pPr: string, rPr = '', next = '') =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>${next}<w:qFormat/>` +
    `<w:pPr>${pPr}</w:pPr>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}</w:style>`;
  const headingSpacing = `<w:spacing w:before="${ASSUMED.headingBeforePt * 20}" w:after="${ASSUMED.headingAfterPt * 20}"/>`;
  const headings = ASSUMED.headingSizePt.map((pt, i) =>
    style(`Heading${i + 1}`, `heading ${i + 1}`, `<w:keepNext/><w:keepLines/>${headingSpacing}<w:jc w:val="left"/><w:outlineLvl w:val="${i}"/>`,
      `<w:b/>${size(pt)}`, '<w:next w:val="Normal"/>'));
  const textWidth = twips(21) - twips(f.margins.left) - twips(f.margins.right);
  const tocs = [0, 1, 2].map((i) =>
    style(`TOC${i + 1}`, `toc ${i + 1}`, `<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${textWidth}"/></w:tabs><w:ind w:left="${i * 220}"/><w:jc w:val="left"/>`));
  const hanging = twips(ASSUMED.referenceHangingCm);
  return `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr>${fonts}${size(f.sizePt)}<w:lang w:val="hr-HR"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="0" w:after="${ASSUMED.paragraphAfterPt * 20}" ${line}/><w:jc w:val="${f.justify ? 'both' : 'left'}"/></w:pPr></w:style>` +
    headings.join('') +
    style('TOCHeading', 'TOC Heading', `<w:keepNext/>${headingSpacing}<w:jc w:val="left"/>`, `<w:b/>${size(ASSUMED.headingSizePt[0])}`) +
    tocs.join('') +
    style('Bibliography', 'Bibliography', `<w:ind w:left="${hanging}" w:hanging="${hanging}"/>`) +
    '</w:styles>';
}

const pageFormat = (numbering: string | undefined, startAt?: number): string => {
  const fmt = numbering === 'roman' ? 'lowerRoman' : 'decimal';
  return `<w:pgNumType w:fmt="${fmt}"${startAt === undefined ? '' : ` w:start="${startAt}"`}/>`;
};

/** Vidljivi tekst svakog odlomka gotovog document.xml-a; tabulator se vraca u znak. */
export function readParagraphTexts(documentXml: string): string[] {
  const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return (documentXml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) ?? []).map((p) =>
    [...p.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, '').matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>/g)]
      .map((m) => (m[1] === undefined ? '\t' : decode(m[1]))).join(''));
}

/** Gard isporuke: dokument smije sadrzavati tocno ocekivane odlomke, tim redom, i nista drugo. */
export function assertExactText(documentXml: string, expected: readonly string[]): void {
  const actual = readParagraphTexts(documentXml);
  const at = Array.from({ length: Math.max(actual.length, expected.length) }).findIndex((_, i) => actual[i] !== expected[i]);
  if (at >= 0) throw new Error(`Tekst dokumenta odstupa od ulaza u odlomku ${at + 1}; dokument nije izdan.`);
}

export function buildWorkDocx(input: WorkDocxInput): WorkDocxResult {
  const { profile } = input;
  const assumptions: string[] = [];
  const form = readForm(profile, assumptions);
  const required = (Array.isArray(profile.requiredSections) ? profile.requiredSections : []) as Array<SectionTerm & { label?: string }>;
  const { blocks, warnings } = parseText(input.text, required, typeof profile.maxDecimalLevels === 'number' ? profile.maxDecimalLevels : 4);
  const headings = blocks.filter((b) => b.kind === 'heading');

  const title = buildTitlePage(input.titlePage, input.template ?? undefined);
  const titleSpec = titlePageDoc(title, input.template ?? undefined);

  for (const p of titleSpec.paragraphs) {
    if (illegalCharacter(p.text)) throw new Error(`Podatak naslovnice "${p.text}" sadrži znak koji .docx ne može zapisati.`);
  }

  // Osnovni tekst pocinje Uvodom; bez njega prvim naslovom koji nije prednji dio.
  let main = blocks.findIndex((b) => b.section === 'intro');
  if (main < 0) {
    main = blocks.findIndex((b) => b.kind === 'heading' && !['declaration', 'abstract', 'toc'].includes(b.section ?? ''));
    warnings.push(main < 0
      ? 'Nema nijednog naslova: sadržaj će biti prazan. Naslove označi s "# ".'
      : `Uvod nije prepoznat; osnovni tekst počinje naslovom "${blocks[main].text}".`);
    if (main < 0) main = 0;
  }
  const front = blocks.slice(0, main);
  const back = blocks.slice(main);

  const generated: string[] = [];
  const expected: string[] = [];
  const body: string[] = [];
  const add = (xml: string, text: string, own = false) => {
    body.push(xml);
    expected.push(text);
    if (!own) generated.push(text);
  };

  let inReferences = false;
  const addBlock = (b: TextBlock, i: number) => {
    if (b.kind === 'heading') {
      if (b.level === 1) inReferences = b.section === 'refs';
      // Prvi odlomak odjeljka vec pocinje na novoj stranici.
      const breakBefore = i > 0 && b.level === 1 && ['refs', 'abstract', 'declaration', 'toc'].includes(b.section ?? '');
      const style = b.section === 'toc' ? 'TOCHeading' : `Heading${b.level}`;
      add(para(`<w:pStyle w:val="${style}"/>${breakBefore ? '<w:pageBreakBefore/>' : ''}`, b.text), b.text, true);
      return;
    }
    add(para(inReferences ? '<w:pStyle w:val="Bibliography"/>' : '', b.text), b.text, true);
  };

  const page = `<w:pgSz w:w="${twips(21)}" w:h="${twips(29.7)}"/>`;
  const margin = (m: Form['margins']) =>
    `<w:pgMar w:top="${twips(m.top)}" w:right="${twips(m.right)}" w:bottom="${twips(m.bottom)}" w:left="${twips(m.left)}" w:header="708" w:footer="708" w:gutter="0"/>`;
  const footer = '<w:footerReference w:type="default" r:id="rId3"/>';
  const rule = input.numbering ?? null;
  const numbered = profile.requirePageNumbers === true || rule !== null;
  if (!rule) assumptions.push(numbered ? 'Arapski brojevi stranica u nizu, naslovnica bez broja (profil ne propisuje shemu).' : 'Bez brojeva stranica (profil ih ne traži).');

  // Naslovnica: raspored i tipografija iz predloska, zadnji redak nosi prijelom odjeljka.
  titleSpec.paragraphs.forEach((p, i) => {
    const last = i === titleSpec.paragraphs.length - 1;
    const titleFooter = numbered && rule?.frontMatter?.removePageNumberFromTitlePage === false ? footer : '';
    const sect = last ? `<w:sectPr>${titleFooter}${page}${margin(titleSpec.marginsCm ?? form.margins)}</w:sectPr>` : '';
    const pPr = `<w:spacing w:before="${Math.round((p.spacingBeforePt ?? 0) * 20)}" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="${p.jc ?? 'center'}"/>${sect}`;
    const font = esc(p.font ?? form.font);
    const rPr = `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${p.bold ? '<w:b/>' : ''}${p.italic ? '<w:i/>' : ''}${p.caps ? '<w:caps/>' : ''}<w:sz w:val="${Math.round((p.sizePt ?? form.sizePt) * 2)}"/>`;
    add(para(pPr, p.text, rPr), p.text);
  });

  // Prednji dio: autorovi odlomci ispred Uvoda, zatim sadrzaj ako ga autor nije sam oznacio.
  const tocText = readParagraphTexts(buildTocFieldXml())[0];
  const addToc = () => add(buildTocFieldXml(), tocText);
  const ownToc = front.some((b) => b.section === 'toc');
  if (ownToc) warnings.push('Tekst već ima naslov sadržaja: polje sadržaja stoji ispod njega, a ručno upisani reci sadržaja ostaju u dokumentu.');
  front.forEach((b, i) => {
    addBlock(b, i);
    if (b.section === 'toc') addToc();
  });
  if (!ownToc) {
    add(para(`<w:pStyle w:val="TOCHeading"/>${front.length ? '<w:pageBreakBefore/>' : ''}`, TOC_TITLE), TOC_TITLE);
    addToc();
  }
  const pageNumbers = (fmt: string | undefined, startAt?: number) => (numbered ? pageFormat(fmt, startAt) : '');
  const ref = numbered ? footer : '';
  add(para(`<w:sectPr>${ref}${page}${margin(form.margins)}${pageNumbers(rule?.frontMatter?.numbering, rule ? 1 : undefined)}</w:sectPr>`, ''), '');

  inReferences = false;
  back.forEach(addBlock);
  const finalSection = `<w:sectPr>${ref}${page}${margin(form.margins)}${pageNumbers(rule?.mainMatter?.numbering, rule?.mainMatter?.startAt)}</w:sectPr>`;
  const documentXml = `${HEAD}<w:document ${W} ${R}><w:body>${body.join('')}${finalSection}</w:body></w:document>`;
  assertExactText(documentXml, expected);

  assumptions.push(
    `Naslovi podebljani, ${ASSUMED.headingSizePt[0]} pt (razina 1) i ${ASSUMED.headingSizePt[1]} pt (niže razine), razmak ${ASSUMED.headingBeforePt}/${ASSUMED.headingAfterPt} pt.`,
    `Razmak iza odlomka ${ASSUMED.paragraphAfterPt} pt, bez uvlake prvog retka.`,
    `Bibliografske jedinice s visećom uvlakom ${ASSUMED.referenceHangingCm} cm.`,
    'Literatura, sažetak, izjava i sadržaj počinju na novoj stranici; poglavlja se nastavljaju.',
    'Razmaci na naslovnici i veličina slova koju predložak ne navodi.',
  );
  if (numbered) assumptions.push('Broj stranice u sredini podnožja; rimski brojevi malim slovima od i.');

  const names = blocks.map((b) => sectionName(b.text));
  const missingSections = required
    .filter((r) => r.key !== 'toc' && !r.terms.some((t) => names.some((n) => n.startsWith(sectionName(t)))))
    .map((r) => r.label ?? r.key);

  const enc = new TextEncoder();
  const override = (part: string, type: string) => `<Override PartName="/word/${part}.xml" ContentType="${WORD_TYPE}.${type}+xml"/>`;
  const rel = (id: number, type: string, target: string) => `<Relationship Id="rId${id}" Type="${DOC_REL}/${type}" Target="${target}"/>`;
  const relationships = (xml: string) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${xml}</Relationships>`;
  const parts: Array<[string, string]> = [
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${override('document', 'document.main')}${override('styles', 'styles')}${override('settings', 'settings')}${numbered ? override('footer1', 'footer') : ''}</Types>`],
    ['_rels/.rels', relationships(rel(1, 'officeDocument', 'word/document.xml'))],
    ['word/document.xml', documentXml],
    ['word/_rels/document.xml.rels', relationships(rel(1, 'styles', 'styles.xml') + rel(2, 'settings', 'settings.xml') + (numbered ? rel(3, 'footer', 'footer1.xml') : ''))],
    ['word/styles.xml', stylesXml(form)],
    // Bez oznake 15 Word otvara dokument u nacinu kompatibilnosti.
    ['word/settings.xml', `${HEAD}<w:settings ${W}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`],
  ];
  if (numbered) parts.push(['word/footer1.xml', buildFooterPageXml(ASSUMED.pageNumberAlign)]);
  const files: ZipFile[] = parts.map(([name, xml]) => ({ name, data: enc.encode(xml) }));

  return {
    bytes: zipStore(files), headings, generated, missingSections, warnings, assumptions,
    missingTitleFields: title.missing, omittedTitleFields: title.omitted,
  };
}
