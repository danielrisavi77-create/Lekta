import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { citatiLandingProblems } from './helpers/citati-landing-guard';

// Mutira IZVOR (kopija HTML-a u memoriji, repozitorij se ne dira) i trazi tocan popis problema.
const src = readFileSync(join(__dirname, '..', 'citati-i-literatura.html'), 'utf8').replace(/\r\n/g, '\n');

function mutate(from: string | RegExp, to: string): string {
  const out = src.replace(from, to);
  expect(out, 'sentinel: mutacija nije nista promijenila').not.toBe(src);
  return out;
}

const FINAL_CTA = /(<div class="cta">[\s\S]*?<a class=")btn btn-primary(" data-analyzer-cta)/;

describe('gate-mutations: citati-i-literatura.html', () => {
  it('baseline je cist', () => {
    expect(citatiLandingProblems(src)).toEqual([]);
  });

  it('zavrsni CTA bez btn-primary', () => {
    const m = src.replace(FINAL_CTA, (_a, x, y) => x + 'btn' + y);
    expect(m).not.toBe(src);
    expect(citatiLandingProblems(m)).toEqual(['C-08: CTA 2 nije btn btn-primary']);
  });

  it('gola "/" umjesto /#top na hero CTA-u', () => {
    const m = mutate(/(<a class="btn btn-primary" data-analyzer-cta href=")[^"]+"/, '$1/"');
    expect(citatiLandingProblems(m)).toEqual(['C-04: CTA 1 nema /#top s utm oznakom', 'C-04: gola "/" poveznica']);
  });

  it('vracena tvrdnja "Red velicine jeftinije"', () => {
    const m = mutate('<h2>Tri koraka, sve lokalno</h2>', '<h2>Red veličine jeftinije od ljudskog formatiranja</h2>');
    expect(citatiLandingProblems(m)).toEqual(['C-05: red velicine', 'C-05: jeftinije']);
  });

  it('vracena rucna cijena', () => {
    const m = mutate('Besplatno tijekom bete, bez registracije', 'Seminarski 3,99 EUR, bez registracije');
    expect(citatiLandingProblems(m)).toEqual(['C-05: EUR', 'C-05: iznos']);
  });

  it('vracen folio', () => {
    const m = mutate('<span class="eyebrow">', '<span class="folio">Lekta</span><span class="eyebrow">');
    expect(citatiLandingProblems(m)).toEqual(['C-06: folio']);
  });

  it('backlink opet unutar kartice', () => {
    const m = mutate(/<div class="hero-back">(<a class="backlink"[^>]*>[^<]*<\/a>)<\/div>\s*<div class="paper">/, '<div class="paper">$1');
    expect(citatiLandingProblems(m)).toEqual(['C-06: backlink nije iznad kartice']);
  });

  it('vracen border-left na .pillar', () => {
    const m = mutate('.pillar{background:var(--panel);border:1px solid var(--line);border-radius:2px', '.pillar{border-left:3px solid var(--brand);background:var(--panel);border:1px solid var(--line);border-radius:2px');
    expect(citatiLandingProblems(m)).toEqual(['C-07: border-left']);
  });

  it('vracen radius 12px na .btn', () => {
    const m = mutate('.btn{border:0;border-radius:2px', '.btn{border:0;border-radius:12px');
    expect(citatiLandingProblems(m)).toEqual(['C-07: radius 12px']);
  });

  it('FAQ opet ispod zavrsnog CTA-a', () => {
    const faq = src.match(/<section class="section faq-section">[\s\S]*?<\/section>\n/)?.[0] ?? '';
    expect(faq).not.toBe('');
    const m = src.replace(faq, '').replace('</main>', faq + '</main>');
    expect(citatiLandingProblems(m)).toEqual(['C-08: FAQ nije prije zavrsnog CTA-a', 'C-08: FAQ iza CTA-a']);
  });
});
