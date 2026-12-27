import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { presudiNavod } from '../scripts/svijet-crawler/potvrdi.mjs';

const TEKST = 'Članak 4. Rad se piše fontom Times New Roman,\n veličine 12, uz prored 1,5.';

describe('potvrda upute bez covjeka', () => {
  it('potvrduje navod koji doslovno stoji u izvoru, bez obzira na prijelom retka', () => {
    expect(presudiNavod('fontom Times New Roman, veličine 12', TEKST)).toBe('potvrdeno');
  });

  it('ne potvrduje drugu brojku, skracen navod ni prazan navod', () => {
    expect(presudiNavod('fontom Times New Roman, veličine 11', TEKST)).toBe('navoda nema');
    expect(presudiNavod('Rad se piše ... veličine 12', TEKST)).toBe('navoda nema');
    for (const prazno of ['', undefined, ' ... ', 'veličine 12']) expect(presudiNavod(prazno, TEKST)).toBe('bez navoda');
  });
});

describe('potvrdeni popisi u repou', () => {
  const mapa = 'discovery/svijet/upute';
  it.each(readdirSync(mapa))('%s: svaka uputa ima navod, otisak i jedinu adresu', (f) => {
    const { potvrdio, upute } = JSON.parse(readFileSync(`${mapa}/${f}`, 'utf8'));
    expect(potvrdio).toBe('agent i skripta');
    expect(upute.length).toBeGreaterThan(0);
    for (const u of upute) {
      expect(presudiNavod(u.navod, u.navod), u.url).toBe('potvrdeno');
      expect(u.sha256, u.url).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(new Set(upute.map((u: { url: string }) => u.url)).size).toBe(upute.length);
  });
});
