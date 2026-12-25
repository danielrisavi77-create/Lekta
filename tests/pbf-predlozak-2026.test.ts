// @vitest-environment node
/**
 * PBF diplomski, predložak iz 2026.: službeni predložak s vlastitim uputama u glavnom tekstu ne smije
 * izgubiti bod za ono što sam propisuje, pa ni za poglavlje koje zove „ZAKLJUČCI”. Odstupanja od
 * propisanog fonta i veličine mjeri `pbf-synthetic.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';

describe('PBF: službeni predložak diplomskog rada', () => {
  let checks: any[];
  const check = (title: string) => checks.find((c) => c.title === title);
  beforeAll(async () => {
    const bajtovi = new Uint8Array(readFileSync('data/sources/pbf/pbf-predlozak-diplomski-2026.docx'));
    checks = ((await analyzeFixture(new File([bajtovi], 'predlozak.docx'), { profileId: 'pbf-diplomski' })) as any).checks;
  });

  it.each([
    'Dominantni font', 'Veličina osnovnog teksta', 'Prored osnovnog teksta', 'Format stranice (A4)', 'Sadržaj dokumenta',
    'Brojevi stranica', 'Numeriranje od prve stranice Uvoda', 'Osnovni dijelovi rada', 'Dijelovi verificiranog profila',
  ])('%s: sav broj bodova', (title) => {
    expect(check(title).max).toBeGreaterThan(0);
    expect(check(title).earned).toBe(check(title).max);
  });

  it('od propisanog oblika naslova odstupa samo prazan odlomak koji predložak ima u stilu naslova', () => {
    const c = check('Oblikovanje naslova po razinama');
    expect(c.max).toBeGreaterThan(0);
    expect(c.issue.detail).toMatch(/^odlomak \d+: $/);
  });
});
