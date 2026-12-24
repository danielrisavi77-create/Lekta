/** Stilovi: ODF svojstva -> kanonski zapis -> OOXML `w:pPr`, `w:rPr` i `styles.xml`. */
import { attr, child, children, esc, percent, twips } from './reader.ts';

export interface TextProps {
  font?: string; size?: number; sizePct?: number; bold?: boolean; italic?: boolean; caps?: boolean; smallCaps?: boolean;
  strike?: 'none' | 'single' | 'double'; underline?: string; color?: string; bg?: string; hidden?: boolean;
  vert?: 'superscript' | 'subscript' | 'baseline'; spacing?: number; scale?: number; lang?: string; hyphenate?: boolean;
}
interface Tab { pos: number; type: string; leader?: string }
export interface ParaProps {
  align?: string; before?: number; after?: number; left?: number; right?: number; first?: number;
  line?: number; lineRule?: 'auto' | 'exact' | 'atLeast'; keepNext?: boolean; keepLines?: boolean; widow?: boolean;
  breakBefore?: 'page' | 'column' | 'auto'; breakAfter?: 'page' | 'column' | 'auto'; contextual?: boolean; tabs?: Tab[]; bg?: string;
  borderTop?: string; borderBottom?: string; borderLeft?: string; borderRight?: string;
  outline?: number; master?: string; pageStart?: number; listStyle?: string;
}
export interface OdfStyle {
  name: string; family: string; parent?: string; auto: boolean; el: Element; t: TextProps; p: ParaProps;
  /** Oznaka u styles.xml; samo zajednicki stilovi odlomka i teksta. */
  id?: string; wordName?: string;
}

/** Programska imena LibreOfficea i Wordova -> Wordovi ugradjeni stilovi. */
const UGRADJENI: Record<string, [string, string]> = {
  standard: ['Normal', 'Normal'], normal: ['Normal', 'Normal'], 'text body': ['BodyText', 'Body Text'], title: ['Title', 'Title'],
  subtitle: ['Subtitle', 'Subtitle'], header: ['Header', 'header'], footer: ['Footer', 'footer'], caption: ['Caption', 'caption'],
  footnote: ['FootnoteText', 'footnote text'], 'footnote text': ['FootnoteText', 'footnote text'],
  endnote: ['EndnoteText', 'endnote text'], 'endnote text': ['EndnoteText', 'endnote text'],
  'contents heading': ['TOCHeading', 'TOC Heading'], quotations: ['Quote', 'Quote'], 'list paragraph': ['ListParagraph', 'List Paragraph'],
  'footnote anchor': ['FootnoteReference', 'footnote reference'], 'footnote reference': ['FootnoteReference', 'footnote reference'],
  'endnote anchor': ['EndnoteReference', 'endnote reference'], 'endnote reference': ['EndnoteReference', 'endnote reference'],
  'internet link': ['Hyperlink', 'Hyperlink'], hyperlink: ['Hyperlink', 'Hyperlink'],
  'visited internet link': ['FollowedHyperlink', 'FollowedHyperlink'], 'page number': ['PageNumber', 'page number'],
  'strong emphasis': ['Strong', 'Strong'], emphasis: ['Emphasis', 'Emphasis'],
};
const ODLOMAK_SAMO = new Set(['Normal', 'BodyText', 'Title', 'Subtitle', 'Header', 'Footer', 'Caption', 'FootnoteText', 'EndnoteText', 'TOCHeading', 'ListParagraph', 'Quote']);

const defined = <T extends object>(o: T): T => {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
};
const bool = (v: string | undefined): boolean | undefined => (v === undefined ? undefined : v === 'true');

