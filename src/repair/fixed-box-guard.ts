/**
 * Zastita okvira fiksne velicine od promjena stila Normal, docDefaults i stila tijela.
 *
 * Zasto postoji, izmjereno 2026-12-09 (audit placenog popravka): `line-spacing-fixer` je stilu
 * Normal upisao prored 1,5, a odlomci naslovnice u tekstualnim okvirima (`w:txbxContent`) taj
 * prored nasljedjuju. Okvir ima fiksnu velicinu, pa se tekst prelio i odrezao: u LibreOffice PDF-u
 * `vub-tehnicki-upute-zavrsni` je ostao bez oko 80 rijeci. Isto vrijedi za okvire `w:framePr`
 * s `w:hRule="exact"`. Duboko ciscenje (`run-level.ts`) takve odlomke vec preskace; problem je
 * GLOBALNA promjena stila, koju odlomak okvira nasljedjuje bez ikakve izravne izmjene.
 *
 * Stil se ne smije razdvojiti po odlomku, pa je zastita suprotna: svaki odlomak okvira kojemu bi
 * promjena stila promijenila DJELOTVORNU vrijednost dobiva izravnu vrijednost jednaku ZATECENOJ.
 * Vidljivi tekst ostaje isti (src/repair/CLAUDE.md); mijenja se samo izravno oblikovanje odlomka
 * i runova koje cuva izgled koji je okvir imao prije popravka. Atribut koji je odlomak vec sam
 * zapisao nije pod utjecajem stila i ne dira se.
 *
 * Granice (svjesno): numerirani odlomci (`w:numPr`) i tablicni stilovi imaju vlastitu razinu u
 * hijerarhiji svojstava koju ovaj modul ne modelira, pa se njihova svojstva odlomka ne zamrzavaju.
 */
import { HEADING_STYLE_NAME_RE } from './heading-case.ts';
import { insertChildInSchemaOrder } from './ooxml-child-order.ts';
import { floatingLayoutRanges, insideFloatingLayout } from './floating-layout-zone.ts';

const ATTRS = String.raw`(?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*`;
const TOKEN_RE_SRC = String.raw`<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w:.-]*)(${ATTRS})\s*(\/?)>`;

interface Node { name: string; start: number; openEnd: number; end: number; selfClosing: boolean; children: Node[]; parent: Node | null }

/** Minimalno stablo elemenata (samo pozicije), dovoljno za izravnu djecu i pretke. */
function parseTree(xml: string): Node {
  const root: Node = { name: '#root', start: 0, openEnd: 0, end: xml.length, selfClosing: false, children: [], parent: null };
  const stack: Node[] = [root];
  const re = new RegExp(TOKEN_RE_SRC, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const name = m[2];
    if (!name) continue;
    const top = stack[stack.length - 1];
    if (m[1] === '/') {
      if (top !== root && top.name === name) { top.end = m.index + m[0].length; stack.pop(); }
      continue;
    }
    const node: Node = { name, start: m.index, openEnd: m.index + m[0].length, end: m.index + m[0].length, selfClosing: m[4] === '/', children: [], parent: top };
    top.children.push(node);
    if (!node.selfClosing) stack.push(node);
  }
  return root;
}

function walk(node: Node, visit: (n: Node) => void): void {
  for (const child of node.children) { visit(child); walk(child, visit); }
}

function child(node: Node | undefined, name: string): Node | undefined {
  return node?.children.find((c) => c.name === name);
}

function attr(xml: string, node: Node | undefined, name: string): string | null {
  if (!node) return null;
  const open = xml.slice(node.start, node.openEnd);
  const m = new RegExp(`\\s${name.replace(':', '\\:')}\\s*=\\s*"([^"]*)"`).exec(open);
  return m ? m[1] : null;
}

// --- Stilovi ---------------------------------------------------------------------------------

interface StyleIndex { xml: string; byId: Map<string, Node>; defaultParagraphId: string | null; docDefaultPPr?: Node; docDefaultRPr?: Node }

