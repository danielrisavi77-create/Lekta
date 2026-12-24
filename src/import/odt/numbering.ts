/** Popisi i numeriranje naslova: `text:list-style` i `text:outline-style` -> `numbering.xml`. */
import { attr, child, children, esc, twips } from './reader.ts';
import { rPrInner, type Styles } from './styles.ts';

export const NUM_FORMAT: Record<string, string> = { 1: 'decimal', i: 'lowerRoman', I: 'upperRoman', a: 'lowerLetter', A: 'upperLetter', '': 'none' };
export const numFormat = (v: string | undefined): string => (v === undefined ? 'decimal' : NUM_FORMAT[v] ?? (/^0+1/.test(v) ? 'decimalZero' : 'decimal'));

export interface ListLevel { left: number; first: number; numbered: boolean }
interface ListStyle { abstractId: number; levels: Map<number, { el: Element; info: ListLevel }> }
const OUTLINE = '\u0000outline';

export class Numbering {
  private readonly lists = new Map<string, ListStyle>();
  private readonly nums: string[] = [];
  private outlineNum: number | undefined;
  /** Razina naslova -> stil; Word razinu iz stila cita samo preko `w:lvl/w:pStyle`. */
  readonly linked = new Map<number, string>();
  private readonly styles: Styles;

  constructor(roots: (Element | null)[], styles: Styles) {
    this.styles = styles;
    for (const root of roots) for (const box of ['office:styles', 'office:automatic-styles']) for (const el of children(child(root, box))) {
      const name = el.nodeName === 'text:outline-style' ? OUTLINE : el.nodeName === 'text:list-style' ? attr(el, 'style:name') : undefined;
      if (name === undefined) continue;
      const levels: ListStyle['levels'] = new Map();
      for (const l of children(el)) {
        const n = Number(attr(l, 'text:level')) - 1;
        if (n < 0 || n > 8 || Number.isNaN(n)) continue;
        const props = child(l, 'style:list-level-properties'), label = child(props, 'style:list-level-label-alignment');
        const width = twips(attr(props, 'text:min-label-width')) ?? 0;
        levels.set(n, {
          el: l,
          info: {
            left: label ? twips(attr(label, 'fo:margin-left')) ?? 0 : (twips(attr(props, 'text:space-before')) ?? 0) + width,
            first: label ? twips(attr(label, 'fo:text-indent')) ?? 0 : -width,
            numbered: l.nodeName !== 'text:list-level-style-number' && l.nodeName !== 'text:outline-level-style' ? true : !!attr(l, 'style:num-format') || !!attr(l, 'style:num-prefix') || !!attr(l, 'style:num-suffix'),
          },
        });
      }
      this.lists.set(name, { abstractId: this.lists.size, levels });
    }
  }

  has(style: string | undefined): style is string { return style !== undefined && this.lists.has(style); }
  level(style: string | undefined, level: number): ListLevel | undefined { return style === undefined ? undefined : this.lists.get(style)?.levels.get(level)?.info; }

  /** Nova instanca popisa; `start` je izricit pocetak na jednoj razini, inace sve razine krecu od zadanog. */
  newNum(style: string, start?: { level: number; value: number }): number {
    const list = this.lists.get(style);
    if (!list) return 0;
    const from = (n: number) => Number(attr(list.levels.get(n)?.el, 'text:start-value') ?? 1);
    const overrides = start ? [[start.level, start.value]] : [...list.levels.keys()].sort((a, b) => a - b).map((n) => [n, from(n)]);
    this.nums.push(`<w:num w:numId="${this.nums.length + 1}"><w:abstractNumId w:val="${list.abstractId}"/>${overrides.map(([n, v]) => `<w:lvlOverride w:ilvl="${n}"><w:startOverride w:val="${v}"/></w:lvlOverride>`).join('')}</w:num>`);
    return this.nums.length;
  }

