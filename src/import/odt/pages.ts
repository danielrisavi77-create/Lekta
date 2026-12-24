/** Odjeljci: `style:master-page` i `style:page-layout` -> `w:sectPr` sa zaglavljima i podnozjima. */
import { attr, child, children, twips } from './reader.ts';
import { numFormat } from './numbering.ts';
import type { Part } from './package.ts';
import type { Styles } from './styles.ts';

export interface ParagraphBlock { kind: 'p'; ppr: string; mark: string; sect: string; runs: string }
export type Block = ParagraphBlock | { kind: 'raw'; xml: string; role: 'table' | 'toc-open' | 'toc-close' };
export const paragraphXml = (b: ParagraphBlock): string => {
  const inner = b.ppr + (b.mark ? `<w:rPr>${b.mark}</w:rPr>` : '') + b.sect;
  return `<w:p>${inner ? `<w:pPr>${inner}</w:pPr>` : ''}${b.runs}</w:p>`;
};
export const blocksXml = (blocks: Block[]): string => blocks.map((b) => (b.kind === 'p' ? paragraphXml(b) : b.xml)).join('');
/** Odlomak bez teksta koji Word trazi iza tablice; sitan da ne pomice stranice. */
export const fillerParagraph = (): ParagraphBlock => ({ kind: 'p', ppr: '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>', mark: '<w:sz w:val="2"/>', sect: '', runs: '' });

interface Columns { count: number; gap: number }
interface Section { master?: string; type: 'nextPage' | 'continuous'; start?: number; cols?: Columns; from: number; turned?: boolean }
type Kind = 'default' | 'first' | 'even';
type Area = 'header' | 'footer';

export interface PagesHost {
  styles: Styles;
  body: Block[];
  documentPart: Part;
  /** Pretvara sadrzaj zaglavlja ili podnozja u dio paketa i vraca relaciju; `null` je prazan dio. */
  headerPart(area: Area, el: Element | null, fieldFormat: string | undefined): string;
  warn(text: string): void;
}

export const columnsOf = (props: Element | undefined): Columns | undefined => {
  const c = child(props, 'style:columns'), count = Number(attr(c, 'fo:column-count') ?? 1);
  return count > 1 && count <= 45 ? { count, gap: twips(attr(c, 'fo:column-gap')) ?? 720 } : undefined;
};

export class Pages {
  private readonly layouts = new Map<string, Element>();
  private readonly masters = new Map<string, Element>();
  private readonly refs = new Map<Element, string>();
  private readonly seen = new Set<string>();
  private empty: Partial<Record<Area, string>> = {};
  private cur: Section;
  private readonly host: PagesHost;
  evenAndOdd = false;
  mirror = false;
  /** Dokument nosi meke prijelome, pa se zna koji odjeljak ima samo jednu stranicu. */
  knowsPages = false;

  constructor(stylesRoot: Element | null, host: PagesHost) {
    this.host = host;
    for (const l of children(child(stylesRoot, 'office:automatic-styles'), 'style:page-layout')) this.layouts.set(attr(l, 'style:name') ?? '', l);
    for (const m of children(child(stylesRoot, 'office:master-styles'), 'style:master-page')) this.masters.set(attr(m, 'style:name') ?? '', m);
    this.cur = { master: this.masters.has('Standard') ? 'Standard' : [...this.masters.keys()][0], type: 'nextPage', from: 0 };
  }

  /** Poziva se ispred svakog odlomka i tablice u tijelu; `true` kad pocinje novi odjeljak. */
  enter(master: string | undefined, start: number | undefined, breaks: boolean): boolean {
    const named = master && this.masters.has(master) ? master : undefined;
    if (!named && !(start !== undefined && breaks)) return false;
    this.open({ master: named ?? this.cur.master, type: 'nextPage', start });
    return true;
  }
  /** Unutar odjeljka je pocela nova stranica (rucni ili zapisani meki prijelom). */
  turned(): void { this.cur.turned = true; }
  /** Odjeljak sa stupcima usred stranice; bez argumenta povratak na jedan stupac. */
  columns(cols?: Columns): void { this.open({ master: this.cur.master, type: 'continuous', cols }); }