function indexStyles(stylesXml: string): StyleIndex {
  const tree = parseTree(stylesXml);
  const byId = new Map<string, Node>();
  let defaultParagraphId: string | null = null;
  let docDefaultPPr: Node | undefined;
  let docDefaultRPr: Node | undefined;
  walk(tree, (n) => {
    if (n.name === 'w:style') {
      const id = attr(stylesXml, n, 'w:styleId');
      if (id !== null) byId.set(id, n);
      if (attr(stylesXml, n, 'w:type') === 'paragraph' && /^(?:1|true|on)$/.test(attr(stylesXml, n, 'w:default') ?? '')) defaultParagraphId = id;
    }
    if (n.name === 'w:docDefaults') {
      docDefaultPPr = child(child(n, 'w:pPrDefault'), 'w:pPr');
      docDefaultRPr = child(child(n, 'w:rPrDefault'), 'w:rPr');
    }
  });
  return { xml: stylesXml, byId, defaultParagraphId: defaultParagraphId ?? (byId.has('Normal') ? 'Normal' : null), docDefaultPPr, docDefaultRPr };
}

/** Lanac stila preko `w:basedOn` (najblizi prvi), s granicom protiv ciklusa. */
function styleChain(index: StyleIndex, styleId: string | null): Node[] {
  const out: Node[] = [];
  const seen = new Set<string>();
  let id = styleId;
  while (id && !seen.has(id) && seen.size < 16) {
    seen.add(id);
    const style = index.byId.get(id);
    if (!style) break;
    out.push(style);
    id = attr(index.xml, child(style, 'w:basedOn'), 'w:val');
  }
  return out;
}

// --- Svojstva koja se zamrzavaju --------------------------------------------------------------

/** Svojstvo odlomka: element u `w:pPr` i atributi koji se razrjesavaju ZAJEDNO. */
interface ParaProp { element: string; attrs: readonly string[]; fallback: readonly string[] }
const ALIGNMENT: ParaProp = { element: 'w:jc', attrs: ['w:val'], fallback: ['left'] };
/** `w:line` i `w:lineRule` idu zajedno: pravilo bez vrijednosti nema smisla. Zadano je jednostruko. */
const PARA_PROPS: readonly ParaProp[] = [
  { element: 'w:spacing', attrs: ['w:line', 'w:lineRule'], fallback: ['240', 'auto'] },
  { element: 'w:spacing', attrs: ['w:before'], fallback: ['0'] },
  { element: 'w:spacing', attrs: ['w:after'], fallback: ['0'] },
  ALIGNMENT,
];

/** Svojstvo runa. Font: prvi atribut je tema, koja na istoj razini ima prednost pred imenom. */
interface RunProp { element: string; attrs: readonly string[]; fallback: string }
const RUN_PROPS: readonly RunProp[] = [
  { element: 'w:sz', attrs: ['w:val'], fallback: '20' },
  { element: 'w:szCs', attrs: ['w:val'], fallback: '20' },
  { element: 'w:rFonts', attrs: ['w:asciiTheme', 'w:ascii'], fallback: 'Times New Roman' },
  { element: 'w:rFonts', attrs: ['w:hAnsiTheme', 'w:hAnsi'], fallback: 'Times New Roman' },
];

/** Vrijednost svojstva odlomka na jednoj razini (`w:pPr` cvor), ili null. */
function readPara(xml: string, pPr: Node | undefined, prop: ParaProp): string[] | null {
  const el = child(pPr, prop.element);
  const first = attr(xml, el, prop.attrs[0]);
  if (first === null) return null;
  return prop.attrs.map((a, i) => (i === 0 ? first : attr(xml, el, a) ?? (a === 'w:lineRule' ? 'auto' : '')));
}

/** Vrijednost svojstva runa na jednoj razini (`w:rPr` cvor) kao jedan niz, ili null. */
function readRun(xml: string, rPr: Node | undefined, prop: RunProp): { attr: string; value: string } | null {
  const el = child(rPr, prop.element);
  for (const a of prop.attrs) {
    const v = attr(xml, el, a);
    if (v !== null) return { attr: a, value: v };
  }
  return null;
}

/** Podebljano i kurziv su prekidaci: element bez `w:val` znaci ukljuceno. Vrijedi najblizi zapis u lancu. */
const TOGGLES = ['w:b', 'w:i'] as const;
function readToggle(xml: string, rPr: Node | undefined, name: string): boolean | null {
  const el = child(rPr, name);
  return el ? !/^(?:0|false|off)$/.test(attr(xml, el, 'w:val') ?? '1') : null;
}

