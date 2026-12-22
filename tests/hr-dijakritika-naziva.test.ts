/**
 * NAZIVI KOJE KORISNIK VIDI ILI PREDAJE MORAJU IMATI DIJAKRITIKU.
 *
 * Naziv ustanove i fiksni tekst predloska zavrse na naslovnici koju student preda, a naziv studija
 * na javnim stranicama. Ustanove i jedinice se ispravljaju u katalogu (kljuc je `id`); studiji su
 * sami kljuc, pa se za njih mjeri ISPIS kroz `displayName`, a ne zapis.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { displayName } from '../src/catalog/display-names.mjs';
import { foldHr, missingDiacritics, wordsOf } from './helpers/hr-diacritics';

const ROOT = resolve(__dirname, '..');
const json = <T>(p: string): T => JSON.parse(readFileSync(resolve(ROOT, p), 'utf8')) as T;

interface Ustanova { name: string; units: Array<{ name: string; programs?: string[] }> }
interface Predlozak { name: string; elements: Array<{ label?: string; fixedText?: string }> }

const katalog = json<Ustanova[]>('data/catalog/zagreb-catalog.json');
const predlosci = json<Predlozak[]>('data/title-pages/templates.json');
const profili = json<Array<{ programs?: string[]; variantLabel?: string }>>('data/profiles/verified-profiles-index.json');

/** Rijeci koje rjecnik prijavi, a ispravne su: kratice studija. Nova stavka treba razlog. */
const DOPUSTENO = new Set(['repic' /* RePIC, kratica studija */]);
/** Vlastita imena kojih nema u rjecniku; bez ovoga ih provjera ne bi vidjela. */
const VLASTITA: Record<string, string> = { ruzicka: 'Ružička', zapresic: 'Zaprešić', marulic: 'Marulić', mirkovic: 'Mirković', tudjman: 'Tuđman', tudman: 'Tuđman' };

function bezDijakritike(nazivi: string[]): string[] {
  const rijeci = wordsOf(nazivi);
  const nadjeno = missingDiacritics(rijeci);
  for (const r of rijeci) if (VLASTITA[r.toLowerCase()]) nadjeno.set(r.toLowerCase(), VLASTITA[r.toLowerCase()]);
  return [...nadjeno].filter(([r]) => !DOPUSTENO.has(r)).map(([r, dobro]) => `${r} -> ${dobro}`).sort();
}

const studiji = [
  ...katalog.flatMap((u) => u.units.flatMap((j) => j.programs ?? [])),
  ...profili.flatMap((p) => [...(p.programs ?? []), p.variantLabel ?? '']),
];

describe('dijakritika u nazivima', () => {
  it('ustanove i jedinice kataloga', () => {
    const nazivi = katalog.flatMap((u) => [u.name, ...u.units.map((j) => j.name)]);
    expect(nazivi.length, 'sentinel: katalog je procitan').toBeGreaterThan(150);
    expect(bezDijakritike(nazivi)).toEqual([]);
  });

  it('naziv, oznake i fiksni tekst predlozaka naslovnice', () => {
    const tekst = predlosci.flatMap((p) => [p.name, ...p.elements.flatMap((e) => [e.label ?? '', e.fixedText ?? ''])]);
    expect(tekst.length).toBeGreaterThan(500);
    expect(bezDijakritike(tekst)).toEqual([]);
  });

  it('studiji u ispisu: novi naziv bez dijakritike trazi redak u src/catalog/display-names.mjs', () => {
    expect(studiji.length).toBeGreaterThan(500);
    expect(bezDijakritike(studiji.map(displayName))).toEqual([]);
  });

  it('ispis mijenja samo dijakritiku, nikad naziv', () => {
    for (const s of studiji) expect(foldHr(displayName(s)), s).toBe(foldHr(s));
  });

  it('ispis cuva velicinu slova, vec ispravne rijeci i dijelove duzih rijeci', () => {
    expect(displayName('ZAVRSNI Zavrsni zavrsni')).toBe('ZAVRŠNI Završni završni');
    expect(displayName('Doktorski studij Gradjevinarstvo')).toBe('Doktorski studij Građevinarstvo');
    expect(displayName('Završni rad, Management')).toBe('Završni rad, Management');
    expect(displayName('nezavrsni opcina')).toBe('nezavrsni opcina');
  });

  it('NEGATIVNA KONTROLA: novi naziv bez dijakritike obara provjeru, strani i kratki ne', () => {
    expect(bezDijakritike(['Prirodoslovno-matematicki fakultet u Splitu'])).toHaveLength(1);
    expect(bezDijakritike([displayName('Doktorski studij Racunovodstvo i zdravstvena njega zivotinja')]).length).toBeGreaterThan(0);
    expect(bezDijakritike(['Veleuciliste Lavoslav Ruzicka']).length).toBe(2);
    expect(bezDijakritike(['Management malih, Vukovar', 'BACHELOR THESIS', 'Odjel za kroatistiku', 'RePIC'])).toEqual([]);
  });
});
