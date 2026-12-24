/** Tijelo dokumenta: odlomci, runovi, polja, popisi, tablice, biljeske i sadrzaj. */
import { attr, child, children, esc, percent, twips, type OdtPackage } from './reader.ts';
import { borders, mergeText, pPrInner, rPrInner, Styles, without, type OdfStyle, type PPrExtra, type ParaProps, type TextProps } from './styles.ts';
import { Numbering, numFormat } from './numbering.ts';
import { blocksXml, columnsOf, fillerParagraph, Pages, type Block, type ParagraphBlock } from './pages.ts';
import { DocxPackage, imageKind, Part } from './package.ts';
import { frameBox, pictureXml, textBoxXml } from './drawing.ts';
import { mathToOmml } from './math.ts';

/** Word prima najvise 63 stupca; ponavljanja iz atributa ne smiju napuhati izlaz. */
const MAX_COLUMNS = 63, MAX_ROW_REPEAT = 1000, MAX_EXTRA_SPACES = 200_000;

/** Slijed blokova u jednom dijelu paketa. */
interface Flow {
  part: Part; blocks: Block[];
  /** 0 je styles.xml (zaglavlja), 1 content.xml: automatski stilovi su odvojeni. */
  scope: 0 | 1;
  /** Samo tijelo dokumenta smije otvarati odjeljke. */
  top?: boolean;
  /** Word ne dopusta okvir s tekstom u okviru ni u biljesci. */
  noBox?: boolean;
  hidden?: boolean; breakNext?: boolean; softBreak?: boolean; pending?: Element[]; lead?: string; fieldFormat?: string;
}
interface ListRoot { style?: string; nums: Map<string, number>; id: number }
interface ListPlace { root: ListRoot; level: number; style?: string; numbered: boolean }
interface RunCtx { base: TextProps; rStyle?: OdfStyle; direct: TextProps }

/** Runovi odlomka; susjedni s istim oblikom se spajaju, a razmaci sazimaju po pravilu ODF-a. */
class Inline {
  private readonly items: { rPr: string | null; xml: string }[] = [];
  /** Zadnji znak je bio razmak koji se sazima; na pocetku odlomka razmaci otpadaju. */
  space = true;
  readonly after: Block[] = [];
  readonly parent?: Inline;
  constructor(parent?: Inline) { this.parent = parent; if (parent) { this.space = parent.space; this.after = parent.after; } }
  run(rPr: string, xml: string): void {
    const last = this.items[this.items.length - 1];
    if (last?.rPr === rPr) last.xml += xml;
    else this.items.push({ rPr, xml });
  }
  raw(xml: string): void { this.items.push({ rPr: null, xml }); }
  toString(): string { return this.items.map((i) => (i.rPr === null ? i.xml : `<w:r>${i.rPr ? `<w:rPr>${i.rPr}</w:rPr>` : ''}${i.xml}</w:r>`)).join('').replace(/<\/w:t><w:t xml:space="preserve">/g, ''); }
}
/** U vlastitom runu: popravak poveznica ne dira run koji uz tekst nosi jos nesto. */
const SOFT_BREAK = '<w:r><w:lastRenderedPageBreak/></w:r>';
const wt = (s: string): string => (s ? `<w:t xml:space="preserve">${esc(s)}</w:t>` : '');
const fieldChar = (type: string): string => `<w:fldChar w:fldCharType="${type}"/>`;
const instruction = (s: string): string => `<w:instrText xml:space="preserve"> ${esc(s)} </w:instrText>`;

const PRESKOCI = new Set(['text:sequence-decls', 'text:variable-decls', 'text:user-field-decls', 'text:dde-connection-decls', 'text:number', 'office:annotation-end', 'text:toc-mark', 'text:toc-mark-start', 'text:toc-mark-end',
  'text:alphabetical-index-mark', 'text:alphabetical-index-mark-start', 'text:alphabetical-index-mark-end', 'text:user-index-mark', 'text:user-index-mark-start', 'text:user-index-mark-end', 'text:reference-mark', 'text:reference-mark-start', 'text:reference-mark-end', 'text:change', 'text:change-start', 'text:change-end', 'svg:title', 'svg:desc', 'table:shapes']);
const INDEKSI = new Set(['text:table-of-content', 'text:illustration-index', 'text:table-index', 'text:object-index', 'text:user-index', 'text:alphabetical-index', 'text:bibliography']);
/** Polja ciji je zapisani rezultat obican tekst rada (naslov, datum, uvjetni tekst, oznaka izvora). */
const STATICNA = /^text:(?:date|time|title|subject|description|keywords|author-|initial-creator|creator|creation-|modification-|print|editing-|sender-|chapter|file-name|template-name|sheet-name|user-defined|user-field|variable-|expression|text-input|conditional-text|hidden-text|placeholder|database-|bibliography-mark|word-count|character-count|paragraph-count|table-count|image-count|object-count|meta|page-variable|reference-ref|sequence-ref|note-ref|measure)/;

export class Converter {
  readonly warnings = new Map<string, number>();
  readonly styles: Styles;
  readonly docx = new DocxPackage();
  private readonly pkg: OdtPackage;
  private readonly content: Element;
  private readonly stylesRoot: Element | null;
  private readonly numbering: Numbering;
  private readonly pages: Pages;
  private readonly flow: Flow;
  private readonly styleNums = new Map<OdfStyle, NonNullable<PPrExtra['num']>>();
  private readonly notes = { footnote: { part: new Part('footnotes'), xml: '', count: 0 }, endnote: { part: new Part('endnotes'), xml: '', count: 0 } };
  private readonly bookmarks = new Map<string, { id: number; name: string }>();
  private readonly bookmarkNames = new Set<string>();
  private readonly headers = { header: 0, footer: 0 };
  private readonly listsById = new Map<string, ListRoot>();
  private readonly lastList = new Map<string, ListRoot>();
  private drawings = 0;
  private spaces = 0;