function resolveToggle(index: StyleIndex, runStyleId: string | null, paraStyleId: string | null, name: string): boolean {
  for (const s of [...styleChain(index, runStyleId), ...styleChain(index, paraStyleId)]) {
    const v = readToggle(index.xml, styleOwnRPr(s), name);
    if (v !== null) return v;
  }
  return readToggle(index.xml, index.docDefaultRPr, name) ?? false;
}

function styleOwnPPr(style: Node): Node | undefined { return child(style, 'w:pPr'); }
function styleOwnRPr(style: Node): Node | undefined { return child(style, 'w:rPr'); }

function resolvePara(index: StyleIndex, styleId: string | null, prop: ParaProp): string[] | null {
  for (const s of styleChain(index, styleId)) {
    const v = readPara(index.xml, styleOwnPPr(s), prop);
    if (v) return v;
  }
  return readPara(index.xml, index.docDefaultPPr, prop);
}

/**
 * DAN-1621. Naslovi često nasljeđuju poravnanje iz stila Normal ili preko međustila.
 * Sačuvaj upravo staru vrijednost samo ondje gdje ju je poravnanje tijela promijenilo.
 * Položaji se odnose na izmijenjeni styles.xml, redom kojim se stilovi pojavljuju.
 */
export function inheritedHeadingAlignments(original: string, aligned: string) {
  const before = indexStyles(original);
  const after = indexStyles(aligned);
  const changes: Array<{ id: string; start: number; end: number; value: string }> = [];
  for (const [id, style] of after.byId) {
    if (attr(aligned, style, 'w:type') !== 'paragraph' || !child(style, 'w:basedOn')) continue;
    const pPr = styleOwnPPr(style);
    if (child(pPr, 'w:jc')) continue;
    const name = attr(aligned, child(style, 'w:name'), 'w:val') ?? '';
    const outline = attr(aligned, child(pPr, 'w:outlineLvl'), 'w:val') ?? '';
    if (!HEADING_STYLE_NAME_RE.test(id) && !HEADING_STYLE_NAME_RE.test(name) && !/^[0-8]$/.test(outline)) continue;
    const value = resolvePara(before, id, ALIGNMENT)?.[0] ?? ALIGNMENT.fallback[0];
    const current = resolvePara(after, id, ALIGNMENT)?.[0] ?? ALIGNMENT.fallback[0];
    if (current !== value) changes.push({ id, start: style.start, end: style.end, value });
  }
  return changes.sort((a, b) => a.start - b.start);
}

/** Djelotvorno poravnanje stila odlomka (`null` kad ga nijedna razina ne zapisuje). */
export function styleAlignmentResolver(stylesXml: string): (styleId: string | null) => string | null {
  const index = indexStyles(stylesXml);
  return (styleId) => resolvePara(index, styleId ?? index.defaultParagraphId, ALIGNMENT)?.[0] ?? null;
}

/** Ostala svojstva stila o kojima ovisi granica naslovnice; `null` kad ih nijedna razina ne zapisuje. */
export interface StyleFrontFlags { pageBreakBefore: boolean | null; numbered: boolean | null; level: number | null }
export function styleFrontResolver(stylesXml: string): (styleId: string | null) => StyleFrontFlags {
  const index = indexStyles(stylesXml);
  const cache = new Map<string | null, StyleFrontFlags>();
  return (styleId) => {
    const id = styleId ?? index.defaultParagraphId;
    const known = cache.get(id);
    if (known) return known;
    const chain = styleChain(index, id);
    const layers = [...chain.map(styleOwnPPr), index.docDefaultPPr];
    const nearest = (name: string) => child(layers.find((pPr) => child(pPr, name)), name);
    const num = layers.map((pPr) => child(child(pPr, 'w:numPr'), 'w:numId')).find((node) => node && attr(index.xml, node, 'w:val'));
    const named = (attr(index.xml, child(chain[0], 'w:name'), 'w:val') ?? id ?? '').match(/(?:heading|naslov)\s*([1-9])(?![0-9])/i);
    // Kao analiza (`parseStyles`): razina se cita iz samog stila i zadanih svojstava, ne kroz `w:basedOn`.
    const outline = attr(index.xml, child(chain[0] && styleOwnPPr(chain[0]), 'w:outlineLvl') ?? child(index.docDefaultPPr, 'w:outlineLvl'), 'w:val');
    const flags: StyleFrontFlags = {
      pageBreakBefore: nearest('w:pageBreakBefore') ? readToggle(index.xml, layers.find((pPr) => child(pPr, 'w:pageBreakBefore')), 'w:pageBreakBefore') : null,
      numbered: num ? attr(index.xml, num, 'w:val') !== '0' : null,
      level: named ? Number(named[1]) : outline !== null && /^[0-8]$/.test(outline) ? Number(outline) + 1 : null,
    };
    cache.set(id, flags);
    return flags;
  };
}

