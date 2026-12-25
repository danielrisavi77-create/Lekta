// Naziv sluzbenog dokumenta vidi student, pa ne smije ostati bez dijakritike ("zavrsni", "Sveuciliste").
// Popis korijena namjerno nema dvosmislenih rijeci (Rijeci/riječi).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const KRNJE =
  /\b(?:zavrs|sveucil|veleucil|uciteljsk|ucilist|strucn|specijalisticki|tehnick|graficki|matematick|bioloski|geoloski|knjiz|predloz|ranokrsc|ranokrsans|vijea\b|proci|precis|pocis|vodic\b|prirucnik|medunarod|drustv|sluzben|opce\b|opci\b|sijecanj|veljac|ozujak)/iu;
const krnji = (nazivi: readonly string[]) => nazivi.filter((n) => KRNJE.test(n));

type Izvor = string | { title: string };
const profili = JSON.parse(readFileSync('data/profiles/verified-profiles.json', 'utf8')) as {
  sources?: Izvor[];
  sourceHierarchy?: string[];
}[];
const registar = JSON.parse(readFileSync('data/sources/source-registry.json', 'utf8')) as { title: string }[];

describe('nazivi izvora', () => {
  it('nose dijakritiku u profilima i u registru', () => {
    const nazivi = [
      ...profili.flatMap((p) => (p.sources ?? []).flatMap((s) => (typeof s === 'string' ? [] : [s.title]))),
      ...profili.flatMap((p) => p.sourceHierarchy ?? []),
      ...registar.map((r) => r.title),
    ];
    expect(nazivi.length).toBeGreaterThan(1000);
    expect(krnji(nazivi)).toEqual([]);
  });
  it('gard hvata krnji naziv, a ne ispravan', () => {
    expect(krnji(['Pravilnik o zavrsnom radu', 'Pravilnik o završnom radu (Veleučilište u Rijeci)'])).toEqual(['Pravilnik o zavrsnom radu']);
  });
});