  constructor(pkg: OdtPackage, content: Element) {
    this.pkg = pkg;
    this.content = content;
    const stylesRoot = pkg.xml('styles.xml');
    this.stylesRoot = stylesRoot;
    this.styles = new Styles([stylesRoot, content]);
    this.numbering = new Numbering([stylesRoot, content], this.styles);
    this.flow = { part: this.docx.document, blocks: [], scope: 1, top: true };
    const settings = pkg.xml('settings.xml');
    for (const item of settings ? [...settings.getElementsByTagName('config:config-item')] : []) if (attr(item, 'config:name') === 'TabsRelativeToIndent') this.styles.tabsFromIndent = item.textContent !== 'false';
    this.pages = new Pages(stylesRoot, {
      styles: this.styles, body: this.flow.blocks, documentPart: this.docx.document, warn: (t) => this.warn(t),
      headerPart: (area, el, fieldFormat) => {
        const part = new Part(`${area}${++this.headers[area]}`), flow: Flow = { part, blocks: [], scope: 0, fieldFormat };
        if (el) this.blocks(el, flow);
        this.finish(flow);
        return this.docx.add(part, area === 'header' ? 'hdr' : 'ftr', blocksXml(flow.blocks), area);
      },
    });
    for (const s of this.styles.all()) {
      const level = s.family === 'paragraph' && s.id ? s.p.outline : undefined;
      if (level === undefined || this.numbering.linked.has(level) || this.styles.resolve(s).p.listStyle === '') continue;
      const num = this.numbering.outline(level);
      if (!num) continue;
      this.numbering.linked.set(level, s.id ?? '');
      this.styleNums.set(s, num);
    }
  }

  private warn(text: string): void { this.warnings.set(text, (this.warnings.get(text) ?? 0) + 1); }

  async build(): Promise<Uint8Array> {
    const text = child(child(this.content, 'office:body'), 'office:text');
    if (!text) throw new Error('nema teksta');
    this.pages.knowsPages = attr(text, 'text:use-soft-page-breaks') === 'true';
    this.blocks(text, this.flow);
    this.finish(this.flow);
    const last = this.pages.final(), body = blocksXml(this.flow.blocks) + last;
    this.docx.add(new Part('styles'), 'styles', this.styles.xml((s) => this.styleNums.get(s)), 'styles');
    const numbering = this.numbering.xml();
    if (numbering) this.docx.add(new Part('numbering'), 'numbering', numbering, 'numbering');
    const noteSettings = this.writeNotes();
    const std = this.styles.resolve(this.styles.get('paragraph', 'Standard', 1)).t;
    this.docx.add(new Part('settings'), 'settings', `<w:zoom w:percent="100"/>${this.pages.mirror ? '<w:mirrorMargins/>' : ''}<w:defaultTabStop w:val="${this.styles.defaults.tabDistance || 709}"/>${std.hyphenate ? '<w:autoHyphenation/>' : ''}`
      + `${this.pages.evenAndOdd ? '<w:evenAndOddHeaders/>' : ''}${noteSettings}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>`, 'settings');
    return this.docx.build(body, ...this.meta());
  }

  /** Podaci o dokumentu; broj stranica i rijeci koje je zapisao LibreOffice analiza cita iz app.xml. */
  private meta(): [string, string] {
    const meta = child(this.pkg.xml('meta.xml'), 'office:meta'), stat = child(meta, 'meta:document-statistic');
    const text = (n: string) => child(meta, n)?.textContent?.trim() ?? '';
    const tag = (name: string, value: string, type = '') => (value ? `<${name}${type}>${esc(value)}</${name}>` : '');
    const date = (v: string) => v.match(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/)?.[0];
    const w3c = ' xsi:type="dcterms:W3CDTF"', created = date(text('meta:creation-date')), modified = date(text('dc:date'));
    const count = (el: string, n: string) => (/^\d{1,9}$/.test(attr(stat, n) ?? '') ? `<${el}>${attr(stat, n)}</${el}>` : '');
    return [
      tag('dc:title', text('dc:title')) + tag('dc:subject', text('dc:subject')) + tag('dc:creator', text('meta:initial-creator') || text('dc:creator')) + tag('cp:lastModifiedBy', text('dc:creator'))
      + tag('dcterms:created', created ? `${created}Z` : '', w3c) + tag('dcterms:modified', modified ? `${modified}Z` : '', w3c),
      `<Application>LibreOffice</Application>${count('Pages', 'meta:page-count')}${count('Words', 'meta:word-count')}${count('CharactersWithSpaces', 'meta:character-count')}${count('Paragraphs', 'meta:paragraph-count')}`,
    ];
  }

  private writeNotes(): string {
    let settings = '';
    for (const kind of ['footnote', 'endnote'] as const) {
      const n = this.notes[kind], conf = children(child(this.stylesRoot, 'office:styles'), 'text:notes-configuration').find((c) => attr(c, 'text:note-class') === kind);
      if (!n.count) continue;
      const start = Number(attr(conf, 'text:start-value') ?? 0), at = attr(conf, 'text:start-numbering-at');
      const special = (type: string, id: number, el: string) => `<w:${kind} w:type="${type}" w:id="${id}"><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:${el}/></w:r></w:p></w:${kind}>`;
      this.docx.add(n.part, `${kind}s`, special('separator', -1, 'separator') + special('continuationSeparator', 0, 'continuationSeparator') + n.xml, `${kind}s`);
      settings += `<w:${kind}Pr><w:numFmt w:val="${numFormat(attr(conf, 'style:num-format') || (kind === 'endnote' ? 'i' : '1'))}"/>${start > 0 ? `<w:numStart w:val="${start + 1}"/>` : ''}`
        + `${at === 'page' && kind === 'footnote' ? '<w:numRestart w:val="eachPage"/>' : ''}<w:${kind} w:id="-1"/><w:${kind} w:id="0"/></w:${kind}Pr>`;
    }
    return settings;
  }

