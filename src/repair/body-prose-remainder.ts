import { displayedLatinFont } from './footnote-run.ts';
import { balancedRanges, protectedProseRun, readRunProperty, replaceControls, withoutOffToggles } from './run-level.ts';
import { bodyProseFor, patchBodyProse, resolveDefaultParagraphStyleId, styleRunProperty, walkStyleChain } from './xml-patch.ts';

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
  const scan = (xml: string) => bodyProseFor(xml, styles, target);
  const { ranges, short, blocked } = scan(after);
  const fonts = [target.font, ...(target.allowedFonts ?? [])].map(f => f?.trim().toLowerCase());
  const sizes = [target.size, ...(target.allowedSizes ?? []).map(pt => pt * 2)];

  // Vrijednost odlomka koju ne daje ni stil dolazi iz `docDefaults`, a zatim iz Wordovih zadanih.
  const pPrDefault = /<w:pPrDefault\b[^>]*>[\s\S]*?<\/w:pPrDefault>/.exec(styles)?.[0] ?? '';
  // Font teme se iz ovih dijelova paketa ne može pročitati: `unsure` nije dokaz da je tekst kriv.
  type Verdict = 'ok' | 'off' | 'unsure';
  const runVerdict = (run: string, styleId: string): Verdict => {
    const font = target.font ? displayedLatinFont(run) ?? styleRunProperty(styles, styleId, 'font') : null;
    const size = target.size !== undefined ? readRunProperty(run, 'size') ?? styleRunProperty(styles, styleId, 'size') : null;
    if (size !== null && !sizes.includes(Number(size))) return 'off';
    if (font === null || fonts.includes(font.trim().toLowerCase())) return 'ok';
    return font.startsWith('theme:') ? 'unsure' : 'off';
  };
  const worst = (list: Verdict[]): Verdict => list.includes('off') ? 'off' : list.includes('unsure') ? 'unsure' : 'ok';
  const verdict = (p: string): Verdict => {
    const styleId = styleOf(p) ?? defaultId;
    const pPr = withoutOffToggles(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/.exec(p)?.[0] ?? '');
    const read = (re: RegExp) => re.exec(pPr)?.[1] ?? walkStyleChain(styles, styleId, 'w:rPr', own => re.exec(own)?.[1] ?? null) ?? re.exec(pPrDefault)?.[1];
    if (target.line !== undefined && !/w:lineRule="(?:exact|atLeast)"/.test(pPr) && (read(/<w:spacing\b[^>]*w:line="(\d+)"/) ?? '240') !== String(target.line)) return 'off';
    if (target.justify && !/<w:(?:numPr|bidi)\b/.test(pPr) && read(/<w:jc\b[^>]*w:val="([^"]*)"/) !== 'both') return 'off';
    return worst(textRuns(p).map(run => runVerdict(run, styleId)));
  };

  const weigh = (list: Range[]) => list.reduce((sum, [start, end]) => sum + textLength(after.slice(start, end)), 0);
  const verdicts = new Map(blocked.map(range => [range, verdict(after.slice(range[0], range[1]))]));
  const skipped = blocked.filter(range => verdicts.get(range) !== 'ok');
  const notes: string[] = [];
  if (skipped.length) notes.push('Osnovni tekst uz polja, slike, tabulatore ili praćene izmjene nije mijenjan (odlomaka ' + skipped.length + ')');

  let controls = 0;
  let controlText = 0;
  for (const [start, end] of ranges) {
    const p = after.slice(start, end);
    let found = false;
    replaceControls(p, sdt => {
      const wrong = textRuns(sdt).filter(run => runVerdict(run, styleOf(p) ?? defaultId) === 'off');
      controlText += wrong.reduce((sum, run) => sum + textLength(run), 0);
      found ||= wrong.length > 0;
      return sdt;
    });
    if (found) controls++;
  }
  if (controls) notes.push('Tekst citata u kontrolama sadržaja nije mijenjan (odlomaka ' + controls + ')');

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
  return { mostlySkipped: weigh(blocked.filter(range => verdicts.get(range) === 'off')) + controlText > weigh([...ranges, ...short]) - controlText, notes };
}
