/**
 * Numeriranje od Uvoda: naslovnica bez broja, rimski na prednjim listovima, arapski od 1 na Uvodu.
 *
 * Jedan izvor za analizu i popravak: analiza vrti isti izracun i nudi zahvat samo kad je `ready`, pa
 * korisnik ne moze dobiti ponudu koju fixer potom odbije. Cista funkcija nad dijelovima paketa.
 *
 * Tri polazna stanja: broja nema, broj vec postoji (obicno od naslovnice nadalje), ili postoji
 * zaglavlje/podnozje bez broja. Autorov tekst u zaglavlju i podnozju ostaje i na naslovnici: kad ona
 * dobije "drukciju prvu stranicu", prva stranica dobiva isti dio bez broja. Kad to nije moguce bez
 * gubitka teksta, stanje je `blocked` i dokument se ne dira.
 *
 * `continuous`: profil trazi brojeve stranica, a raspored ne propisuje. Dodaje se samo broj u podnozje
 * (naslovnica ostaje bez njega), bez prijeloma sekcije i bez promjene brojanja.
 */
import { sectionName } from '../utils/helpers.ts';
import { insertChildInSchemaOrder } from './ooxml-child-order.ts';
import { balancedRanges } from './run-level.ts';
import {
  addContentTypeOverride, addFooterReferenceToSection, addRelationship, buildFooterPageXml, FOOTER_CONTENT_TYPE, FOOTER_REL_TYPE,
  locateBodyHeading, nextFooterPartName, nextRelationshipId, patchSectionPageNumbering,
} from './xml-patch.ts';

export interface IntroNumberingInput {
  documentXml: string;
  relsXml: string;
  contentTypesXml: string;
  settingsXml?: string;
  /** `word/headerN.xml` i `word/footerN.xml`. */
  headerFooterParts: Record<string, string>;
  existingNames: readonly string[];
}

export interface IntroNumberingOptions {
  align?: 'left' | 'center' | 'right';
  frontFmt?: 'lowerRoman' | 'upperRoman';
  /** Samo dodaj broj stranice koji nedostaje; bez rimskog dijela i pocetka od Uvoda. */
  continuous?: boolean;
  showFirst?: boolean;
}

export type IntroNumberingResult =
  | { status: 'blocked' | 'done' }
  | {
    status: 'ready';
    documentXml: string;
    relsXml: string;
    contentTypesXml: string;
    addedParts: Array<{ name: string; content: string }>;
    insertedBreak: boolean;
    addedNumber: boolean;
    mode?: 'placeholder' | 'existing-intro';
  };

/** Naslovi Uvoda (ISTI kriterij kao analyzeDocx introParagraphIndex: sectionName(text) in ovom skupu). */
const INTRO_HEADING_TERMS = ['uvod', 'introduction'];
const SECT = /<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g;
const REF = /<w:(header|footer)Reference\b[^>]*?(?:\/>|>\s*<\/w:\1Reference>)/g;
const TITLE_PG = /<w:titlePg\b(?![^>]*w:val="(?:0|false|off)")[^>]*?(?:\/>|>\s*<\/w:titlePg>)/;
/** Tekst koji uz broj stranice smije nestati s naslovnice: samo oznaka samog broja. Tocku cita samo razred znakova: dva puta do iste tocke znace eksponencijalno trazenje. */
const NUMBER_ONLY = /^(?:str(?:anica)?|page|od|of|[\s\d.,|/\-\u2013\u2014])*$/i;

type Kind = 'header' | 'footer';
interface Ref { kind: Kind; type: string; id: string; xml: string }

const BLOCKED: IntroNumberingResult = { status: 'blocked' };

function refsOf(sect: string): Ref[] {
  return [...sect.matchAll(REF)].map((m) => ({
    kind: m[1] as Kind, type: m[0].match(/w:type="([^"]*)"/)?.[1] ?? 'default', id: m[0].match(/\br:id="([^"]*)"/)?.[1] ?? '', xml: m[0],
  }));
}