  /** Slijed mora zavrsiti odlomkom i sadrzavati barem jedan (Word odbija prazan dio ili celiju). */
  private finish(flow: Flow): void {
    if (flow.pending?.length) this.paragraph(null, flow);
    const last = flow.blocks[flow.blocks.length - 1];
    if (!last) flow.blocks.push({ kind: 'p', ppr: '', mark: '', sect: '', runs: '' });
    else if (last.kind === 'raw' && last.role === 'table') flow.blocks.push(fillerParagraph());
  }

  private blocks(parent: Element, flow: Flow, list?: ListPlace): void {
    for (const el of children(parent)) this.block(el, flow, list);
  }

  private block(el: Element, flow: Flow, list?: ListPlace): void {
    const name = el.nodeName;
    if (name === 'text:p' || name === 'text:h') this.paragraph(el, flow, list);
    else if (name === 'text:list') this.list(el, flow, list);
    else if (name === 'table:table') this.table(el, flow);
    else if (name === 'text:section') this.section(el, flow, list);
    else if (INDEKSI.has(name)) this.index(el, flow);
    else if (name === 'text:soft-page-break') flow.softBreak = true;
    else if (name === 'text:tracked-changes') { if (children(el).length) this.warn('Dokument ima praćene izmjene; prenesen je konačni tekst, a oznake izmjena nisu.'); }
    else if (name === 'office:annotation') this.warn('Komentari nisu preneseni.');
    else if (name === 'office:forms') { if (children(el).length) this.warn('Kontrole obrasca nisu prenesene.'); }
    else if (name.startsWith('draw:') || name === 'dr3d:scene') (flow.pending ??= []).push(el); // usidreno na stranicu: ide u sljedeci odlomak
    else if (PRESKOCI.has(name)) return;
    else {
      if (name !== 'text:numbered-paragraph' && el.textContent?.trim()) this.warn(`Element ${name} nije podržan; prenesen je samo njegov tekst.`);
      if (el.textContent?.trim() && !children(el).length) this.paragraph(el, flow, list);
      else this.blocks(el, flow, list);
    }
  }

  private section(el: Element, flow: Flow, list?: ListPlace): void {
    const cols = columnsOf(child(this.styles.get('section', attr(el, 'text:style-name'), flow.scope)?.el, 'style:section-properties'));
    const hidden = flow.hidden;
    if (attr(el, 'text:display') === 'none') { flow.hidden = true; this.warn('Skriveni odjeljak prenesen je kao skriveni tekst.'); }
    if (cols && flow.top) this.pages.columns(cols);
    this.blocks(el, flow, list);
    if (cols && flow.top) this.pages.columns();
    flow.hidden = hidden;
  }

  // --- Popisi ---

  private list(el: Element, flow: Flow, outer?: ListPlace): void {
    const level = outer ? Math.min(outer.level + 1, 8) : 0;
    let style = attr(el, 'text:style-name') || outer?.style;
    if (!style) {
      const p = [...el.getElementsByTagName('text:p'), ...el.getElementsByTagName('text:h')][0];
      style = p && this.styles.resolve(this.styles.get('paragraph', attr(p, 'text:style-name'), flow.scope)).p.listStyle;
    }
    let root = outer?.root;
    if (!root) {
      const continued = attr(el, 'text:continue-list');
      root = (continued ? this.listsById.get(continued) : undefined) ?? (attr(el, 'text:continue-numbering') === 'true' && style ? this.lastList.get(style) : undefined) ?? { style, nums: new Map(), id: 0 };
      const id = attr(el, 'xml:id');
      if (id) this.listsById.set(id, root);
      if (style) this.lastList.set(style, root);
    }
    if (!this.numbering.has(style)) this.warn('Popis bez definiranog stila prenesen je bez oznaka.');
    for (const item of children(el)) {
      const start = Number(attr(item, 'text:start-value'));
      if (item.nodeName === 'text:list-item' && attr(item, 'text:start-value') && Number.isInteger(start) && this.numbering.has(style)) root.nums.set(style, this.numbering.newNum(style, { level, value: start }));
      this.blocks(item, flow, { root, level, style, numbered: item.nodeName !== 'text:list-item' });
    }
  }

  /** Numeracija i uvlaka odlomka u popisu; broj nosi samo prvi odlomak stavke. */
  private listProps(list: ListPlace, own: ParaProps, header: boolean): { num?: PPrExtra['num']; ind: ParaProps } {
    const info = this.numbering.level(list.style, list.level);
    if (!list.numbered && !header && info?.numbered && this.numbering.has(list.style)) {
      list.numbered = true;
      let id = list.root.nums.get(list.style);
      if (!id) list.root.nums.set(list.style, id = this.numbering.newNum(list.style));
      return { num: { id, level: list.level }, ind: {} };
    }
    list.numbered = true;
    return { ind: { left: own.left ?? info?.left ?? 0, first: own.first ?? 0 } };
  }

  // --- Odlomci ---

