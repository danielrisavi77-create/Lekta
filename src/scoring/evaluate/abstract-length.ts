/**
 * Duljina sažetka u znakovima, uz granicu iz profila. Hrvatski i engleski mjere se zasebno.
 * Kad izvor ne kaže broje li se razmaci, uzima se brojenje povoljnije za studenta. Sažetak kojem se ne vidi
 * početak ili kraj ne daje zapis, jer izostanak sažetka javlja provjera dijelova rada.
 */
import { summaryTexts, type CoreDoc } from '../../core/index.ts';
import { fmt, rangeLabel } from '../../utils/helpers.ts';
import { atParagraphs, issue, makeCheck, type Check } from '../checks.ts';
import { oblik } from '../broj.ts';

type Limit = number | null | undefined;
type Rules = {
  abstractMaxCharsHr?: Limit; abstractMaxCharsEn?: Limit; abstractMinCharsHr?: Limit;
  abstractCharsWithSpaces?: boolean; abstractCharsAdvisory?: boolean;
};
type Part = { readonly block: number; readonly text: string };
type Measure = { readonly label: string; readonly name: string; readonly limit: string; readonly count: string; readonly fits: boolean; readonly block: number };

const LINE_MAX = 200;
/** Naslov rada ili ime ispod oznake "Sažetak": kratak redak bez završne interpunkcije. */
const isTitleLine = (text: string): boolean => text.trim().length <= LINE_MAX && !/[.!?…:;"”“»)]\s*$/u.test(text);

/** Znakovi kako ih broji Word: prijelom odlomka nije znak, a slovo s kvačicom je jedan. */
const spaced = (parts: readonly Part[]): number => parts.reduce((sum, p) => sum + [...p.text.normalize('NFC').trim()].length, 0);
const unspaced = (parts: readonly Part[]): number => parts.reduce((sum, p) => sum + [...p.text.normalize('NFC').replace(/\s/gu, '')].length, 0);

function measure(parts: readonly Part[], complete: boolean, min: Limit, max: Limit, withSpaces: boolean): Omit<Measure, 'label' | 'name' | 'limit'> {
  const from = parts.findIndex((p) => !isTitleLine(p.text));
  const own = from > 0 ? parts.slice(from) : parts;
  const upper = withSpaces ? spaced(own) : unspaced(own);
  const lower = spaced(parts);
  const long = !!max && upper > max, short = !long && !!min && complete && lower < min;
  // Prikazuje se onaj broj koji je odlucio, da "896 znakova" ne stoji uz granicu od 1000 kao uredno.
  const byLower = !withSpaces && !long && !!min && upper < min, n = byLower ? lower : upper;
  return {
    count: `${fmt(n)} ${oblik(n, ['znak', 'znaka', 'znakova'])} ${withSpaces || byLower ? 's razmacima' : 'bez razmaka'}`,
    fits: !long && !short, block: (own[0] as Part).block,
  };
}

export function abstractLengthChecks(doc: CoreDoc, rules: Rules): Check[] {
  const languages = [
    { language: 'hr', label: 'HR', name: 'hrvatskom', min: rules.abstractMinCharsHr, max: rules.abstractMaxCharsHr },
    { language: 'en', label: 'EN', name: 'engleskom', min: null, max: rules.abstractMaxCharsEn },
  ].filter((l) => l.min || l.max);
  if (!languages.length) return [];
  const texts = summaryTexts(doc), withSpaces = rules.abstractCharsWithSpaces === true;
  const found = languages.flatMap((l): Measure[] => {
    // Isti sažetak često stoji i na kartici i na vlastitoj stranici; dovoljno je da jedan odgovara granici.
    const all = texts.filter((t) => t.language === l.language).map((t) => measure(t.parts, t.complete, l.min, l.max, withSpaces));
    const one = all.find((m) => m.fits) ?? all.at(-1);
    return one ? [{ ...one, label: l.label, name: l.name, limit: rangeLabel(l.min, l.max) }] : [];
  });
  if (!found.length) return [];
  const wrong = found.filter((m) => !m.fits), ok = !wrong.length, scored = rules.abstractCharsAdvisory !== true;
  const detail = found.map((m) => `${m.label}: ${m.count} / ${m.limit}`).join(' · ');
  const advice = [
    ...wrong.map((m) => `Sažetak na ${m.name} jeziku ima ${m.count}, a prema odabranom profilu duljina je ${m.limit}.`),
    ...(withSpaces ? [] : ['Pravilo profila ne navodi broje li se razmaci, pa je uzeto brojenje koje je za tebe povoljnije.']),
    ...(scored ? [] : ['Ovo je savjet i ne utječe na ocjenu.']),
  ].join(' ');
  const place = ok ? null : atParagraphs(issue(scored ? 'warning' : 'info', 'structure', 'Provjeri duljinu sažetka', advice, 'Sažetak'), wrong.map((m) => m.block));
  return [makeCheck('structure', 'Duljina sažetka u znakovima', ok ? 'pass' : 'warn', scored ? (ok ? 4 : 2) : 0, scored ? 4 : 0, detail, place)];
}