function inspect(xml: string): { text: string; hasPage: boolean; empty: boolean; linked: boolean } {
  const instructions = [...xml.matchAll(/<w:instrText\b[^>]*>([^<]*)<|\bw:instr="([^"]*)"/g)].map((m) => m[1] ?? m[2]).join(' ');
  const text = [...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('').trim();
  const graphic = /<w:(?:drawing|pict|object)\b/.test(xml);
  return { text, hasPage: /\bPAGE\b/i.test(instructions), empty: !text && !graphic && !instructions.trim() && !/<w:(?:sdt|fldChar|ins|del|tbl|pBdr|bookmarkStart)\b/.test(xml), linked: graphic || /\br:(?:id|embed|link|pict)=/.test(xml) };
}

/** Odlomak s brojem stranice na kraju postojeceg podnozja; ostatak dijela ostaje bajt po bajt isti. */
function withPageNumber(footerXml: string, align: 'left' | 'center' | 'right'): string | null {
  const paragraph = buildFooterPageXml(align).match(/<w:p>[\s\S]*<\/w:p>/)?.[0];
  const close = footerXml.lastIndexOf('</w:ftr>');
  return paragraph && close >= 0 ? footerXml.slice(0, close) + paragraph + footerXml.slice(close) : null;
}

/**
 * Rucni prijelom stranice neposredno prije Uvoda zamjenjuje prijelom sekcije. Bez toga bi dva prijeloma
 * zaredom ostavila praznu numeriranu stranicu izmedu sadrzaja i Uvoda.
 */
function withoutPageBreakBefore(documentXml: string, headingStart: number): { xml: string; headingStart: number } {
  const ranges = balancedRanges(documentXml, 'w:p').filter(([, close]) => close <= headingStart).sort((a, b) => b[1] - a[1]);
  let edge = headingStart;
  for (const [open, close] of ranges) {
    if (documentXml.slice(close, edge).replace(/<w:p\b[^>]*\/>/g, '').trim()) return { xml: documentXml, headingStart };
    const paragraph = documentXml.slice(open, close);
    const breaks = [...paragraph.matchAll(/<w:br\b[^>]*w:type="page"[^>]*?(?:\/>|>\s*<\/w:br>)/g)];
    const last = breaks[breaks.length - 1];
    const hasText = /<w:t\b[^>]*>[^<]*\S[^<]*<|<w:(?:drawing|pict|object|fldChar|sectPr)\b/.test(paragraph);
    if (last?.index !== undefined) {
      if (/<w:t\b[^>]*>[^<]*\S|<w:(?:drawing|pict|object)\b/.test(paragraph.slice(last.index))) return { xml: documentXml, headingStart };
      const rest = paragraph.slice(0, last.index) + paragraph.slice(last.index + last[0].length);
      // Odlomak koji je nosio samo prijelom nestaje; njegovo mjesto preuzima prijelom sekcije.
      const next = hasText || breaks.length > 1 ? rest : '';
      return { xml: documentXml.slice(0, open) + next + documentXml.slice(close), headingStart: headingStart - (paragraph.length - next.length) };
    }
    if (hasText) return { xml: documentXml, headingStart };
    edge = open;
  }
  return { xml: documentXml, headingStart };
}

export function planIntroNumbering(input: IntroNumberingInput, options: IntroNumberingOptions = {}): IntroNumberingResult {
  const { documentXml } = input;
  if (/<w:sectPrChange\b/.test(documentXml)) return BLOCKED;
  const isIntro = (t: string) => INTRO_HEADING_TERMS.includes(sectionName(t));
  const matches = [...documentXml.matchAll(SECT)];
  const heading = locateBodyHeading(documentXml, isIntro);
  const continuous = options.continuous === true;
  if (!matches.length || (!continuous && (!heading?.hasFrontMatter || heading.ownsSectPr))) return BLOCKED;
  // Sekcija kojoj Uvod pripada: prvi sectPr iza njega.
  const home = continuous ? 0 : matches.findIndex((m) => m.index > heading!.start);
  const breakBefore = !continuous && heading!.breakBefore;
  if (home < 0 || (breakBefore && home === 0)) return BLOCKED;
  const sects = matches.map((m) => m[0]);
  if (/<w:evenAndOddHeaders\b(?![^>]*w:val="(?:0|false|off)")/.test(input.settingsXml ?? '')) return BLOCKED;

  const align = options.align === 'left' || options.align === 'right' ? options.align : 'center';
  const partName = (id: string): string | null => {
    const target = [...input.relsXml.matchAll(/<Relationship\b[^>]*>/g)].find((m) => m[0].includes(`Id="${id}"`))?.[0].match(/\bTarget="([^"]*)"/)?.[1];
    return target ? (target.startsWith('/') ? target.slice(1) : `word/${target}`) : null;
  };
  const partOf = (ref: Ref | undefined) => {
    const xml = ref && input.headerFooterParts[partName(ref.id) ?? ''];
    return xml === undefined || xml === '' ? null : inspect(xml);
  };
  const refs = sects.map(refsOf);
  if (refs.flat().some((ref) => !partOf(ref))) return BLOCKED;
  // Sekcija bez vlastite reference nasljeduje prethodnu.
  // Neodlučiva veza ili dva izvora za istu stranicu nisu sigurni za prepisivanje.
  if (refs.some((list) => list.some((r) => !['default', 'first', 'even'].includes(r.type))
    || new Set(list.map((r) => r.kind + '/' + r.type)).size !== list.length)) return BLOCKED;
  const effective = (kind: Kind): Array<Ref | undefined> => {
    let current: Ref | undefined;
    return refs.map((list) => (current = list.find((r) => r.kind === kind && r.type === 'default') ?? current));
  };
  const footers = effective('footer');
  const headers = effective('header');
  const numbered = sects.map((_, i) => !!partOf(footers[i])?.hasPage || !!partOf(headers[i])?.hasPage);
  const present = numbered.slice(home).every(Boolean);
  // Neprekinuta sekcija pocinje brojati na vrhu stranice samo kad Uvod vec stoji na novoj stranici.
  const samePage = breakBefore && /<w:type\b[^>]*w:val="(?!nextPage")[^"]*"/.test(sects[home]);
  const onNewPage = !samePage || /^(?:(?!<\/w:p>)[\s\S])*?<w:(?:lastRenderedPageBreak|pageBreakBefore)\s*\/>/.test(documentXml.slice(heading!.start));
  // Autor je raspored vec slozio sam: naslovnica bez broja, prednji listovi rimski, Uvod arapski od 1.
  const pgNum = (sect: string, name: string) => sect.match(/<w:pgNumType\b[^>]*>/)?.[0].match(new RegExp(`w:${name}="([^"]*)"`))?.[1];
  if (breakBefore && onNewPage && present && pgNum(sects[home], 'start') === '1' && (!numbered[0] || TITLE_PG.test(sects[0]))
    && sects.every((s, i) => (i < home ? !numbered[i] || /Roman$/.test(pgNum(s, 'fmt') ?? '')
      : (pgNum(s, 'fmt') ?? 'decimal') === 'decimal' && !TITLE_PG.test(s) && (i === home || !pgNum(s, 'start'))))) return { status: 'done' };
  // Novi dio umjesto izmjene dijeljenog izvornika. Zadržava se raspored sekcija.
  function attach(index: number, content: string, mode: 'placeholder' | 'existing-intro'): IntroNumberingResult {
    const id = nextRelationshipId(input.relsXml);
    const name = nextFooterPartName(input.contentTypesXml, [...input.existingNames]);
    const types = addContentTypeOverride(input.contentTypesXml, '/' + name, FOOTER_CONTENT_TYPE);
    const rels = addRelationship(input.relsXml, id, FOOTER_REL_TYPE, name.slice(5));
    if (!types.applied || !rels.applied) return BLOCKED;
    const section = sects[index].replace(REF, (tag, kind) => kind === 'footer' ? tag.replace(/\br:id="[^"]+"/, 'r:id="' + id + '"') : tag);
    const patched = refs[index].some(r=>r.kind==='footer' && r.type==='default') ? section :
      section.replace(/^<w:sectPr\b[^>]*>/, tag=>tag+'<w:footerReference w:type="default" r:id="'+id+'"/>');
    const start = matches[index].index!;
    return { status:'ready', documentXml:documentXml.slice(0,start)+patched+documentXml.slice(start+sects[index].length),
      relsXml:rels.xml, contentTypesXml:types.xml, addedParts:[{name,content}], insertedBreak:false, addedNumber:true, mode };
  }
  if (continuous && sects.length === 1 && !present && footers[0] && refs[0].every(r=>r.type==='default')
      && !TITLE_PG.test(sects[0]) && !partOf(footers[0])?.linked && !/\d+$/.test(partOf(headers[0])?.text ?? '')) {
    const source = input.headerFooterParts[partName(footers[0].id)!];
    const label = /(?:str\.|stranica|page)\s*0$/iu;
    const zero = /^<w:r>(?:<w:rPr>[\s\S]*?<\/w:rPr>)?<w:t(?:\s[^>]+)?>0<\/w:t><\/w:r>\s*<\/w:p>\s*<\/w:ftr>\s*$/;
    if (label.test(partOf(footers[0])!.text) && !/<w:(?:fldSimple|fldChar|instrText|sdt|ins|del|hyperlink|tbl|bookmarkStart)\b/.test(source)) {
      const tail = source.slice(source.lastIndexOf('<w:r>'));
      if (zero.test(tail)) {
        const run = tail.slice(0,tail.indexOf('</w:r>')+6);
        const field = '<w:fldSimple w:instr="PAGE" w:dirty="true">'+run.replace('>0<','>1<')+'</w:fldSimple>';
        return attach(0, source.slice(0,-tail.length)+field+tail.slice(run.length),'placeholder');
      }
    }
  }
  // Uvod ima vlastiti početak od 1 i dokaz prijeloma. Prazne prednje sekcije
  // ne dobivaju broj. Posebna prva stranica Uvoda mora dobiti isti PAGE.
  if (!continuous && breakBefore && onNewPage && home === sects.length-1 && !numbered.some(Boolean)
      && pgNum(sects[home],'start')==='1' && (pgNum(sects[home],'fmt') ?? 'decimal')==='decimal'
      && TITLE_PG.test(sects[home]) && refs[home].some(r=>r.type==='first')
      && refs.flat().every(r=>r.kind==='footer' && r.type!=='even' && partOf(r)?.empty && !partOf(r)?.linked)) {
    return attach(home,buildFooterPageXml(align),'existing-intro');
  }
  if (samePage) return BLOCKED;
  // Vlastiti pocetak brojanja usred skupine i "drukcija prva stranica" usred rada su autorova odluka.
  if (sects.some((s, i) => i !== 0 && ((i !== home && /<w:pgNumType\b[^>]*w:start=/.test(s)) || TITLE_PG.test(s)))) return BLOCKED;
  if (!present && numbered.some(Boolean)) return BLOCKED;
  // Ručno upisan broj (npr. „str. 0”) ostao bi uz novo polje PAGE.
  if (!present && [...headers, ...footers].some((ref) =>
    /(?:^|\b(?:str\.?|stranica|page)\s*)\d{1,4}(?:\s*(?:\/|od|of)\s*\d+)?\s*$/i.test(partOf(ref)?.text ?? ''))) return BLOCKED;

  if (continuous && present) return { status: 'done' };
  // Rad koji pocinje Uvodom nema naslovnice koju bi trebalo ostaviti bez broja.
  const confirmedFirst = options.showFirst === true && !heading && sects.length === 1 && !refs[0].length &&
    !TITLE_PG.test(sects[0]) && !/<w:(?:br|lastRenderedPageBreak|pageBreakBefore)\b/.test(documentXml);
  if (options.showFirst && !confirmedFirst) return BLOCKED;
  const hasCover = !continuous || (!confirmedFirst && heading?.hasFrontMatter !== false);

  let relsXml = input.relsXml;
  let contentTypesXml = input.contentTypesXml;
  const addedParts: Array<{ name: string; content: string }> = [];
  const next = [...sects];
  const firstRefs: string[] = [];
  const hadTitlePg = TITLE_PG.test(sects[0]);
  const firstHas = (kind: Kind) => refs[0].some((r) => r.kind === kind && r.type === 'first');
  const asFirst = (ref: Ref) => `<w:${ref.kind}Reference w:type="first" r:id="${ref.id}"/>`;
  if (refs[0].some((r) => r.type === 'first' && partOf(r)!.hasPage)) return BLOCKED;
  // Bez titlePg se "first" reference ne prikazuju, pa ih titlePg ne smije odjednom ozivjeti.
  if (!hadTitlePg && refs[0].some((r) => r.type === 'first' && !partOf(r)!.empty)) return BLOCKED;

  let titlePg = hasCover;
  let ownFooter = false;
  if (present) {
    titlePg = numbered[0] || hadTitlePg;
    if (!hadTitlePg && numbered[0]) {
      for (const ref of [headers[0], footers[0]]) {
        const part = partOf(ref);
        if (!ref || !part || part.empty) continue;
        if (!part.hasPage) { if (!firstHas(ref.kind)) firstRefs.push(asFirst(ref)); continue; }
        if (part.linked || !NUMBER_ONLY.test(part.text)) return BLOCKED;
      }
    }
  } else {
    const header = headers[0];
    if (titlePg && !hadTitlePg && header && !partOf(header)!.empty && !firstHas('header')) firstRefs.push(asFirst(header));
    const withText = [...new Set(footers.filter((f) => f && !partOf(f)!.empty).map((f) => f!.id))];
    if (withText.length) {
      // Podnozje s tekstom: broj ide u KOPIJU, a izvorni dio ostaje naslovnici.
      if (withText.length > 1 || footers.some((f) => f?.id !== withText[0]) || partOf(footers[0])!.linked) return BLOCKED;
      const source = input.headerFooterParts[partName(withText[0])!];
      const copy = withPageNumber(source, align);
      const id = nextRelationshipId(relsXml);
      const name = nextFooterPartName(contentTypesXml, [...input.existingNames]);
      const types = addContentTypeOverride(contentTypesXml, `/${name}`, FOOTER_CONTENT_TYPE);
      const rels = addRelationship(relsXml, id, FOOTER_REL_TYPE, name.replace(/^word\//, ''));
      if (!copy || !types.applied || !rels.applied) return BLOCKED;
      relsXml = rels.xml; contentTypesXml = types.xml;
      addedParts.push({ name, content: copy });
      if (titlePg && !hadTitlePg && !firstHas('footer')) firstRefs.push(asFirst(footers[0]!));
      refs.forEach((list, i) => list.filter((r) => r.kind === 'footer' && r.type === 'default').forEach((r) => {
        next[i] = next[i].replace(r.xml, r.xml.replace(`"${r.id}"`, `"${id}"`));
      }));
      ownFooter = true;
    } else {
      // Prazna podnozja (Word ih stvori cim se otvori zaglavlje) nemaju sto izgubiti.
      refs.forEach((list, i) => list.filter((r) => r.kind === 'footer' && r.type === 'default').forEach((r) => { next[i] = next[i].replace(r.xml, ''); }));
    }
  }

  const open = (sect: string) => (/\/>$/.test(sect) && !sect.includes('</w:sectPr>') ? sect.replace(/\s*\/>$/, '></w:sectPr>') : sect);
  const withFirstPage = (sect: string): string => {
    let out = open(sect);
    if (firstRefs.length) {
      if (!hadTitlePg) refs[0].filter((r) => r.type === 'first' && firstRefs.some((x) => x.includes(`w:${r.kind}Reference`))).forEach((r) => { out = out.replace(r.xml, ''); });
      out = out.replace(/^<w:sectPr\b[^>]*>/, (tag) => tag + firstRefs.join(''));
    }
    return titlePg && !TITLE_PG.test(out) ? insertChildInSchemaOrder(out.replace(/<w:titlePg\b[^>]*\/>/, ''), 'sectPr', '<w:titlePg/>', 'titlePg') ?? out : out;
  };
  const withoutFirstPage = (sect: string): string => refsOf(sect).filter((r) => r.type === 'first').reduce((out, r) => out.replace(r.xml, ''), sect).replace(TITLE_PG, '');

  let marker = '';
  if (continuous || breakBefore) next[0] = withFirstPage(next[0]);
  else {
    // Prednji dio je KOPIJA sekcije Uvoda (geometrija, stupci, mreza redaka, zaglavlja), a Uvod pocinje na novoj stranici.
    marker = open(next[home]).replace(/<w:pgNumType\b[^>]*?(?:\/>|>\s*<\/w:pgNumType>)/, '');
    if (home === 0) { marker = withFirstPage(marker); next[0] = withoutFirstPage(next[0]); }
    else next[0] = withFirstPage(next[0]);
    next[home] = next[home].replace(/<w:type\b[^>]*?(?:\/>|>\s*<\/w:type>)/, '');
  }
  let i = -1;
  let xml = documentXml.replace(SECT, () => next[i += 1]);
  if (marker) {
    // Sekcije prije Uvoda mijenjaju duljinu, pa se polozaj naslova racuna iznova.
    const cleaned = withoutPageBreakBefore(xml, locateBodyHeading(xml, isIntro)!.start);
    xml = `${cleaned.xml.slice(0, cleaned.headingStart)}<w:p><w:pPr>${marker}</w:pPr></w:p>${cleaned.xml.slice(cleaned.headingStart)}`;
  }
  const mainStart = breakBefore ? home : home + 1;
  const front = options.frontFmt === 'upperRoman' ? 'upperRoman' : 'lowerRoman';
  const numbering = patchSectionPageNumbering(xml, continuous ? [] : Array.from({ length: sects.length + (marker ? 1 : 0) }, (_, index) => ({
    sectionIndex: index,
    fmt: index < mainStart ? front : 'decimal',
    ...(index === 0 || index === mainStart ? { start: 1 } : {}),
  })));
  if (numbering.applied) xml = numbering.xml;

  let addedNumber = ownFooter;
  if (!present && !ownFooter && relsXml && contentTypesXml) {
    const id = nextRelationshipId(relsXml);
    const name = nextFooterPartName(contentTypesXml, [...input.existingNames]);
    const section = addFooterReferenceToSection(xml, 0, id);
    const types = addContentTypeOverride(contentTypesXml, `/${name}`, FOOTER_CONTENT_TYPE);
    const rels = addRelationship(relsXml, id, FOOTER_REL_TYPE, name.replace(/^word\//, ''));
    if (section.applied && types.applied && rels.applied) {
      xml = section.xml; relsXml = rels.xml; contentTypesXml = types.xml;
      addedParts.push({ name, content: buildFooterPageXml(align) });
      addedNumber = true;
    }
  }
  if (!present && !addedNumber) return BLOCKED;
  if (xml === documentXml && !addedParts.length) return { status: 'done' };
  return { status: 'ready', documentXml: xml, relsXml, contentTypesXml, addedParts, insertedBreak: !!marker, addedNumber };
}