  private open(next: Omit<Section, 'from'>): void {
    const { body } = this.host;
    if (body.length > this.cur.from) this.close();
    // Prazan odjeljak se zamjenjuje, ali prijelom stranice koji je vec najavio ostaje.
    else if (this.cur.type === 'nextPage' && next.type === 'continuous') next = { ...next, type: 'nextPage', start: this.cur.start };
    this.cur = { ...next, from: body.length };
  }
  private close(): void {
    const { body } = this.host;
    if (body[body.length - 1].kind === 'raw' && (body[body.length - 1] as { role: string }).role === 'toc-close') {
      // Omotac sadrzaja se skida da oznaka odjeljka stane na zadnju stavku, bez novog praznog odlomka.
      body.pop();
      const open = body.map((b) => b.kind === 'raw' && b.role === 'toc-open').lastIndexOf(true);
      if (open >= 0) body.splice(open, 1, { kind: 'raw', role: 'toc-open', xml: '' });
    }
    if (body[body.length - 1].kind !== 'p') body.push(fillerParagraph());
    (body[body.length - 1] as ParagraphBlock).sect = this.sectPr();
  }
  final(): string { return this.sectPr(); }

  private area(master: Element | undefined, area: Area, kind: Kind): Element | undefined {
    const el = child(master, `style:${area}${kind === 'default' ? '' : kind === 'first' ? '-first' : '-left'}`);
    return el && attr(el, 'style:display') !== 'false' ? el : undefined;
  }

  private sectPr(): string {
    const { cur, host } = this;
    let master = this.masters.get(cur.master ?? ''), first: Element | undefined, even: Element | undefined;
    const nextName = attr(master, 'style:next-style-name'), next = nextName && nextName !== cur.master ? this.masters.get(nextName) : undefined;
    const layoutOf = (m: Element | undefined) => this.layouts.get(attr(m, 'style:page-layout-name') ?? '');
    if (master && next) {
      if (attr(next, 'style:next-style-name') === cur.master) {
        const lijeva = attr(layoutOf(master), 'style:page-usage') === 'left';
        [master, even] = lijeva ? [next, master] : [master, next];
      } else if (cur.turned || !this.knowsPages) {
        first = master;
        master = next;
        if (JSON.stringify(this.geometry(layoutOf(first), undefined)) !== JSON.stringify(this.geometry(layoutOf(master), undefined))) host.warn('Prva stranica ima drukčije margine ili veličinu od ostalih; Word to u istom odjeljku ne podržava, pa su preuzete margine ostalih stranica.');
      }
    }
    const props = child(layoutOf(master), 'style:page-layout-properties');
    const pick = (area: Area, kind: Kind): Element | undefined =>
      kind === 'default' ? this.area(master, area, kind)
        : kind === 'first' ? (first ? this.area(first, area, 'default') : this.area(master, area, 'first'))
          : even ? this.area(even, area, 'default') : this.area(master, area, 'even');
    const titlePg = cur.type === 'nextPage' && (!!first || !!pick('header', 'first') || !!pick('footer', 'first'));
    const hasEven = !!even || !!pick('header', 'even') || !!pick('footer', 'even');
    if (hasEven) this.evenAndOdd = true;
    const formats = new Set<string>();
    for (const m of [master, first, even]) for (const f of m ? [...m.getElementsByTagName('text:page-number')] : []) { const v = attr(f, 'style:num-format'); if (v) formats.add(v); }
    // Jedan izricit oblik u poljima vrijedi za cijeli odjeljak; Word ga drzi na odjeljku, ne na polju.
    const shared = formats.size === 1 ? [...formats][0] : undefined;

    let refs = '';
    for (const area of ['header', 'footer'] as const) for (const kind of ['default', 'first', 'even'] as const) {
      if ((kind === 'first' && !titlePg) || (kind === 'even' && !hasEven)) continue;
      // Kad je samo zaglavlje razlicito na prvoj ili lijevoj stranici, podnozje ostaje zajednicko.
      const el = pick(area, kind) ?? (kind === 'first' && !first || kind === 'even' && !even ? pick(area, 'default') : undefined);
      const key = `${area}/${kind}`;
      let id: string | undefined;
      if (el) {
        id = this.refs.get(el) ?? host.headerPart(area, el, shared);
        this.refs.set(el, id);
        this.seen.add(key);
      } else if (this.seen.has(key)) id = this.empty[area] ??= host.headerPart(area, null, undefined); // inace bi Word naslijedio prethodni odjeljak
      if (id) refs += `<w:${area}Reference w:type="${kind}" r:id="${id}"/>`;
    }

    if (attr(layoutOf(master), 'style:page-usage') === 'mirrored') this.mirror = true;
    const g = this.geometry(layoutOf(master), master);
    const cols = cur.cols ?? columnsOf(props);
    return `<w:sectPr>${refs}<w:type w:val="${cur.type}"/><w:pgSz w:w="${g.w}" w:h="${g.h}"${g.w > g.h ? ' w:orient="landscape"' : ''}/>`
      + `<w:pgMar w:top="${g.top}" w:right="${g.right}" w:bottom="${g.bottom}" w:left="${g.left}" w:header="${g.header}" w:footer="${g.footer}" w:gutter="${g.gutter}"/>`
      + `<w:pgNumType w:fmt="${numFormat(shared ?? (attr(props, 'style:num-format') || '1'))}"${cur.start === undefined ? '' : ` w:start="${cur.start}"`}/>`
      + `<w:cols${cols ? ` w:num="${cols.count}"` : ''} w:space="${cols?.gap ?? 720}"/>${titlePg ? '<w:titlePg/>' : ''}</w:sectPr>`;
  }

