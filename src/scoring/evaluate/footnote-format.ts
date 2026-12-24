/**
 * Oblikovanje fusnota za SVAKI profil s verificiranim pravilom (2026-11-29).
 *
 * Do sada se mjerilo samo uz `legalFootnoteProfile`, pa 47 nepravnih slucajeva matrice s
 * verificiranim pravilom za fusnote nije dobivalo nijednu provjeru. Unutar pravne grane neocitana
 * dimenzija je bila prolaz, a nepostojece pravilo za prored izmisljalo se kao 1.
 *
 * Pravila: propisana je samo dimenzija koju slozeni profil stvarno nosi (verificiran ruleEntry);
 * nista se ne izmislja. Nepropisana dimenzija se ne boduje. Propisana, ali neizmjerena dimenzija
 * (nije zapisana, premala pokrivenost ili uskladjena dominanta bez vecine) izlazi iz nazivnika:
 * `max = 6 * izmjerene / propisane`. Kad su izmjerene sve, bodovi su isti kao prije (6/6 ili 2/6).
 */
import { makeCheck, unmeasurableCheck, issue, type Check } from '../checks.ts';
import { near } from '../../audits/metrics.ts';
import { normalize } from '../../utils/helpers.ts';
import { alignmentLabel, hrNumber } from './display.ts';
import { dominantGap, type CoverageMode } from './dominant-coverage.ts';

/** Polja slozenog profila koja propisuju oblik fusnota. */
export interface FootnoteRuleFields {
  footnoteFont?: unknown;
  footnoteSize?: unknown;
  footnoteSpacing?: unknown;
  footnoteJustify?: unknown;
  legalFootnoteProfile?: unknown;
}

export interface FootnoteDominants {
  font: CoverageMode;
  size: CoverageMode;
  spacing: CoverageMode;
  align: CoverageMode;
}

const TITLE = 'Oblikovanje fusnota';
const FULL = 6;
const asList = (v: unknown): unknown[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const round2 = (x: number): number => Math.round(x * 100) / 100;

/** Propisane vrijednosti (prazno/null = profil tu dimenziju ne propisuje). */
export function footnoteRules(profile: FootnoteRuleFields): { fonts: string[]; sizes: number[]; spacing: number | null; justify: boolean } {
  const fonts = asList(profile.footnoteFont).filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  const sizes = asList(profile.footnoteSize).map(Number).filter((x) => Number.isFinite(x) && x > 0);
  const sp = Number(profile.footnoteSpacing);
  const spacing = profile.footnoteSpacing != null && Number.isFinite(sp) && sp > 0 ? sp : null;
  return { fonts, sizes, spacing, justify: profile.footnoteJustify === true };
}

type Verdict = 'ok' | 'bad' | 'unknown';

function verdict(mode: CoverageMode, ok: (v: unknown) => boolean): Verdict {
  if (!mode.value) return 'unknown';
  const compliant = ok(mode.value);
  if (dominantGap(mode, compliant)) return 'unknown';
  return compliant ? 'ok' : 'bad';
}

/** Provjera `Oblikovanje fusnota`, ili null kad profil ne propisuje nijednu dimenziju. */
export function evaluateFootnoteFormat(d: FootnoteDominants, footnoteCount: number, profile: FootnoteRuleFields): Check | null {
  const r = footnoteRules(profile);
  const dims: Array<{ label: string; want: string; v: Verdict }> = [];
  if (r.fonts.length) dims.push({ label: 'font', want: r.fonts.join(' ili '), v: verdict(d.font, (v) => r.fonts.some((x) => normalize(x) === normalize(v))) });
  if (r.sizes.length) dims.push({ label: 'veličina', want: `${r.sizes.map((x) => hrNumber(x)).join(' ili ')} pt`, v: verdict(d.size, (v) => r.sizes.some((x) => near(Number(v), x, 0.1))) });
  if (r.spacing != null) { const want = r.spacing; dims.push({ label: 'prored', want: `prored ${hrNumber(want)}`, v: verdict(d.spacing, (v) => near(Number(v), want, 0.12)) }); }
  if (r.justify) dims.push({ label: 'poravnanje', want: 'obostrano poravnanje', v: verdict(d.align, (v) => v === 'both' || v === 'distribute') });
  if (!dims.length) return null;
  if (!(footnoteCount > 0)) return unmeasurableCheck('formatting', TITLE, 'Dokument nema nijednu Word fusnotu, pa oblikovanje fusnota nije bilo moguće izmjeriti.');
  const measured = dims.filter((x) => x.v !== 'unknown');
  if (!measured.length) return unmeasurableCheck('formatting', TITLE, `Nijedna propisana dimenzija oblikovanja fusnota (${dims.map((x) => x.label).join(', ')}) nije pouzdano izmjerena: vrijednost nije zapisana ili ne pokriva većinu teksta fusnota.`);
  const bad = measured.filter((x) => x.v === 'bad');
  const unknown = dims.filter((x) => x.v === 'unknown');
  const max = round2((FULL * measured.length) / dims.length);
  const ok = !bad.length;
  const sp = Number(d.spacing.value);
  const detail = `font ${d.font.value || 'nije očitan'} · ${d.size.value ? hrNumber(d.size.value) : '?'} pt · prored ${d.spacing.value ? hrNumber(sp, 2) : '?'} · poravnanje ${d.align.value ? alignmentLabel(d.align.value) : '?'}` + (unknown.length ? ` · nije izmjereno: ${unknown.map((x) => x.label).join(', ')}` : '');
  const title = profile.legalFootnoteProfile ? 'Fusnote odstupaju od pravnog profila' : 'Fusnote odstupaju od profila';
  return makeCheck('formatting', TITLE, ok ? 'pass' : 'warn', ok ? max : round2(max / 3), max, detail,
    ok ? null : issue('warning', 'formatting', title, `Profil očekuje: ${dims.map((x) => x.want).join(', ')}. Odstupa: ${bad.map((x) => x.label).join(', ')}.`, 'Fusnote'));
}
