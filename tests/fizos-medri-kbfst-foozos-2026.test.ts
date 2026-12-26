// @vitest-environment node
/**
 * Završni radovi na Odjelu za fiziku u Osijeku, MEDRI-ju (Medicinsko laboratorijska dijagnostika), KBF-u u Splitu i
 * FOOZOS-u: svaki studij dobiva profil svoje vrste rada, a bodovi slijede samo ono što izvor propisuje kao obvezu.
 */
import { describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { eligibleDefinitionsFor, resolveDefinition } from '../src/ui/work-selection';
import advisoryMap from '../data/profiles/advisory-map.json';
import profiles from '../data/profiles/verified-profiles.json';
import { buildDocxFile } from './helpers/docx-builder';

const provjera = async (file: File, profileId: string, title: string): Promise<any> => {
  const c = ((await analyzeFixture(file, { profileId })) as any).checks.find((x: any) => x.title === title);
  expect(c, title).toBeTruthy();
  return c;
};

describe('izbor profila po studiju i vrsti rada', () => {
  it.each([
    ['fizos', 'Fizika', 'final', 'fizos-zavrsni'],
    ['fizos', 'Fizika i informatika', 'graduate', 'fizos-diplomski'],
    ['medri', 'Medicinsko laboratorijska dijagnostika', 'final', 'medri-mld-zavrsni'],
    ['kbfst', 'Studij teološko-religijskih znanosti', 'final', 'kbfst-zavrsni'],
    ['kbfst', 'Studij teološko-religijskih znanosti', 'graduate', 'kbfst-diplomski'],
    ['kbfst', 'Integrirani filozofsko-teološki studij', 'graduate', 'kbfst-diplomski'],
    ['foozos', 'Prijediplomski studij Edukacijska rehabilitacija', 'final', 'foozos-zavrsni'],
    ['foozos', 'Diplomski studij Edukacijska rehabilitacija', 'graduate', 'foozos-diplomski'],
  ])('%s, %s, %s', (unit, program, rad, ocekivano) => {
    expect(resolveDefinition(eligibleDefinitionsFor(profiles as any[], unit, program, rad), 'standard')?.id).toBe(ocekivano);
  });
});

const tekst = (font: string, sizePt: number) => buildDocxFile({
  paragraphs: Array.from({ length: 12 }, () => ({ text: 'Ovo je rečenica sintetičkog teksta. '.repeat(8), font, sizePt, spacingLine: 360, jc: 'both' as const })),
}, 'rad.docx');

describe.each(['fizos-zavrsni', 'fizos-diplomski', 'medri-mld-zavrsni', 'kbfst-zavrsni'])('%s: osnovni tekst', (profileId) => {
  it('Times New Roman 12 s proredom 1,5 dobiva sve bodove', async () => {
    for (const title of ['Dominantni font', 'Veličina osnovnog teksta', 'Prored osnovnog teksta']) {
      const c = await provjera(tekst('Times New Roman', 12), profileId, title);
      expect(c.max, title).toBeGreaterThan(0);
      expect(c.earned, title).toBe(c.max);
    }
  });

  it.each([['Dominantni font', 'Arial', 12], ['Veličina osnovnog teksta', 'Times New Roman', 11]])(
    '%s: %s %i gubi bodove', async (title, font, sizePt) => {
      const c = await provjera(tekst(font, sizePt), profileId, title);
      expect(c.earned).toBeLessThan(c.max);
    });
});

it('FOOZOS: preporučeni oblik iz Smjernica u aplikaciji ne nosi bodove, a propisani nosi', () => {
  // analyzeFixture namjerno boduje sve; aplikacija izuzima dimenzije s ovog popisa (src/ui/app.ts, currentProfile).
  const bezBodova = (advisoryMap as Record<string, string[]>)['foozos-zavrsni'];
  expect(bezBodova).toEqual(expect.arrayContaining(['font', 'font-size', 'line-spacing', 'justify']));
  for (const id of ['paper-size', 'page-numbers', 'element-caption-rules', 'access-date']) expect(bezBodova).not.toContain(id);
});