  private paragraph(el: Element | null, flow: Flow, list?: ListPlace): void {
    const { styles } = this, s = styles.get('paragraph', attr(el, 'text:style-name'), flow.scope) ?? styles.get('paragraph', 'Standard', flow.scope);
    const named = styles.common(s), base = styles.resolve(named), full = styles.resolve(s), own = s?.auto ? s : undefined;
    const p: ParaProps = { ...without(own?.p ?? {}, base.p) };
    // Prored i njegovo pravilo su jedan podatak: samo jedan od njih mijenja znacenje drugoga.
    if (p.line !== undefined || p.lineRule !== undefined) Object.assign(p, { line: own?.p.line, lineRule: own?.p.lineRule });
    const opened = flow.top && this.pages.enter(full.p.master, full.p.pageStart, full.p.breakBefore === 'page');
    if (opened) { delete p.breakBefore; flow.breakNext = false; }
    if (flow.breakNext) { p.breakBefore = 'page'; flow.breakNext = false; }
    if (full.p.breakAfter === 'page') flow.breakNext = true;
    if (flow.top && !opened && (flow.softBreak || p.breakBefore === 'page' || full.p.breakBefore === 'page' || el?.getElementsByTagName('text:soft-page-break').length)) this.pages.turned();

    const isHeading = el?.nodeName === 'text:h', level = Math.min(Math.max(Number(attr(el, 'text:outline-level') ?? 1) - 1, 0), 8);
    const header = attr(el, 'text:is-list-header') === 'true';
    if (isHeading && base.p.outline !== level) p.outline = level;
    // Odlomak ciji stil razinu samo nasljedjuje u ODF-u nije naslov; 9 je Wordova oznaka obicnog teksta.
    else if (!isHeading && base.p.outline !== undefined && named?.p.outline === undefined) p.outline = 9;
    let num: PPrExtra['num'];
    if (list) {
      const placed = this.listProps(list, own?.p ?? {}, header);
      num = placed.num;
      Object.assign(p, own?.p.left === undefined ? {} : { left: own.p.left }, own?.p.first === undefined ? {} : { first: own.p.first }, placed.ind);
      if (!num && named && this.styleNums.has(named)) num = { id: 0, level: 0 };
    } else if (named && this.styleNums.has(named)) {
      if (!isHeading || header) num = { id: 0, level: 0 };
      else if (this.styleNums.get(named)?.level !== level) num = this.numbering.outline(level) ?? { id: 0, level: 0 };
    } else if (isHeading && !header && full.p.listStyle !== '') num = this.numbering.outline(level);

    const listLeft = num?.id ? this.numbering.level(list?.style, num.level)?.left : undefined;
    const ppr = pPrInner(p, { style: named?.id === 'Normal' ? undefined : named?.id, num, parentTabs: base.p.tabs, tabShift: styles.tabsFromIndent ? p.left ?? listLeft ?? full.p.left ?? 0 : 0 });
    const ownText = own?.t ?? {}, direct = without(mergeText({ size: base.t.size }, ownText), base.t);
    if (ownText.size === undefined && ownText.sizePct === undefined) delete direct.size;
    const out = new Inline(), ctx: RunCtx = { base: base.t, direct };
    if (flow.lead) {
      // Broj uz visecu uvlaku LibreOffice odvaja sam; Wordu treba tabulator, osim kad tekst vec pocinje razmakom.
      out.raw(flow.lead + ((full.p.first ?? 0) < 0 && !startsWithGap(el) ? '<w:r><w:tab/></w:r>' : ''));
      flow.lead = undefined;
    }
    if (flow.softBreak) { out.raw(SOFT_BREAK); flow.softBreak = false; }
    if (full.p.breakBefore === 'column') out.run('', '<w:br w:type="column"/>');
    for (const f of flow.pending?.splice(0) ?? []) this.drawing(f, ctx, out, flow);
    if (el) this.inline(el, ctx, out, flow);
    flow.blocks.push({ kind: 'p', ppr, mark: rPrInner(flow.hidden ? { ...direct, hidden: true } : direct), sect: '', runs: out.toString() }, ...out.after);
  }

  private rPr(ctx: RunCtx, flow: Flow, extra: TextProps = {}): string {
    let t: TextProps = { ...ctx.direct, ...extra };
    if (ctx.rStyle) {
      // Word prekidace iz stila odlomka i znakovnog stila medjusobno ponistava, ODF uzima unutarnji.
      const r = this.styles.resolve(ctx.rStyle).t;
      for (const k of ['bold', 'italic', 'caps', 'smallCaps', 'hidden'] as const) if (r[k] !== undefined && t[k] === undefined && ctx.base[k]) t[k] = r[k];
    } else t = without(t, ctx.base);
    if (flow.hidden) t.hidden = true;
    return rPrInner(t, ctx.rStyle?.id);
  }

  private enter(ctx: RunCtx, name: string | undefined, flow: Flow): RunCtx {
    const s = this.styles.get('text', name, flow.scope), named = this.styles.common(s);
    if (!s) return ctx;
    let direct: TextProps = { ...ctx.direct }, rStyle = ctx.rStyle;
    if (named) {
      if (rStyle && rStyle !== named) direct = { ...this.styles.resolve(rStyle).t, ...direct };
      for (const k of Object.keys(this.styles.resolve(named).t) as (keyof TextProps)[]) delete direct[k];
      rStyle = named;
    }
    if (s.auto) {
      const size = direct.size ?? (rStyle && this.styles.resolve(rStyle).t.size) ?? ctx.base.size;
      direct = mergeText(s.t.sizePct === undefined ? direct : { ...direct, size }, s.t);
    }
    return { base: ctx.base, rStyle, direct };
  }

  // --- Sadrzaj odlomka ---