  /** ODF margina seze do zaglavlja, Wordova do teksta: razliku cini visina podrucja zaglavlja. */
  private geometry(layout: Element | undefined, master: Element | undefined) {
    const p = child(layout, 'style:page-layout-properties'), all = twips(attr(p, 'fo:margin'));
    const m = (side: string) => twips(attr(p, `fo:margin-${side}`)) ?? all ?? 1134;
    const areaHeight = (area: Area): number => {
      const el = this.area(master, area, 'default') ?? this.area(master, area, 'first');
      if (!el) return 0;
      const hf = child(child(layout, `style:${area}-style`), 'style:header-footer-properties');
      const gap = twips(attr(hf, area === 'header' ? 'fo:margin-bottom' : 'fo:margin-top')) ?? 0;
      const least = twips(attr(hf, 'svg:height')) ?? twips(attr(hf, 'fo:min-height')) ?? 0;
      return least > gap ? least : gap + this.contentHeight(el);
    };
    const top = m('top'), bottom = m('bottom'), head = areaHeight('header'), foot = areaHeight('footer');
    return {
      w: twips(attr(p, 'fo:page-width')) ?? 11906, h: twips(attr(p, 'fo:page-height')) ?? 16838,
      top: top + head, bottom: bottom + foot, left: m('left'), right: m('right'),
      header: head ? top : Math.min(709, top), footer: foot ? bottom : Math.min(709, bottom), gutter: twips(attr(p, 'loext:margin-gutter')) ?? 0,
    };
  }
  /** Procjena visine zaglavlja kad je raspored zadaje samo sadrzajem (redak je 1,15 velicine slova). */
  private contentHeight(el: Element): number {
    let sum = 0;
    for (const p of children(el, 'text:p')) {
      const { t, p: pp } = this.host.styles.resolve(this.host.styles.get('paragraph', attr(p, 'text:style-name'), 0));
      const line = (t.size ?? 12) * 23;
      sum += (pp.before ?? 0) + (pp.after ?? 0) + (pp.line === undefined ? line : pp.lineRule === 'auto' ? line * pp.line / 240 : Math.max(pp.line, pp.lineRule === 'atLeast' ? line : 0));
    }
    return Math.round(sum);
  }
  /** Sirina teksta aktualnog odjeljka, za postotne sirine. */
  textWidth(): number {
    const master = this.masters.get(this.cur.master ?? ''), g = this.geometry(this.layouts.get(attr(master, 'style:page-layout-name') ?? ''), undefined);
    return Math.max(1440, g.w - g.left - g.right);
  }
}
