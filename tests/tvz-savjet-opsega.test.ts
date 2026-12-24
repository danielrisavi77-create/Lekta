// @vitest-environment node
/**
 * TVZ: Pravilnik o studiranju (čl. 47. st. 7.) propisuje samo najmanji opseg "od uvoda do zaključka".
 * Taj raspon Lekta ne mjeri: zahtjev stoji kao tekst, bez provjere opsega i bez ijednog boda za
 * oblikovanje, a student mora vidjeti da za ostalo nema pravila ustanove. Radovi su izmišljeni.
 */
import { describe, expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';

const OBLIKOVANJE = ['Dominantni font', 'Veličina osnovnog teksta', 'Prored osnovnog teksta', 'Margine dokumenta', 'Poravnanje osnovnog teksta'];

describe.each<[string, number]>([['tvz-zavrsni', 25], ['tvz-diplomski', 45]])('%s', (id, najmanje) => {
  it('zahtjev za opsegom je tekst, bez mjerenja i bodova', async () => {
    const profil = resolveProfile(id);
    expect(profil.facts[0]).toContain(`najmanje ${najmanje} stranica od uvoda do zaključka`);
    expect(profil.facts[0]).toContain('Lekta taj raspon ne mjeri');
    expect(profil.facts[1]).toContain('ne propisuje font');
    const p: ParaSpec = { text: 'Ovo je izmišljena rečenica o izmišljenom sklopu. '.repeat(6), font: 'Verdana', sizePt: 9, jc: 'left', spacingLine: 240 };
    const r = await analyzeFixture(buildDocxFile({ paragraphs: [{ text: '1. Uvod', styleId: 'Heading1' }, ...Array(12).fill(p)], marginsCm: { top: 2, right: 2, bottom: 2, left: 2 } }, 'x.docx'), { profileId: id }) as any;
    expect(r.checks.some((c: any) => c.title === 'Opseg u stranicama')).toBe(false);
    for (const naslov of OBLIKOVANJE) {
      const c = r.checks.find((x: any) => x.title === naslov);
      expect(c, naslov).toBeDefined();
      expect(c.max, naslov).toBe(0);
    }
  });
});