  private inline(parent: Element, ctx: RunCtx, out: Inline, flow: Flow): void {
    for (let n = parent.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 || n.nodeType === 4) this.text(n.nodeValue ?? '', ctx, out, flow);
      else if (n.nodeType === 1) this.inlineElement(n as Element, ctx, out, flow);
    }
  }

  private text(raw: string, ctx: RunCtx, out: Inline, flow: Flow): void {
    let s = raw.replace(/[ \t\r\n]+/g, ' ');
    if (out.space && s.startsWith(' ')) s = s.slice(1);
    if (!s) return;
    out.space = s.endsWith(' ');
    out.run(this.rPr(ctx, flow), wt(s));
  }

  private inlineElement(el: Element, ctx: RunCtx, out: Inline, flow: Flow): void {
    const name = el.nodeName, put = (xml: string) => out.run(this.rPr(ctx, flow), xml);
    const field = (instr: string) => {
      const inner = new Inline(out);
      this.inline(el, ctx, inner, flow);
      out.space = inner.space;
      const r = this.rPr(ctx, flow), wrap = (x: string) => `<w:r>${r ? `<w:rPr>${r}</w:rPr>` : ''}${x}</w:r>`;
      out.raw(wrap(fieldChar('begin')) + wrap(instruction(instr)) + wrap(fieldChar('separate')) + inner.toString() + wrap(fieldChar('end')));
    };
    switch (name) {
      case 'text:span': return this.inline(el, this.enter(ctx, attr(el, 'text:style-name'), flow), out, flow);
      case 'text:s': {
        let n = Math.max(1, Math.floor(Number(attr(el, 'text:c') ?? 1)) || 1);
        if (this.spaces + n > MAX_EXTRA_SPACES) { n = 1; this.warn('Neuobičajeno dug niz razmaka skraćen je na jedan razmak.'); }
        this.spaces += n;
        out.space = false;
        return put(wt(' '.repeat(n)));
      }
      case 'text:tab': out.space = false; return put('<w:tab/>');
      case 'text:line-break': out.space = false; return put('<w:br/>');
      case 'text:soft-page-break': return out.raw(SOFT_BREAK);
      case 'text:note': return this.note(el, ctx, out, flow);
      case 'text:a': return this.link(el, ctx, out, flow);
      case 'text:page-number': {
        if (attr(el, 'text:select-page') === 'previous' || attr(el, 'text:select-page') === 'next' || Number(attr(el, 'text:page-adjust') ?? 0)) this.warn('Broj stranice s pomakom prenesen je kao običan tekst.');
        else {
          const format = attr(el, 'style:num-format');
          return field(format && format !== flow.fieldFormat ? `PAGE \\* ${({ i: 'roman', I: 'ROMAN', a: 'alphabetic', A: 'ALPHABETIC' } as Record<string, string>)[format] ?? 'Arabic'}` : 'PAGE');
        }
        return this.inline(el, ctx, out, flow);
      }
      case 'text:page-count': return field('NUMPAGES');
      case 'text:sequence': {
        const seq = attr(el, 'text:name')?.replace(/[^\p{L}\p{N}_]/gu, '_');
        return seq ? field(`SEQ ${seq} \\* ${({ i: 'roman', I: 'ROMAN', a: 'alphabetic', A: 'ALPHABETIC' } as Record<string, string>)[attr(el, 'style:num-format') ?? ''] ?? 'ARABIC'}`) : this.inline(el, ctx, out, flow);
      }
      case 'text:bookmark-ref': {
        const format = attr(el, 'text:reference-format'), target = attr(el, 'text:ref-name');
        if (target && (format === 'text' || format === 'page')) return field(`${format === 'page' ? 'PAGEREF' : 'REF'} ${this.bookmark(target).name} \\h`);
        this.warn('Unakrsne reference prenesene su kao običan tekst.');
        return this.inline(el, ctx, out, flow);
      }
      case 'text:bookmark': case 'text:bookmark-start': case 'text:bookmark-end': {
        const b = this.bookmark(attr(el, 'text:name') ?? '');
        if (name !== 'text:bookmark-end') out.raw(`<w:bookmarkStart w:id="${b.id}" w:name="${b.name}"/>`);
        if (name !== 'text:bookmark-start') out.raw(`<w:bookmarkEnd w:id="${b.id}"/>`);
        return;
      }
      case 'office:annotation': return this.warn('Komentari nisu preneseni.');
      case 'text:ruby': {
        this.warn('Fonetske oznake iznad teksta (ruby) nisu prenesene.');
        const inner = child(el, 'text:ruby-base');
        return inner && this.inline(inner, ctx, out, flow);
      }
      default:
        if (PRESKOCI.has(name)) return;
        if (name.startsWith('draw:') || name === 'dr3d:scene') return this.drawing(el, ctx, out, flow);
        if (/^text:(?:sequence|reference|note)-ref$/.test(name)) this.warn('Unakrsne reference prenesene su kao običan tekst.');
        else if (!STATICNA.test(name) && el.textContent?.trim()) this.warn(`Element ${name} nije podržan; prenesen je samo njegov tekst.`);
        return this.inline(el, ctx, out, flow);
    }
  }

  /** Wordova knjizna oznaka: do 40 znakova, slova, brojke i podvlaka, jedinstvena. */
  private bookmark(name: string): { id: number; name: string } {
    let b = this.bookmarks.get(name);
    if (!b) {
      const root = name.normalize('NFD').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^(?=\d)/, '_').slice(0, 34) || '_oznaka';
      let clean = root;
      for (let n = 2; this.bookmarkNames.has(clean.toLowerCase()); n++) clean = `${root}_${n}`;
      this.bookmarkNames.add(clean.toLowerCase());
      this.bookmarks.set(name, b = { id: this.bookmarks.size + 1, name: clean });
    }
    return b;
  }

  private link(el: Element, ctx: RunCtx, out: Inline, flow: Flow): void {
    const href = (attr(el, 'xlink:href') ?? '').trim(), inner = new Inline(out);
    this.inline(el, this.enter(ctx, attr(el, 'text:style-name') || undefined, flow), inner, flow);
    out.space = inner.space;
    if (href.startsWith('#')) {
      const target = decode(href.slice(1));
      // `#Naslov|outline` cilja naslov po tekstu; Word trazi knjiznu oznaku, pa ostaje samo tekst.
      if (target.includes('|')) { this.warn('Poveznice na naslov bez knjižne oznake prenesene su kao običan tekst.'); return out.raw(inner.toString()); }
      return out.raw(`<w:hyperlink w:anchor="${this.bookmark(target).name}" w:history="1">${inner.toString()}</w:hyperlink>`);
    }
    const url = href.replace(/[\s<>"{}|\\^`]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
    let valid = !!url;
    try { new URL(url, 'https://lokalno.invalid/'); } catch { valid = false; }
    if (!valid) { if (href) this.warn('Neispravna poveznica prenesena je kao običan tekst.'); return out.raw(inner.toString()); }
    out.raw(`<w:hyperlink r:id="${flow.part.rel('hyperlink', url, true)}" w:history="1">${inner.toString()}</w:hyperlink>`);
  }

  private note(el: Element, ctx: RunCtx, out: Inline, flow: Flow): void {
    const kind = attr(el, 'text:note-class') === 'endnote' ? 'endnote' : 'footnote', store = this.notes[kind], body = child(el, 'text:note-body');
    const label = attr(child(el, 'text:note-citation'), 'text:label'), id = ++store.count;
    const refStyle = [...this.styles.all()].find((s) => s.id === (kind === 'footnote' ? 'FootnoteReference' : 'EndnoteReference'));
    const refCtx: RunCtx = { ...ctx, rStyle: refStyle }, id0 = refStyle ? '' : `<w:rStyle w:val="${kind === 'footnote' ? 'FootnoteReference' : 'EndnoteReference'}"/>`;
    const mark = id0 + this.rPr(refCtx, flow, { vert: 'superscript' });
    out.space = false;
    out.run(mark, `<w:${kind}Reference${label ? ' w:customMarkFollows="1"' : ''} w:id="${id}"/>${label ? wt(label) : ''}`);
    const lead = `<w:r><w:rPr>${id0 || `<w:rStyle w:val="${refStyle?.id}"/>`}<w:vertAlign w:val="superscript"/></w:rPr>${label ? wt(label) : `<w:${kind}Ref/>`}</w:r>`;
    const inner: Flow = { part: store.part, blocks: [], scope: flow.scope, noBox: true, lead };
    if (body) this.blocks(body, inner);
    if (inner.lead) inner.blocks.unshift({ kind: 'p', ppr: '', mark: '', sect: '', runs: inner.lead });
    this.finish(inner);
    store.xml += `<w:${kind} w:id="${id}">${blocksXml(inner.blocks)}</w:${kind}>`;
  }

  // --- Slike, okviri i objekti ---

  private drawing(el: Element, ctx: RunCtx, out: Inline, flow: Flow): void {
    const name = el.nodeName;
    if (name === 'draw:a' || name === 'draw:g') { for (const k of children(el)) if (k.nodeName.startsWith('draw:') && k.nodeName !== 'draw:glue-point') this.drawing(k, ctx, out, flow); return; }
    const style = this.styles.get('graphic', attr(el, 'draw:style-name'), flow.scope);
    const box = frameBox(el, style, this.styles, ++this.drawings, this.pages.textWidth());
    const put = (xml: string) => { out.space = false; out.run(this.rPr({ base: ctx.base, direct: {} }, flow), xml); };
    const textual = child(el, 'draw:text-box') ?? (name === 'draw:frame' || name === 'draw:control' ? undefined : el);
    if (textual) {
      if (textual === el) this.warn('Crteži nisu preneseni; tekst iz njih jest.');
      if (!textual.textContent?.trim() && !textual.getElementsByTagName('draw:image').length) return;
      const inner: Flow = { part: flow.part, blocks: [], scope: flow.scope, noBox: true, hidden: flow.hidden, fieldFormat: flow.fieldFormat };
      this.blocks(textual, inner);
      this.finish(inner);
      if (flow.noBox) { this.warn('Okvir s tekstom unutar okvira ili bilješke prenesen je kao obični odlomci.'); out.after.push(...inner.blocks); return; }
      if (attr(el, 'svg:height') === undefined) box.cy = Math.max(box.cy, this.boxHeight(textual, box.cx / 635, flow.scope) * 635);
      return put(textBoxXml(box, blocksXml(inner.blocks), style, this.styles));
    }
    const object = child(el, 'draw:object');
    if (object) {
      const path = (attr(object, 'xlink:href') ?? '').replace(/^\.\//, '');
      const math = path && this.pkg.files.has(`${path}/content.xml`) ? this.pkg.xml(`${path}/content.xml`) : child(object, 'math:math') ?? null;
      if (math?.localName === 'math') { out.space = false; return out.raw(`<m:oMath>${mathToOmml(math)}</m:oMath>`); }
    }
    for (const image of children(el, 'draw:image')) {
      const path = decode((attr(image, 'xlink:href') ?? '').replace(/^\.\//, ''));
      // Neki programi u tekstu ispuste nastavak ("Pictures/0"), a u paketu je "Pictures/0.png".
      const stem = /^Pictures\/[^/.]+$/.test(path) ? [...this.pkg.files.keys()].filter((name) => name.startsWith(`${path}.`)) : [];
      const bytes = this.pkg.files.get(path) ?? (stem.length === 1 ? this.pkg.files.get(stem[0]) : undefined);
      const kind = bytes && imageKind(bytes);
      if (!bytes || !kind) continue;
      if (kind === 'svg' && children(el, 'draw:image').length > 1) continue;
      if (kind === 'svg') this.warn('Slika u formatu SVG možda se neće prikazati u starijem Wordu.');
      const clip = this.styles.prop(style, 'style:graphic-properties', 'fo:clip');
      if (clip && /[1-9]/.test(clip)) this.warn('Obrezivanje slike nije preneseno; slika je cijela.');
      return put(pictureXml(box, flow.part.rel('image', this.docx.image(bytes, kind))));
    }
    const alt = child(el, 'svg:title')?.textContent || child(el, 'svg:desc')?.textContent;
    this.warn(object ? 'Ugrađeni objekt (npr. grafikon) nije prenesen jer nema slikovnu zamjenu.' : name === 'draw:control' ? 'Kontrole obrasca nisu prenesene.' : `Slika nije prenesena (vanjska poveznica ili nepoznat format)${alt ? `: ${alt.trim().slice(0, 80)}` : ''}.`);
  }

  /** Procjena visine okvira kojem ODF zadaje samo najmanju visinu: Word pri otvaranju ne siri okvir sam. */
  private boxHeight(textual: Element, width: number, scope: 0 | 1): number {
    let sum = 0;
    for (const p of [...textual.getElementsByTagName('text:p')]) {
      const { t, p: pp } = this.styles.resolve(this.styles.get('paragraph', attr(p, 'text:style-name'), scope)), size = (t.size ?? 12) * 20;
      const image = Math.max(0, ...[...p.getElementsByTagName('draw:frame')].map((f) => twips(attr(f, 'svg:height')) ?? 0));
      const words = [...p.childNodes].reduce((n, c) => n + (c.nodeName === 'draw:frame' ? 0 : c.textContent?.length ?? 0), 0);
      sum += (pp.before ?? 0) + (pp.after ?? 0) + image + Math.max(image ? 0 : 1, Math.ceil(words * size * 0.5 / Math.max(1, width))) * size * 1.15 * (pp.lineRule === 'auto' && pp.line ? pp.line / 240 : 1);
    }
    return Math.round(sum);
  }

  // --- Sadrzaj i popisi slika i tablica ---

  private index(el: Element, flow: Flow): void {
    const body = child(el, 'text:index-body'), source = children(el).find((c) => c.nodeName.endsWith('-source'));
    const depth = Math.min(9, Math.max(1, Number(attr(source, 'text:outline-level') ?? 9) || 9)), caption = attr(source, 'text:caption-sequence-name');
    const instr = el.nodeName === 'text:table-of-content' ? `TOC \\o "1-${depth}" \\h \\z \\u`
      : (el.nodeName === 'text:illustration-index' || el.nodeName === 'text:table-index') && caption ? `TOC \\h \\z \\c "${caption.replace(/["\\]/g, '')}"` : null;
    if (!instr) { if (body) this.blocks(body, flow); return this.warn('Kazalo ili popis literature iz LibreOfficea prenesen je kao običan tekst.'); }
    const toc = el.nodeName === 'text:table-of-content', title = child(body, 'text:index-title');
    const from = flow.blocks.length;
    if (title) this.blocks(title, flow);
    const entries = flow.blocks.length;
    for (const c of children(body)) if (c !== title) this.block(c, flow);
    if (flow.blocks.length === entries) flow.blocks.push({ kind: 'p', ppr: '', mark: '', sect: '', runs: '' });
    const rows = flow.blocks.slice(entries).filter((b): b is ParagraphBlock => b.kind === 'p');
    if (!rows.length) return;
    rows[0].runs = `<w:r>${fieldChar('begin')}</w:r><w:r>${instruction(instr)}</w:r><w:r>${fieldChar('separate')}</w:r>${rows[0].runs}`;
    rows[rows.length - 1].runs += `<w:r>${fieldChar('end')}</w:r>`;
    if (!toc || flow.blocks.slice(from).some((b) => b.kind === 'p' && b.sect)) return;
    flow.blocks.splice(from, 0, { kind: 'raw', role: 'toc-open', xml: '<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/><w:docPartUnique/></w:docPartObj></w:sdtPr><w:sdtContent>' });
    flow.blocks.push({ kind: 'raw', role: 'toc-close', xml: '</w:sdtContent></w:sdt>' });
  }

  // --- Tablice ---

  private table(el: Element, flow: Flow): void {
    const { styles } = this, style = styles.get('table', attr(el, 'table:style-name'), flow.scope);
    const t = (n: string) => styles.prop(style, 'style:table-properties', n);
    const opened = flow.top && this.pages.enter(style?.p.master, undefined, false);
    if (!opened && t('fo:break-before') === 'page') flow.breakNext = true;
    // Word susjedne tablice spaja u jednu.
    const prev = flow.blocks[flow.blocks.length - 1];
    if (prev?.kind === 'raw' && prev.role === 'table') flow.blocks.push(fillerParagraph());

    const widths: number[] = [], rows: { el: Element; header: boolean }[] = [];
    const total = twips(t('style:width')), relative: number[] = [];
    const scan = (box: Element, header: boolean): void => {
      for (const c of children(box)) {
        if (c.nodeName === 'table:table-column') {
          const cs = styles.get('table-column', attr(c, 'table:style-name'), flow.scope), w = twips(styles.prop(cs, 'style:table-column-properties', 'style:column-width'));
          const r = parseFloat(styles.prop(cs, 'style:table-column-properties', 'style:rel-column-width') ?? '');
          for (let n = Math.min(MAX_COLUMNS, Number(attr(c, 'table:number-columns-repeated') ?? 1)); n > 0 && widths.length < MAX_COLUMNS; n--) { widths.push(w ?? 0); relative.push(r || 0); }
        } else if (c.nodeName === 'table:table-row') rows.push({ el: c, header });
        else if (/^table:table-(?:columns|column-group|header-columns|rows|row-group|header-rows)$/.test(c.nodeName)) scan(c, header || c.nodeName === 'table:table-header-rows');
        else if (c.nodeName === 'text:soft-page-break') flow.softBreak = true;
        else if (c.nodeName.startsWith('draw:') || c.nodeName === 'table:shapes') this.warn('Crteži usidreni na tablicu nisu preneseni.');
        else if (c.nodeName !== 'table:title' && c.nodeName !== 'table:desc' && c.textContent?.trim()) this.warn(`Element ${c.nodeName} u tablici nije prenesen.`);
      }
    };
    scan(el, false);
    const available = total ?? this.pages.textWidth(), relSum = relative.reduce((a, b) => a + b, 0);
    widths.forEach((w, i) => { if (!w) widths[i] = Math.round(relSum ? available * relative[i] / relSum : available / widths.length); });

    interface Span { left: number; cols: number; head: number; tc: string }
    const spans: (Span | undefined)[] = [];
    let xml = '';
    const cellOpen = (cols: number, col: number, merge: string, look: string) => {
      const w = widths.slice(col, col + cols).reduce((a, b) => a + b, 0);
      return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${cols > 1 ? `<w:gridSpan w:val="${cols}"/>` : ''}${merge}${look}</w:tcPr>`;
    };
    for (const row of rows) for (let rep = Math.min(MAX_ROW_REPEAT, Math.max(1, Number(attr(row.el, 'table:number-rows-repeated') ?? 1))); rep > 0; rep--) {
      const rs = styles.get('table-row', attr(row.el, 'table:style-name'), flow.scope), r = (n: string) => styles.prop(rs, 'style:table-row-properties', n);
      const exact = twips(r('style:row-height')), least = twips(r('style:min-row-height'));
      const trPr = (r('fo:keep-together') === 'always' ? '<w:cantSplit/>' : '') + (exact ? `<w:trHeight w:val="${exact}" w:hRule="exact"/>` : least ? `<w:trHeight w:val="${least}" w:hRule="atLeast"/>` : '') + (row.header ? '<w:tblHeader/>' : '');
      let cells = '', col = 0, skip = 0;
      for (const c of children(row.el)) {
        if (c.nodeName !== 'table:table-cell' && c.nodeName !== 'table:covered-table-cell') continue;
        for (let n = Math.min(MAX_COLUMNS, Math.max(1, Number(attr(c, 'table:number-columns-repeated') ?? 1))); n > 0 && col < MAX_COLUMNS; n--, col++) {
          if (c.nodeName === 'table:covered-table-cell') {
            if (c.textContent?.trim()) this.warn('Tekst skriven ispod spojene ćelije nije prenesen (ni LibreOffice ga ne prikazuje).');
            const span = spans[col];
            if (skip > 0) skip--;
            else if (span && span.left > 0) { if (span.head === col) cells += `${cellOpen(span.cols, col, '<w:vMerge/>', span.tc)}<w:p/></w:tc>`; }
            else cells += `${cellOpen(1, col, '', '')}<w:p/></w:tc>`;
            continue;
          }
          const cols = Math.min(MAX_COLUMNS - col, Math.max(1, Number(attr(c, 'table:number-columns-spanned') ?? 1))), down = Math.max(1, Number(attr(c, 'table:number-rows-spanned') ?? 1));
          const look = this.cellLook(styles.get('table-cell', attr(c, 'table:style-name'), flow.scope));
          for (let k = 0; k < cols; k++) spans[col + k] = { left: down, cols, head: col, tc: look };
          skip = cols - 1;
          const inner: Flow = { part: flow.part, blocks: [], scope: flow.scope, noBox: flow.noBox, hidden: flow.hidden, breakNext: flow.breakNext, softBreak: flow.softBreak, fieldFormat: flow.fieldFormat };
          flow.breakNext = flow.softBreak = false;
          this.blocks(c, inner);
          this.finish(inner);
          cells += `${cellOpen(cols, col, down > 1 ? '<w:vMerge w:val="restart"/>' : '', look)}${blocksXml(inner.blocks)}</w:tc>`;
        }
      }
      for (const s of new Set(spans)) if (s) s.left--;
      while (widths.length < col) widths.push(Math.round(available / Math.max(1, col)));
      if (cells) xml += `<w:tr>${trPr ? `<w:trPr>${trPr}</w:trPr>` : ''}${cells}</w:tr>`;
    }
    if (!xml) return;
    const align = t('table:align'), left = twips(t('fo:margin-left')), rel = percent(t('style:rel-width'));
    const sum = widths.reduce((a, b) => a + b, 0);
    flow.blocks.push({
      kind: 'raw', role: 'table',
      xml: `<w:tbl><w:tblPr>${rel ? `<w:tblW w:w="${Math.round(rel * 50)}" w:type="pct"/>` : `<w:tblW w:w="${sum}" w:type="dxa"/>`}`
        + `${align === 'center' || align === 'right' ? `<w:jc w:val="${align}"/>` : ''}${left && align !== 'center' && align !== 'right' ? `<w:tblInd w:w="${left}" w:type="dxa"/>` : ''}<w:tblLayout w:type="fixed"/>`
        + `<w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${xml}</w:tbl>`,
    });
    if (t('fo:break-after') === 'page') flow.breakNext = true;
  }

  private cellLook(style: OdfStyle | undefined): string {
    const a = (n: string) => this.styles.prop(style, 'style:table-cell-properties', n), b = borders(a);
    const edges = ([['top', b.borderTop], ['left', b.borderLeft], ['bottom', b.borderBottom], ['right', b.borderRight]] as const).filter(([, v]) => v).map(([k, v]) => `<w:${k} ${v}/>`).join('');
    const pad = (['top', 'left', 'bottom', 'right'] as const).map((s) => [s, twips(a(`fo:padding-${s}`) ?? a('fo:padding'))] as const).filter(([, v]) => v !== undefined).map(([s, v]) => `<w:${s} w:w="${v}" w:type="dxa"/>`).join('');
    const fill = a('fo:background-color')?.match(/^#([0-9a-f]{6})$/i)?.[1], v = a('style:vertical-align');
    return `${edges ? `<w:tcBorders>${edges}</w:tcBorders>` : ''}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill.toUpperCase()}"/>` : ''}${pad ? `<w:tcMar>${pad}</w:tcMar>` : ''}${v === 'middle' || v === 'bottom' ? `<w:vAlign w:val="${v === 'middle' ? 'center' : 'bottom'}"/>` : ''}`;
  }
}

/** Pocinje li tekst odlomka razmakom ili tabulatorom. */
function startsWithGap(el: Element | null): boolean {
  for (let n = el?.firstChild; n; n = n.firstChild) {
    if (n.nodeType === 3) return /^[\s\u00a0]/.test(n.nodeValue ?? '');
    if (n.nodeName === 'text:s' || n.nodeName === 'text:tab') return true;
  }
  return false;
}

/** Putanja ili sidro iz `xlink:href`; neispravan postotni zapis ostaje kakav jest. */
function decode(s: string): string { try { return decodeURIComponent(s); } catch { return s; } }
