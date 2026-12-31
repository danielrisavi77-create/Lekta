import { balancedRanges, bodyProse, protectedProseRun, readRunProperty, withoutOffToggles } from './run-level.ts';
import { patchBodyProse, proseStyleId, resolveDefaultParagraphStyleId, styleRunProperty, walkStyleChain } from './xml-patch.ts';

type Target = Parameters<typeof patchBodyProse>[2];
type Range = [number, number];

const RUN_RE = /<w:r(?:\s[^>]*[^/>])?>[\s\S]*?<\/w:r>/g;
const textLength = (xml: string) => [...xml.matchAll(/<w:t\b[^>]*?>([^<]*)<\/w:t>/g)].reduce((sum, m) => sum + m[1].length, 0);
const styleOf = (p: string) => /<w:pStyle\b[^>]*w:val="([^"]*)"/.exec(p)?.[1];
const textRuns = (p: string) => [...p.matchAll(RUN_RE)].map(m => m[0]).filter(run => !protectedProseRun(run));

/** Prva izravna vrijednost po količini teksta u zadanim odlomcima. */
function dominantDirect(xml: string, ranges: Range[], property: 'size' | 'font'): string | null {
  const weights = new Map<string, number>();
  for (const [start, end] of ranges) for (const run of textRuns(xml.slice(start, end))) {
    const value = readRunProperty(run, property);
    if (value) weights.set(value, (weights.get(value) ?? 0) + textLength(run));
  }
  return [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/**
 * Što je nakon popravka tijela ostalo po starom. Provjera mjeri samo prevladavajuću vrijednost, pa bez
 * ovoga izvještaj tvrdi uspjeh i kad je većina teksta preskočena ili dio rada zadrži staru veličinu.
 */
export function proseRemainder(before: string, after: string, styles: string, target: Target): { mostlySkipped: boolean; notes: string[] } {
  const defaultId = resolveDefaultParagraphStyleId(styles);
  const scan = (xml: string) => bodyProse(xml, defaultId, !!target.font && !target.size, proseStyleId(xml, styles));
  const { ranges, short, blocked } = scan(after);
  const fonts = [target.font, ...(target.allowedFonts ?? [])].map(f => f?.trim().toLowerCase());
  const sizes = [target.size, ...(target.allowedSizes ?? []).map(pt => pt * 2)];

  const runOff = (run: string, styleId: string) => {
    const read = (property: 'size' | 'font') => readRunProperty(run, property) ?? styleRunProperty(styles, styleId, property);
    const font = target.font ? read('font') : null;
    const size = target.size !== undefined ? read('size') : null;
    return (font !== null && !fonts.includes(font.trim().toLowerCase())) || (size !== null && !sizes.includes(Number(size)));
  };
  const off = (p: string) => {
    const styleId = styleOf(p) ?? defaultId;
    if (textRuns(p).some(run => runOff(run, styleId))) return true;
    const pPr = withoutOffToggles(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/.exec(p)?.[0] ?? '');
    const read = (re: RegExp) => re.exec(pPr)?.[1] ?? walkStyleChain(styles, styleId, 'w:rPr', own => re.exec(own)?.[1] ?? null);
    if (target.line !== undefined && !/w:lineRule="(?:exact|atLeast)"/.test(pPr) && read(/<w:spacing\b[^>]*w:line="(\d+)"/) !== String(target.line)) return true;
    return !!target.justify && !/<w:(?:numPr|bidi)\b/.test(pPr) && read(/<w:jc\b[^>]*w:val="([^"]*)"/) !== 'both';
  };

  const weigh = (list: Range[]) => list.reduce((sum, [start, end]) => sum + textLength(after.slice(start, end)), 0);
  const skipped = blocked.filter(([start, end]) => off(after.slice(start, end)));
  const notes: string[] = [];
  if (skipped.length) notes.push('Osnovni tekst uz polja, slike, tabulatore ili praćene izmjene nije mijenjan (odlomaka ' + skipped.length + ')');

  const controls = ranges.filter(([start, end]) => {
    const p = after.slice(start, end);
    return [...p.matchAll(/<w:sdt\b[\s\S]*?<\/w:sdt>/g)].some(([sdt]) => textRuns(sdt).some(run => runOff(run, styleOf(p) ?? defaultId)));
  });
  if (controls.length) notes.push('Tekst citata u kontrolama sadržaja nije mijenjan (odlomaka ' + controls.length + ')');

  // Naslovi imaju vlastita pravila, a naslovnica stoji prije prvog odlomka tijela.
  const body = new Set([...ranges, ...blocked].map(([start]) => start));
  const from = ranges[0]?.[0] ?? Infinity;
  for (const property of ['size', 'font'] as const) {
    if (target[property] === undefined) continue;
    const old = dominantDirect(before, scan(before).ranges, property);
    if (!old || (property === 'size' ? sizes.includes(Number(old)) : fonts.includes(old.trim().toLowerCase()))) continue;
    const left = balancedRanges(after, 'w:p').filter(([start, end]) => {
      if (start <= from || body.has(start)) return false;
      const p = after.slice(start, end);
      if (/^(?:heading|naslov)/i.test(styleOf(p) ?? '') || /<w:outlineLvl\b/.test(p)) return false;
      return textRuns(p).some(run => readRunProperty(run, property) === old);
    });
    const label = property === 'size' ? Number(old) / 2 + ' pt' : old.replace(/^theme:.*/, 'font teme');
    if (left.length) notes.push('Izvan osnovnog teksta (tablice, natpisi, sadržaj, kratki redci) ostaje ' + label + ' (odlomaka ' + left.length + ')');
  }
  return { mostlySkipped: weigh(skipped) > weigh([...ranges, ...short]), notes };
}