function resolveRun(index: StyleIndex, runStyleId: string | null, paraStyleId: string | null, prop: RunProp): { attr: string; value: string } | null {
  for (const s of [...styleChain(index, runStyleId), ...styleChain(index, paraStyleId)]) {
    const v = readRun(index.xml, styleOwnRPr(s), prop);
    if (v) return v;
  }
  return readRun(index.xml, index.docDefaultRPr, prop);
}

// --- Okviri fiksne velicine -------------------------------------------------------------------

function isFixedFrame(xml: string, p: Node): boolean {
  const framePr = child(child(p, 'w:pPr'), 'w:framePr');
  return !!framePr && attr(xml, framePr, 'w:hRule') === 'exact';
}

function insideTextBox(p: Node): boolean {
  for (let a = p.parent; a; a = a.parent) if (a.name === 'w:txbxContent') return true;
  return false;
}

function ownerParagraph(n: Node): Node | null {
  for (let a = n.parent; a; a = a.parent) if (a.name === 'w:p') return a;
  return null;
}

/**
 * Odlomci okvira: najdublji `w:p` (bez ugnijezdenog odlomka) u `w:txbxContent` ili u fiksnom
 * `w:framePr`, te odlomci tijela u zoni plutajucih okvira (`floating-layout-zone.ts`): o njihovoj
 * visini ovisi gdje okvir vezan uz odlomak pada na stranici. Sidro s ugnijezdenim odlomcima
 * (okvir u `w:txbxContent`) zamrzava samo vlastiti `w:pPr` (`ownOnly`), jer odlomke okvira
 * zamrzava vec prva grana.
 */
function fixedBoxParagraphs(xml: string, tree: Node): Array<{ p: Node; ownOnly: boolean }> {
  const out: Array<{ p: Node; ownOnly: boolean }> = [];
  const floating = floatingLayoutRanges(xml);
  walk(tree, (n) => {
    if (n.name !== 'w:p' || n.selfClosing) return;
    let nested = false;
    walk(n, (d) => { if (d.name === 'w:p') nested = true; });
    if (insideFloatingLayout(n.start, floating)) out.push({ p: n, ownOnly: nested });
    else if (!nested && (insideTextBox(n) || isFixedFrame(xml, n))) out.push({ p: n, ownOnly: false });
  });
  return out;
}

// --- Pisanje ------------------------------------------------------------------------------------

interface Edit { at: number; remove: number; insert: string }
type Values = Map<string, Array<[string, string]>>;

function setAttrs(tag: string, pairs: Array<[string, string]>): string {
  let out = tag;
  for (const [k, v] of pairs) {
    const re = new RegExp(`(\\s${k.replace(':', '\\:')}\\s*=\\s*")[^"]*(")`);
    out = re.test(out) ? out.replace(re, (_m, open: string, close: string) => `${open}${v}${close}`) : out.replace(/\s*(\/?)>$/, (_m, slash: string) => ` ${k}="${v}"${slash}>`);
  }
  return out;
}

/**
 * Upisi vrijednosti u samostalan kontejner (`<w:pPr>...</w:pPr>`, `<w:rPr/>` i sl.). Postojeci
 * element dobiva atribute u otvarajucem tagu; element koji ne postoji ide na mjesto iz sheme.
 */
