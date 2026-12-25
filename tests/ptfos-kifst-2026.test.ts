// @vitest-environment node
/**
 * PTFOS (upute iz srpnja 2024.) i KIFST (prilozi Pravilnika iz 2026.): završni i diplomski rad imaju svaki svoj
 * profil, a zastarjela pravila (PTFOS Arial 11, Calibri 12) više ne donose bodove.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { eligibleDefinitionsFor, resolveDefinition } from '../src/ui/work-selection';
import profiles from '../data/profiles/verified-profiles.json';
import { buildDocxFile } from './helpers/docx-builder';

const provjere = async (file: File, profileId: string): Promise<any[]> => ((await analyzeFixture(file, { profileId })) as any).checks;
const nadji = (checks: any[], title: string) => {
  const c = checks.find((x) => x.title === title);
  expect(c, title).toBeTruthy();
  expect(c.max, title).toBeGreaterThan(0);
  return c;
};

describe('izbor profila po studiju i vrsti rada', () => {
  it.each([
    ['ptfos', 'Prehrambena tehnologija', 'final', 'ptfos-zavrsni'],
    ['ptfos', 'Prehrambeno inženjerstvo', 'graduate', 'ptfos-diplomski'],
    ['ptfos', 'Znanost o hrani i nutricionizam', 'graduate', 'ptfos-diplomski'],
    ['ptfos', 'Procesno inženjerstvo', 'graduate', 'ptfos-diplomski'],
    ['kifst', 'Kineziologija (sveučilišni studij)', 'final', 'kifst-zavrsni'],
    ['kifst', 'Kineziologija (sveučilišni studij)', 'graduate', 'kifst-diplomski'],
  ])('%s, %s, %s', (unit, program, rad, ocekivano) => {
    expect(resolveDefinition(eligibleDefinitionsFor(profiles as any[], unit, program, rad), 'standard')?.id).toBe(ocekivano);
  });
});

const tekst = (font: string, sizePt: number) => buildDocxFile({
  paragraphs: Array.from({ length: 12 }, () => ({ text: 'Ovo je rečenica sintetičkog teksta. '.repeat(8), font, sizePt, spacingLine: 360, jc: 'both' as const })),
}, 'rad.docx');

describe.each(['ptfos-zavrsni', 'ptfos-diplomski', 'kifst-zavrsni', 'kifst-diplomski'])('%s: osnovni tekst', (profileId) => {
  it('Times New Roman 12 s proredom 1,5 dobiva sve bodove', async () => {
    const checks = await provjere(tekst('Times New Roman', 12), profileId);
    for (const title of ['Dominantni font', 'Veličina osnovnog teksta', 'Prored osnovnog teksta']) {
      const c = nadji(checks, title);
      expect(c.earned, title).toBe(c.max);
    }
  });

  it.each([['Dominantni font', 'Calibri', 12], ['Dominantni font', 'Arial', 12], ['Veličina osnovnog teksta', 'Times New Roman', 11]])(
    '%s: %s %i gubi bodove', async (title, font, sizePt) => {
      const c = nadji(await provjere(tekst(font, sizePt), profileId), title);
      expect(c.earned).toBeLessThan(c.max);
    });
});

describe('sažetak na PTFOS-u propisan je samo za diplomski', () => {
  it.each([['ptfos-zavrsni', undefined], ['ptfos-diplomski', 200]])('%s', (id, granica) => {
    expect((profiles as any[]).find((p) => p.id === id).rules.abstractMaxWordsHr).toBe(granica);
  });
});

describe.each(['strucna', 'znanstvena'])('KIFST: službeni primjer, %s tema', (tema) => {
  it('ne gubi bodove za ono što sam propisuje', async () => {
    const bajtovi = new Uint8Array(readFileSync(`data/sources/kifst/kifst-upute-${tema}-tema-2026.docx`));
    const checks = await provjere(new File([bajtovi], 'primjer.docx'), 'kifst-zavrsni');
    for (const title of ['Dominantni font', 'Veličina osnovnog teksta', 'Dijelovi verificiranog profila']) {
      const c = nadji(checks, title);
      expect(c.earned, `${title}: ${c.detail}`).toBe(c.max);
    }
  });
});