  /** Numeracija naslova na razini (0 do 8), ili `undefined` kad razina nema broj. */
  outline(level: number): { id: number; level: number } | undefined {
    const list = this.lists.get(OUTLINE);
    if (!attr(list?.levels.get(level)?.el, 'style:num-format')) return undefined;
    if (this.outlineNum === undefined) {
      this.nums.push(`<w:num w:numId="${this.nums.length + 1}"><w:abstractNumId w:val="${list?.abstractId}"/></w:num>`);
      this.outlineNum = this.nums.length;
    }
    return { id: this.outlineNum, level };
  }

  private levelXml(list: ListStyle, n: number): string {
    const found = list.levels.get(n);
    if (!found) return `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="none"/><w:suff w:val="nothing"/><w:lvlText w:val=""/><w:lvlJc w:val="left"/></w:lvl>`;
    const { el, info } = found, a = (k: string) => attr(el, k);
    const label = child(child(el, 'style:list-level-properties'), 'style:list-level-label-alignment');
    const ordered = el.nodeName === 'text:list-level-style-number' || el.nodeName === 'text:outline-level-style';
    const span = this.styles.get('text', a('text:style-name'), 0), own = child(el, 'style:text-properties');
    const face = attr(own, 'fo:font-family') ?? this.styles.fonts.get(attr(own, 'style:font-name') ?? '') ?? attr(own, 'style:font-name');
    const font = face?.replace(/^["']|["']$/g, '').split(';')[0];
    let text: string;
    if (ordered) {
      const custom = a('loext:num-list-format');
      if (custom !== undefined) text = custom.replace(/%(\d+)%/g, '%$1');
      else {
        const shown = Math.max(1, Number(a('text:display-levels') ?? 1)), parts: string[] = [];
        for (let k = Math.max(0, n + 1 - shown); k <= n; k++) if (attr(list.levels.get(k)?.el, 'style:num-format')) parts.push(`%${k + 1}`);
        text = `${a('style:num-prefix') ?? ''}${parts.join('.')}${a('style:num-suffix') ?? ''}`;
      }
    } else text = a('text:bullet-char') || '\u2022';
    const suff = ({ space: 'space', nothing: 'nothing' } as Record<string, string>)[attr(label, 'text:label-followed-by') ?? ''], tab = twips(attr(label, 'text:list-tab-stop-position'));
    const t = { ...(span ? this.styles.resolve(span).t : {}), ...(!ordered && font && !/^(?:OpenSymbol|StarSymbol)$/i.test(font) ? { font } : {}) };
    const rPr = rPrInner(t);
    return `<w:lvl w:ilvl="${n}"><w:start w:val="${a('text:start-value') ?? 1}"/><w:numFmt w:val="${ordered ? numFormat(a('style:num-format') ?? '') : 'bullet'}"/>`
      + `${list === this.lists.get(OUTLINE) && this.linked.has(n) ? `<w:pStyle w:val="${this.linked.get(n)}"/>` : ''}${suff ? `<w:suff w:val="${suff}"/>` : ''}<w:lvlText w:val="${esc(text)}"/><w:lvlJc w:val="left"/>`
      + `<w:pPr>${tab === undefined ? '' : `<w:tabs><w:tab w:val="num" w:pos="${tab}"/></w:tabs>`}<w:ind w:left="${info.left}" ${info.first < 0 ? `w:hanging="${-info.first}"` : `w:firstLine="${info.first}"`}/></w:pPr>`
      + `${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}</w:lvl>`;
  }

  /** Prazan niz kad dokument nema nijedan popis u uporabi. */
  xml(): string {
    if (!this.nums.length) return '';
    const abstract = [...this.lists.values()].map((l) => `<w:abstractNum w:abstractNumId="${l.abstractId}"><w:multiLevelType w:val="multilevel"/>${Array.from({ length: 9 }, (_, n) => this.levelXml(l, n)).join('')}</w:abstractNum>`);
    return abstract.join('') + this.nums.join('');
  }
}