function patchContainer(containerXml: string, local: 'pPr' | 'rPr', values: Values): string {
  const container = parseTree(containerXml).children[0];
  if (!container) return containerXml;
  let out = containerXml;
  const present = [...values.keys()].map((name) => ({ name, node: child(container, name) })).filter((e) => e.node);
  present.sort((a, b) => b.node!.start - a.node!.start);
  for (const { name, node } of present) {
    const open = containerXml.slice(node!.start, node!.openEnd);
    out = out.slice(0, node!.start) + setAttrs(open, values.get(name)!) + out.slice(node!.openEnd);
  }
  for (const [name, pairs] of values) {
    if (child(container, name)) continue;
    const element = `<${name}${pairs.map(([k, v]) => ` ${k}="${v}"`).join('')}/>`;
    out = insertChildInSchemaOrder(out, local, element, name.slice(2)) ?? out;
  }
  return out;
}

function addValue(map: Values, element: string, pairs: Array<[string, string]>): void {
  map.set(element, [...(map.get(element) ?? []), ...pairs]);
}

export interface FixedBoxFreezeResult {
  xml: string;
  /** Odlomci okvira kojima je zatecena vrijednost upisana izravno. */
  frozenParagraphs: number;
}

/** Dodatni zasticeni odlomci po pocetku u `documentXml`: cijeli izgled ili samo poravnanje. */
export interface ProtectedParagraphs { full: ReadonlySet<number>; alignment: ReadonlySet<number> }

/**
 * Zamrzni djelotvorna svojstva odlomaka okvira fiksne velicine koja bi promjena `stylesBefore`
 * u `stylesAfter` promijenila. Bez promjene stilova ili bez okvira vraca ISTI niz.
 */