export function readTextProps(el: Element | undefined, fonts: Map<string, string>): TextProps {
  if (!el) return {};
  const a = (n: string) => attr(el, n);
  const face = a('style:font-name');
  const family = a('fo:font-family') ?? (face === undefined ? undefined : fonts.get(face) ?? face);
  const pt = twips(a('fo:font-size')), weight = a('fo:font-weight'), slant = a('fo:font-style');
  const through = a('style:text-line-through-style') ?? a('style:text-line-through-type');
  const under = a('style:text-underline-style'), color = a('fo:color'), bg = a('fo:background-color');
  const [pos, rel] = (a('style:text-position') ?? '').split(' ');
  const shift = pos === 'super' ? 1 : pos === 'sub' ? -1 : parseFloat(pos);
  const lang = a('fo:language'), country = a('fo:country');
  return defined<TextProps>({
    font: family?.split(',')[0].trim().replace(/^["']|["']$/g, '') || undefined,
    size: pt === undefined ? undefined : pt / 20,
    sizePct: percent(a('fo:font-size')),
    bold: weight === undefined ? undefined : weight === 'bold' || Number(weight) >= 600,
    italic: slant === undefined ? undefined : slant !== 'normal',
    caps: a('fo:text-transform') === undefined ? undefined : a('fo:text-transform') === 'uppercase',
    smallCaps: a('fo:font-variant') === undefined ? undefined : a('fo:font-variant') === 'small-caps',
    strike: through === undefined ? undefined : through === 'none' ? 'none' : a('style:text-line-through-type') === 'double' ? 'double' : 'single',
    underline: under === undefined ? undefined : under === 'none' ? 'none'
      : a('style:text-underline-type') === 'double' ? 'double'
        : ({ dotted: 'dotted', dash: 'dash', 'long-dash': 'dashLong', 'dot-dash': 'dotDash', 'dot-dot-dash': 'dotDotDash', wave: 'wave' } as Record<string, string>)[under]
          ?? (a('style:text-underline-width') === 'bold' ? 'thick' : 'single'),
    color: a('style:use-window-font-color') === 'true' ? 'auto' : color?.match(/^#([0-9a-f]{6})$/i)?.[1].toUpperCase(),
    bg: bg === undefined ? undefined : bg.match(/^#([0-9a-f]{6})$/i)?.[1].toUpperCase() ?? 'auto',
    hidden: a('text:display') === undefined ? undefined : a('text:display') === 'none',
    vert: Number.isNaN(shift) ? undefined : shift > 0 && rel !== '100%' ? 'superscript' : shift < 0 && rel !== '100%' ? 'subscript' : 'baseline',
    spacing: a('fo:letter-spacing') === 'normal' ? 0 : twips(a('fo:letter-spacing')),
    scale: percent(a('style:text-scale')),
    lang: lang && lang !== 'none' && lang !== 'zxx' ? lang + (country && country !== 'none' ? `-${country}` : '') : undefined,
    hyphenate: bool(a('fo:hyphenate')),
  });
}

/** `0.5pt solid #000000` -> atributi OOXML obruba; `none` se cuva da ponisti nasljedje. */
export function border(v: string | undefined): string | undefined {
  if (v === undefined) return undefined;
  const [w, kind, color] = v.trim().split(/\s+/);
  if (!kind || kind === 'none' || kind === 'hidden') return 'w:val="nil"';
  const val = ({ double: 'double', dotted: 'dotted', dashed: 'dashed' } as Record<string, string>)[kind] ?? 'single';
  return `w:val="${val}" w:sz="${Math.max(2, Math.round((twips(w) ?? 10) / 20 * 8))}" w:space="0" w:color="${/^#[0-9a-f]{6}$/i.test(color ?? '') ? color.slice(1).toUpperCase() : 'auto'}"`;
}
export function borders(a: (n: string) => string | undefined): Pick<ParaProps, 'borderTop' | 'borderBottom' | 'borderLeft' | 'borderRight'> {
  const all = a('fo:border');
  return defined({ borderTop: border(a('fo:border-top') ?? all), borderBottom: border(a('fo:border-bottom') ?? all), borderLeft: border(a('fo:border-left') ?? all), borderRight: border(a('fo:border-right') ?? all) });
}

export function readParaProps(el: Element | undefined): ParaProps {
  if (!el) return {};
  const a = (n: string) => attr(el, n);
  const all = twips(a('fo:margin')), lh = a('fo:line-height'), lhPct = percent(lh), least = twips(a('style:line-height-at-least')), lead = twips(a('style:line-spacing'));
  const align = a('fo:text-align'), page = a('style:page-number'), orphans = a('fo:orphans') ?? a('fo:widows'), tabs = child(el, 'style:tab-stops');
  const brk = (v: string | undefined): ParaProps['breakBefore'] => (v === undefined ? undefined : v === 'page' || v === 'column' ? v : v === 'even-page' || v === 'odd-page' ? 'page' : 'auto');
  return defined<ParaProps>({
    align: align === undefined ? undefined : ({ start: 'left', left: 'left', end: 'right', right: 'right', center: 'center', justify: 'both' } as Record<string, string>)[align],
    before: twips(a('fo:margin-top')) ?? all, after: twips(a('fo:margin-bottom')) ?? all,
    left: twips(a('fo:margin-left')) ?? all, right: twips(a('fo:margin-right')) ?? all, first: twips(a('fo:text-indent')),
    ...(lhPct !== undefined ? { line: Math.round(lhPct * 2.4), lineRule: 'auto' as const }
      : lh === 'normal' ? { line: 240, lineRule: 'auto' as const }
        : twips(lh) ? { line: twips(lh), lineRule: 'exact' as const }
          : least ? { line: least, lineRule: 'atLeast' as const }
            // Razmak izmedju redaka (leading) Word nema: priblizno, za slovo od 12 pt.
            : lead ? { line: 240 + Math.round(lead / 276 * 240), lineRule: 'auto' as const } : {}),
    keepNext: a('fo:keep-with-next') === undefined ? undefined : a('fo:keep-with-next') === 'always',
    keepLines: a('fo:keep-together') === undefined ? undefined : a('fo:keep-together') === 'always',
    widow: orphans === undefined ? undefined : Number(orphans) > 0,
    breakBefore: brk(a('fo:break-before')), breakAfter: brk(a('fo:break-after')),
    contextual: bool(a('style:contextual-spacing') ?? a('loext:contextual-spacing')),
    tabs: tabs && children(tabs, 'style:tab-stop').map((t) => {
      const lead1 = attr(t, 'style:leader-text') ?? '', styled = attr(t, 'style:leader-style');
      return {
        pos: twips(attr(t, 'style:position')) ?? 0,
        type: ({ center: 'center', right: 'right', char: 'decimal' } as Record<string, string>)[attr(t, 'style:type') ?? ''] ?? 'left',
        leader: styled === 'none' ? undefined : lead1.startsWith('.') || styled === 'dotted' ? 'dot' : lead1.startsWith('-') || styled === 'dash' ? 'hyphen' : lead1.startsWith('_') || styled === 'solid' ? 'underscore' : undefined,
      };
    }),
    bg: a('fo:background-color') === undefined ? undefined : a('fo:background-color')?.match(/^#([0-9a-f]{6})$/i)?.[1].toUpperCase() ?? 'auto',
    ...borders(a),
    pageStart: page !== undefined && /^\d+$/.test(page) ? Number(page) : undefined,
  });
}

/** Roditelj pa dijete; relativna velicina slova racuna se od roditelja. */
export function mergeText(base: TextProps, own: TextProps): TextProps {
  const out = { ...base, ...own };
  if (own.sizePct !== undefined && own.size === undefined) out.size = Math.round((base.size ?? 12) * own.sizePct / 50) / 2;
  delete out.sizePct;
  return out;
}

const on = (tag: string, v: boolean | undefined) => (v === undefined ? '' : v ? `<w:${tag}/>` : `<w:${tag} w:val="0"/>`);

/** Djeca `w:rPr` u poretku sheme. */
export function rPrInner(t: TextProps, rStyle?: string): string {
  const f = t.font && esc(t.font);
  return [
    rStyle ? `<w:rStyle w:val="${rStyle}"/>` : '',
    f ? `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>` : '',
    on('b', t.bold), on('bCs', t.bold), on('i', t.italic), on('iCs', t.italic), on('caps', t.caps), on('smallCaps', t.smallCaps),
    t.strike === undefined ? '' : t.strike === 'double' ? '<w:dstrike/>' : on('strike', t.strike === 'single'),
    on('vanish', t.hidden),
    t.color ? `<w:color w:val="${t.color}"/>` : '',
    t.spacing === undefined ? '' : `<w:spacing w:val="${t.spacing}"/>`,
    t.scale === undefined ? '' : `<w:w w:val="${Math.round(t.scale)}"/>`,
    t.size ? `<w:sz w:val="${Math.round(t.size * 2)}"/><w:szCs w:val="${Math.round(t.size * 2)}"/>` : '',
    t.underline ? `<w:u w:val="${t.underline}"/>` : '',
    t.bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${t.bg}"/>` : '',
    t.vert ? `<w:vertAlign w:val="${t.vert}"/>` : '',
    t.lang ? `<w:lang w:val="${esc(t.lang)}"/>` : '',
  ].join('');
}

export interface PPrExtra { style?: string; num?: { id: number; level: number }; parentTabs?: Tab[]; tabShift?: number }

/** Djeca `w:pPr` u poretku sheme (bez `w:rPr` i `w:sectPr`). */
export function pPrInner(p: ParaProps, x: PPrExtra = {}): string {
  const attrs = (pairs: [string, number | string | undefined][]) => pairs.filter(([, v]) => v !== undefined).map(([k, v]) => ` w:${k}="${v}"`).join('');
  const spacing = attrs([['before', p.before], ['after', p.after], ['line', p.line], ['lineRule', p.line === undefined ? undefined : p.lineRule]]);
  const ind = attrs([['left', p.left], ['right', p.right], p.first !== undefined && p.first < 0 ? ['hanging', -p.first] : ['firstLine', p.first]]);
  const edges = ([['top', p.borderTop], ['left', p.borderLeft], ['bottom', p.borderBottom], ['right', p.borderRight]] as const).filter(([, b]) => b).map(([k, b]) => `<w:${k} ${b}/>`).join('');
  const shift = x.tabShift ?? 0;
  const own = p.tabs?.map((t) => ({ ...t, pos: t.pos + shift }));
  const cleared = own ? (x.parentTabs ?? []).filter((t) => !own.some((o) => o.pos === t.pos)) : [];
  const tabs = [...cleared.map((t) => ({ ...t, type: 'clear', leader: undefined })), ...(own ?? [])].sort((l, r) => l.pos - r.pos)
    .map((t) => `<w:tab w:val="${t.type}"${t.leader ? ` w:leader="${t.leader}"` : ''} w:pos="${t.pos}"/>`).join('');
  return [
    x.style ? `<w:pStyle w:val="${x.style}"/>` : '',
    on('keepNext', p.keepNext), on('keepLines', p.keepLines), p.breakBefore ? on('pageBreakBefore', p.breakBefore === 'page') : '', on('widowControl', p.widow),
    x.num ? `<w:numPr><w:ilvl w:val="${x.num.level}"/><w:numId w:val="${x.num.id}"/></w:numPr>` : '',
    edges ? `<w:pBdr>${edges}</w:pBdr>` : '',
    p.bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${p.bg}"/>` : '',
    tabs ? `<w:tabs>${tabs}</w:tabs>` : '',
    spacing ? `<w:spacing${spacing}/>` : '', ind ? `<w:ind${ind}/>` : '',
    on('contextualSpacing', p.contextual), p.align ? `<w:jc w:val="${p.align}"/>` : '',
    p.outline === undefined ? '' : `<w:outlineLvl w:val="${p.outline}"/>`,
  ].join('');
}

/** Izbaci iz izravnog oblikovanja vrijednosti koje stil vec daje. */
export function without<T extends object>(own: T, base: T): T {
  const out = { ...own };
  for (const k of Object.keys(out) as (keyof T)[]) if (JSON.stringify(out[k]) === JSON.stringify(base[k])) delete out[k];
  return out;
}

export class Styles {
  readonly fonts = new Map<string, string>();
  private readonly map = new Map<string, OdfStyle>();
  readonly defaults: { t: TextProps; p: ParaProps; tabDistance?: number } = { t: {}, p: {} };
  private readonly cache = new Map<OdfStyle, { t: TextProps; p: ParaProps }>();
  /** Polozaj tabulatora u ODF-u je od uvlake, osim kad postavka dokumenta kaze drugacije. */
  tabsFromIndent = true;

  constructor(roots: (Element | null)[]) {
    for (const root of roots) for (const f of children(child(root, 'office:font-face-decls'), 'style:font-face')) {
      const name = attr(f, 'style:name'), family = attr(f, 'svg:font-family');
      if (name && family) this.fonts.set(name, family.replace(/^["']|["']$/g, ''));
    }
    for (const [i, root] of roots.entries()) for (const tag of ['office:styles', 'office:automatic-styles']) for (const el of children(child(root, tag))) {
      const family = attr(el, 'style:family') ?? '', props = child(el, 'style:text-properties'), paraEl = child(el, 'style:paragraph-properties');
      if (el.nodeName === 'style:default-style' && family === 'paragraph') {
        this.defaults.t = readTextProps(props, this.fonts);
        this.defaults.p = readParaProps(paraEl);
        this.defaults.tabDistance = twips(attr(paraEl, 'style:tab-stop-distance'));
      }
      const name = attr(el, 'style:name');
      if (el.nodeName !== 'style:style' || !name) continue;
      const level = Number(attr(el, 'style:default-outline-level')), auto = tag === 'office:automatic-styles';
      const p = readParaProps(paraEl), master = attr(el, 'style:master-page-name'), listStyle = attr(el, 'style:list-style-name');
      if (level >= 1 && level <= 9) p.outline = level - 1;
      if (master !== undefined) p.master = master;
      if (listStyle !== undefined) p.listStyle = listStyle;
      // Automatski stilovi sadrzaja i zaglavlja su odvojeni prostori imena (oba smiju imati `P1`).
      this.map.set(auto ? `${i}/${family}/${name}` : `${family}/${name}`, { name, family, parent: attr(el, 'style:parent-style-name'), auto, el, t: readTextProps(props, this.fonts), p });
    }
    this.nameStyles();
  }

  private nameStyles(): void {
    const used = new Set<string>(['DefaultParagraphFont']);
    for (const s of this.map.values()) {
      if (s.auto || (s.family !== 'paragraph' && s.family !== 'text')) continue;
      const shown = (attr(s.el, 'style:display-name') ?? s.name).replace(/_([0-9a-f]{2,4})_/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))).trim();
      const key = shown.toLowerCase(), m = key.match(/^(heading|contents|toc) ?([1-9])$/);
      let [id, name] = m && s.family === 'paragraph' ? (m[1] === 'heading' ? [`Heading${m[2]}`, `heading ${m[2]}`] : [`TOC${m[2]}`, `toc ${m[2]}`])
        : Object.hasOwn(UGRADJENI, key) ? UGRADJENI[key] : ['', shown];
      // Ugradjeni stil je ili odlomka ili teksta: `Footnote` obitelji text ne smije zauzeti FootnoteText.
      if (id && !m && ODLOMAK_SAMO.has(id) !== (s.family === 'paragraph')) [id, name] = ['', shown];
      id ||= shown.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').slice(0, 40) || 'Stil';
      const base = id;
      for (let n = 2; used.has(id); n++) { id = `${base}${n}`; name = `${shown} ${n}`; }
      used.add(id);
      s.id = id;
      s.wordName = name;
    }
  }

  /** `scope`: 0 za styles.xml (zaglavlja), 1 za content.xml. */
  get(family: string, name: string | undefined, scope: number): OdfStyle | undefined {
    return name === undefined ? undefined : this.map.get(`${scope}/${family}/${name}`) ?? this.map.get(`${family}/${name}`);
  }
  all(): OdfStyle[] { return [...this.map.values()]; }
  parentOf(s: OdfStyle): OdfStyle | undefined { return s.parent === undefined ? undefined : this.map.get(`${s.family}/${s.parent}`); }
  /** Zajednicki stil koji nosi `w:pStyle` ili `w:rStyle`. */
  common(s: OdfStyle | undefined): OdfStyle | undefined {
    for (let n = 0; s && s.auto && n < 50; n++) s = this.parentOf(s);
    return s;
  }
  /** Cijeli lanac nasljedjivanja; odlomci krecu od zadanog stila. */
  resolve(s: OdfStyle | undefined, depth = 0): { t: TextProps; p: ParaProps } {
    if (!s || depth > 50) return { t: this.defaults.t, p: this.defaults.p };
    const hit = this.cache.get(s);
    if (hit) return hit;
    const parent = this.parentOf(s);
    const base = parent ? this.resolve(parent, depth + 1) : s.family === 'paragraph' ? this.defaults : { t: {}, p: {} };
    const out = { t: mergeText(base.t, s.t), p: { ...base.p, ...s.p } };
    this.cache.set(s, out);
    return out;
  }
  /** Svojstva odredjenog elementa (npr. `style:graphic-properties`) kroz lanac nasljedjivanja. */
  prop(s: OdfStyle | undefined, tag: string, name: string): string | undefined {
    for (let n = 0; s && n < 50; n++) {
      const v = attr(child(s.el, tag), name);
      if (v !== undefined) return v;
      s = this.parentOf(s);
    }
    return undefined;
  }

  /** `numFor` vraca numeraciju naslova vezanu uz stil. */
  xml(numFor: (s: OdfStyle) => PPrExtra['num']): string {
    const out: string[] = [];
    const ids = new Set<string>();
    for (const s of this.map.values()) {
      if (!s.id) continue;
      ids.add(s.id);
      const parent = this.parentOf(s), base = parent ? this.resolve(parent) : s.family === 'paragraph' ? this.defaults : { t: {}, p: {} as ParaProps };
      const t = { ...s.t };
      if (t.sizePct !== undefined && t.size === undefined) t.size = this.resolve(s).t.size;
      const next = this.map.get(`paragraph/${attr(s.el, 'style:next-style-name')}`), para = s.family === 'paragraph';
      const eff = this.resolve(s).p;
      const pPr = para ? pPrInner(s.p, { num: numFor(s), parentTabs: base.p.tabs, tabShift: this.tabsFromIndent ? eff.left : 0 }) : '', rPr = rPrInner(t);
      out.push(`<w:style w:type="${para ? 'paragraph' : 'character'}"${s.id === 'Normal' ? ' w:default="1"' : ''} w:styleId="${s.id}"><w:name w:val="${esc(s.wordName ?? s.id)}"/>`
        + `${parent?.id ? `<w:basedOn w:val="${parent.id}"/>` : ''}${para && next?.id ? `<w:next w:val="${next.id}"/>` : ''}<w:qFormat/>`
        + `${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}</w:style>`);
    }
    if (!ids.has('Normal')) out.unshift('<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>');
    if (!ids.has('FootnoteReference')) out.push('<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>');
    if (!ids.has('EndnoteReference')) out.push('<w:style w:type="character" w:styleId="EndnoteReference"><w:name w:val="endnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>');
    out.push('<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/></w:style>');
    // Word bez zapisa ukljucuje zastitu usamljenih redaka, ODF je bez zapisa nema.
    return `<w:docDefaults><w:rPrDefault><w:rPr>${rPrInner(this.defaults.t)}</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>${pPrInner({ widow: false, ...this.defaults.p })}</w:pPr></w:pPrDefault></w:docDefaults>${out.join('')}`;
  }
}
