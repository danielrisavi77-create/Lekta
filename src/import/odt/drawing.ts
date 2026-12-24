/** Slike i okviri: `draw:frame` -> `w:drawing` u retku ili usidren. */
import { attr, child, esc, percent, twips } from './reader.ts';
import { border, type OdfStyle, type Styles } from './styles.ts';

const EMU = 635; // 1 twip
export interface FrameBox { cx: number; cy: number; id: number; title?: string; descr?: string; inline: boolean; placement: string; wrap: string; behind: boolean; dist: string }

export function frameBox(el: Element, style: OdfStyle | undefined, styles: Styles, id: number, textWidth: number): FrameBox {
  const g = (name: string) => styles.prop(style, 'style:graphic-properties', name);
  const rel = percent(attr(el, 'style:rel-width'));
  const width = twips(attr(el, 'svg:width')) ?? twips(attr(el, 'fo:min-width')) ?? (rel ? Math.round(textWidth * rel / 100) : 4536);
  const height = twips(attr(el, 'svg:height')) ?? twips(attr(child(el, 'draw:text-box'), 'fo:min-height')) ?? 567;
  const horizontal = g('style:horizontal-pos'), vertical = g('style:vertical-pos');
  const hRel = ({ page: 'page', 'page-start-margin': 'leftMargin', 'page-end-margin': 'rightMargin', 'page-content': 'margin', char: 'character' } as Record<string, string>)[g('style:horizontal-rel') ?? ''] ?? 'column';
  const vRel = ({ page: 'page', 'page-content': 'margin', line: 'line' } as Record<string, string>)[g('style:vertical-rel') ?? ''] ?? (attr(el, 'text:anchor-type') === 'page' ? 'page' : 'paragraph');
  const pos = (axis: 'H' | 'V', from: string, align: string | undefined, offset: number | undefined) =>
    `<wp:position${axis} relativeFrom="${from}">${align ? `<wp:align>${align}</wp:align>` : `<wp:posOffset>${(offset ?? 0) * EMU}</wp:posOffset>`}</wp:position${axis}>`;
  const wrap = g('style:wrap') ?? 'none', side = ({ left: 'left', right: 'right', biggest: 'largest' } as Record<string, string>)[wrap] ?? 'bothSides';
  const gap = (s: string) => (twips(g(`fo:margin-${s}`) ?? g('fo:margin')) ?? 0) * EMU;
  return {
    cx: Math.max(1, width * EMU), cy: Math.max(1, height * EMU), id,
    title: child(el, 'svg:title')?.textContent ?? undefined, descr: child(el, 'svg:desc')?.textContent ?? undefined,
    inline: attr(el, 'text:anchor-type') === 'as-char',
    placement: pos('H', hRel, ({ left: 'left', center: 'center', right: 'right' } as Record<string, string>)[horizontal ?? ''], twips(attr(el, 'svg:x')))
      + pos('V', vRel, ({ top: 'top', middle: 'center', bottom: 'bottom' } as Record<string, string>)[vertical ?? ''], twips(attr(el, 'svg:y'))),
    wrap: wrap === 'none' ? '<wp:wrapTopAndBottom/>' : wrap === 'run-through' ? '<wp:wrapNone/>' : `<wp:wrapSquare wrapText="${side}"/>`,
    behind: wrap === 'run-through' && g('style:run-through') === 'background',
    dist: `distT="${gap('top')}" distB="${gap('bottom')}" distL="${gap('left')}" distR="${gap('right')}"`,
  };
}

function shell(b: FrameBox, graphic: string): string {
  const props = `<wp:docPr id="${b.id}" name="Okvir ${b.id}"${b.descr || b.title ? ` descr="${esc(b.descr || b.title || '')}"` : ''}${b.title ? ` title="${esc(b.title)}"` : ''}/>`;
  const extent = `<wp:extent cx="${b.cx}" cy="${b.cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>`;
  return `<w:drawing>${b.inline
    ? `<wp:inline distT="0" distB="0" distL="0" distR="0">${extent}${props}<wp:cNvGraphicFramePr/>${graphic}</wp:inline>`
    : `<wp:anchor ${b.dist} simplePos="0" relativeHeight="${b.id}" behindDoc="${b.behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>${b.placement}${extent}${b.wrap}${props}<wp:cNvGraphicFramePr/>${graphic}</wp:anchor>`}</w:drawing>`;
}

export function pictureXml(b: FrameBox, relId: string): string {
  return shell(b, `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${b.id}" name="Slika ${b.id}"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${b.cx}" cy="${b.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`);
}

export function textBoxXml(b: FrameBox, content: string, style: OdfStyle | undefined, styles: Styles): string {
  const g = (name: string) => styles.prop(style, 'style:graphic-properties', name);
  const line = border(g('fo:border'))?.match(/w:sz="(\d+)".*w:color="([0-9A-F]{6})"/), fill = g('fo:background-color')?.match(/^#([0-9a-f]{6})$/i)?.[1];
  const pad = (s: string) => (twips(g(`fo:padding-${s}`) ?? g('fo:padding')) ?? 0) * EMU;
  const solid = (c: string) => `<a:solidFill><a:srgbClr val="${c.toUpperCase()}"/></a:solidFill>`;
  return `<mc:AlternateContent><mc:Choice Requires="wps">${shell(b, `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/>`
    + `<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${b.cx}" cy="${b.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill ? solid(fill) : '<a:noFill/>'}${line ? `<a:ln w="${Math.round(Number(line[1]) * 12700 / 8)}">${solid(line[2])}</a:ln>` : '<a:ln><a:noFill/></a:ln>'}</wps:spPr>`
    + `<wps:txbx><w:txbxContent>${content}</w:txbxContent></wps:txbx><wps:bodyPr wrap="square" lIns="${pad('left')}" tIns="${pad('top')}" rIns="${pad('right')}" bIns="${pad('bottom')}"><a:spAutoFit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic>`)}</mc:Choice></mc:AlternateContent>`;
}