export function freezeFixedBoxParagraphs(documentXml: string, stylesBefore: string, stylesAfter: string, extra?: ProtectedParagraphs): FixedBoxFreezeResult {
  if (stylesBefore === stylesAfter) return { xml: documentXml, frozenParagraphs: 0 };
  if (!extra?.full.size && !extra?.alignment.size && !/<w:txbxContent\b|<w:framePr\b|<wp:anchor\b|position\s*:\s*absolute/i.test(documentXml)) return { xml: documentXml, frozenParagraphs: 0 };
  const tree = parseTree(documentXml);
  // Bez `extra` stite se okviri; s njim SAMO navedeni odlomci (popravak naslova okvire inace ne stiti).
  const paragraphs: Array<{ p: Node; ownOnly: boolean; alignOnly?: boolean; toggles?: boolean }> = extra ? [] : fixedBoxParagraphs(documentXml, tree);
  if (extra) walk(tree, (n) => {
    if (n.name !== 'w:p' || n.selfClosing) return;
    const full = extra.full.has(n.start);
    if (full || extra.alignment.has(n.start)) paragraphs.push({ p: n, ownOnly: !full, alignOnly: !full, toggles: full });
  });
  if (!paragraphs.length) return { xml: documentXml, frozenParagraphs: 0 };
  const before = indexStyles(stylesBefore);
  const after = indexStyles(stylesAfter);
  const edits: Edit[] = [];
  let frozen = 0;

  for (const { p, ownOnly, alignOnly, toggles } of paragraphs) {
    const pPr = child(p, 'w:pPr');
    const ownStyle = attr(documentXml, child(pPr, 'w:pStyle'), 'w:val');
    const styleBefore = ownStyle ?? before.defaultParagraphId;
    const styleAfter = ownStyle ?? after.defaultParagraphId;
    let touched = false;

    // Svojstva odlomka; numerirani odlomak ima razinu numeracije izmedju stila i izravnog.
    const paraValues: Values = new Map();
    if (extra || !child(pPr, 'w:numPr')) {
      for (const prop of extra ? [ALIGNMENT] : PARA_PROPS) {
        if (readPara(documentXml, pPr, prop)) continue;
        const was = resolvePara(before, styleBefore, prop);
        const now = resolvePara(after, styleAfter, prop);
        // Naslov bez zapisanog poravnanja vec je lijevo: izravni zapis bi bio suvisan.
        if (extra && !was) continue;
        if ((was ?? []).join('|') === (now ?? []).join('|')) continue;
        const value = was ?? [...prop.fallback];
        addValue(paraValues, prop.element, prop.attrs.map((a, i) => [a, value[i]] as [string, string]).filter(([, v]) => v !== ''));
      }
    }

    // Svojstva oznake odlomka (`w:pPr/w:rPr`): o njima ovisi visina praznog retka u okviru.
    const markValues: Values = new Map();
    const markRPr = child(pPr, 'w:rPr');
    for (const prop of alignOnly ? [] : RUN_PROPS) {
      if (readRun(documentXml, markRPr, prop)) continue;
      const was = resolveRun(before, null, styleBefore, prop);
      if (extra && !was) continue;
      const now = resolveRun(after, null, styleAfter, prop);
      if (was?.attr === now?.attr && was?.value === now?.value) continue;
      addValue(markValues, prop.element, [[was?.attr ?? prop.attrs[prop.attrs.length - 1], was?.value ?? prop.fallback]]);
    }

    // pPr se mijenja jednom: oznaka odlomka je dio istog bloka, pa se oboje slaze u jedan zapis.
    if (paraValues.size || markValues.size) {
      let pPrXml = pPr ? documentXml.slice(pPr.start, pPr.end) : '<w:pPr/>';
      if (paraValues.size) pPrXml = patchContainer(pPrXml, 'pPr', paraValues);
      if (markValues.size) {
        const mark = child(parseTree(pPrXml).children[0], 'w:rPr');
        pPrXml = mark
          ? pPrXml.slice(0, mark.start) + patchContainer(pPrXml.slice(mark.start, mark.end), 'rPr', markValues) + pPrXml.slice(mark.end)
          : insertChildInSchemaOrder(pPrXml, 'pPr', patchContainer('<w:rPr/>', 'rPr', markValues), 'rPr') ?? pPrXml;
      }
      edits.push(pPr ? { at: pPr.start, remove: pPr.end - pPr.start, insert: pPrXml } : { at: p.openEnd, remove: 0, insert: pPrXml });
      touched = true;
    }

    // Runovi odlomka (i oni u hipervezama, poljima i ugnijezdenim kontrolama). `w:rPr` je po shemi
    // prvo dijete `w:r`, pa novi ide odmah iza otvarajuceg taga.
    if (!ownOnly) walk(p, (r) => {
      if (r.name !== 'w:r' || r.selfClosing || (extra && ownerParagraph(r) !== p)) return;
      const rPr = child(r, 'w:rPr');
      const runStyle = attr(documentXml, child(rPr, 'w:rStyle'), 'w:val');
      const values: Values = new Map();
      for (const prop of RUN_PROPS) {
        if (readRun(documentXml, rPr, prop)) continue;
        const was = resolveRun(before, runStyle, styleBefore, prop);
        const now = resolveRun(after, runStyle, styleAfter, prop);
        // Vrijednost koju dokument nije zapisao ne izmislja se na naslovnici.
        if (extra && !was) continue;
        if (was?.attr === now?.attr && was?.value === now?.value) continue;
        addValue(values, prop.element, [[was?.attr ?? prop.attrs[prop.attrs.length - 1], was?.value ?? prop.fallback]]);
      }
      for (const name of toggles ? TOGGLES : []) {
        if (readToggle(documentXml, rPr, name) !== null) continue;
        const was = resolveToggle(before, runStyle, styleBefore, name);
        if (was !== resolveToggle(after, runStyle, styleAfter, name)) addValue(values, name, [['w:val', was ? '1' : '0']]);
      }
      if (!values.size) return;
      edits.push(rPr
        ? { at: rPr.start, remove: rPr.end - rPr.start, insert: patchContainer(documentXml.slice(rPr.start, rPr.end), 'rPr', values) }
        : { at: r.openEnd, remove: 0, insert: patchContainer('<w:rPr/>', 'rPr', values) });
      touched = true;
    });
    if (touched) frozen += 1;
  }

  if (!edits.length) return { xml: documentXml, frozenParagraphs: 0 };
  edits.sort((a, b) => b.at - a.at);
  let xml = documentXml;
  for (const e of edits) xml = xml.slice(0, e.at) + e.insert + xml.slice(e.at + e.remove);
  return { xml, frozenParagraphs: frozen };
}
