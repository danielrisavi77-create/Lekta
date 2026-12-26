// @vitest-environment node
/**
 * PBF završni rad (Prilog 1 iz 2025. i dva predloška iz 2026.): vlastiti profil, odvojen od diplomskog.
 * Službeni predlošci ne smiju izgubiti bod za ono što sami propisuju, a rad u ukinutom obliku mora.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { eligibleDefinitionsFor, resolveDefinition } from '../src/ui/work-selection';
import profiles from '../data/profiles/verified-profiles.json';
import { buildDocxFile } from './helpers/docx-builder';

const PROFIL = 'pbf-zavrsni';
const analiza = async (file: File, language = 'hr'): Promise<any[]> =>
  ((await analyzeFixture(file, { profileId: PROFIL, settings: { language } })) as any).checks;

describe('PBF: izbor profila po vrsti rada', () => {
  it.each(['Prehrambena tehnologija', 'Biotehnologija', 'Nutricionizam'])('%s', (program) => {
    const izbor = (rad: string) => resolveDefinition(eligibleDefinitionsFor(profiles as any[], 'pbf', program, rad), 'standard')?.id;
    expect(izbor('final')).toBe(PROFIL);
    expect(izbor('graduate')).toBe('pbf-diplomski');
  });
});

describe.each(['teorijski', 'eksperimentalni'])('PBF: službeni predložak za %s završni rad', (vrsta) => {
  let checks: any[];
  beforeAll(async () => {
    const bajtovi = new Uint8Array(readFileSync(`data/sources/pbf/pbf-predlozak-zavrsni-${vrsta}-2026.docx`));
    checks = await analiza(new File([bajtovi], 'predlozak.docx'));
  });

  it.each([
    'Dominantni font', 'Veličina osnovnog teksta', 'Prored osnovnog teksta', 'Format stranice (A4)', 'Sadržaj dokumenta',
    'Brojevi stranica', 'Numeriranje od prve stranice Uvoda', 'Osnovni dijelovi rada', 'Dijelovi verificiranog profila',
    'Sažeci u samom radu', 'Ključne riječi u samom radu', 'Naslovi tablica',
  ])('%s: sav broj bodova', (title) => {
    const c = checks.find((x) => x.title === title);
    expect(c.max).toBeGreaterThan(0);
    expect(c.earned).toBe(c.max);
  });
});

describe('PBF završni: rad na engleskom', () => {
  const rad = (zakljucak: string) => buildDocxFile({
    paragraphs: ['INTRODUCTION', 'LITERATURE REVIEW', 'EXPERIMENTAL PART', 'RESULTS AND DISCUSSION', zakljucak, 'REFERENCES'].flatMap((text) => [
      { text, font: 'Arial', sizePt: 14, styleId: 'Heading1' },
      { text: 'This is a sentence of the synthetic thesis about the sample. '.repeat(8), font: 'Arial', sizePt: 11, spacingLine: 360 },
    ]),
  }, 'pbf-en.docx');

  it('nazivi poglavlja iz službenog engleskog predloška vrijede kao obvezna poglavlja', async () => {
    const checks = await analiza(rad('CONCLUSIONS'), 'en');
    for (const title of ['Osnovni dijelovi rada', 'Dijelovi verificiranog profila']) {
      const c = checks.find((x) => x.title === title);
      expect(c.max, title).toBeGreaterThan(0);
      expect(c.earned, title).toBe(c.max);
    }
  });

  it('bez zaključka gubi bodove', async () => {
    const c = (await analiza(rad('APPENDIX'), 'en')).find((x) => x.title === 'Dijelovi verificiranog profila');
    expect(c.earned).toBeLessThan(c.max);
  });
});

describe('PBF završni: negativna kontrola', () => {
  it.each([
    ['Dominantni font', 'Times New Roman', 11],
    ['Veličina osnovnog teksta', 'Arial', 12],
  ])('%s: %s %i gubi bodove', async (title, font, sizePt) => {
    const p = { text: 'Ovo je rečenica sintetičkog teksta. '.repeat(8), font, sizePt, spacingLine: 360, jc: 'both' as const };
    const c = (await analiza(buildDocxFile({ paragraphs: Array(12).fill(p) }, 'pbf-zavrsni.docx'))).find((x) => x.title === title);
    expect(c.earned).toBeLessThan(c.max);
  });
});
