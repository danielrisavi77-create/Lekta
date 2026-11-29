import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Revizija C-04..C-08: citati-i-literatura.html je landing koji vodi u glavnu analizu, bez
// neutemeljenih tvrdnji, bez rucnih cijena i bez odstupanja od kanona (border-left, radius).
const html = readFileSync(join(__dirname, '..', 'citati-i-literatura.html'), 'utf8').replace(/\r\n/g, '\n');
const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
const main = html.match(/<main[\s\S]*?<\/main>/)?.[0] ?? '';
const EM_EN = new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']');

describe('citati-i-literatura.html landing', () => {
  it('sentinel: stranica ima stil i main', () => {
    expect(style.length).toBeGreaterThan(500);
    expect(main.length).toBeGreaterThan(500);
  });

  it('C-04: svi CTA-ovi na analizu imaju data-analyzer-cta i vode na /#top (ne na golu "/")', () => {
    const ctas = [...main.matchAll(/<a\b[^>]*data-analyzer-cta[^>]*>/g)].map((m) => m[0]);
    expect(ctas).toHaveLength(2);
    for (const a of ctas) {
      const href = a.match(/href="([^"]+)"/)?.[1] ?? '';
      expect(href).toMatch(/^\/\?utm_source=alat_citati_literatura&utm_medium=organic&utm_campaign=free_tool#top$/);
    }
    expect(main).not.toMatch(/href="\/"/);
    expect(main).toContain('Provjeri rad &rarr;');
  });

  it('C-04: korak 1 ne obecava dropzone kojeg na stranici nema', () => {
    expect(main).not.toMatch(/Povuci \.docx|Učitaj \.docx i/);
    expect(main).not.toMatch(/type="file"|dropzone/i);
  });

  it('C-05: nema neutemeljenih tvrdnji, rucnih cijena ni miješanja naziva statusa', () => {
    for (const re of [/Red veličine/, /jeftinije od ljudskog/, /100\+/, /Čest razlog/, /lektura obično/, /soft-launch/i, /teaser/i, /uskoro/i, /\bEUR\b/, /\d+,\d{2}\s*(€|EUR)/, /class="fee-row"/]) {
      expect(main, String(re)).not.toMatch(re);
    }
    expect(main).toContain('href="/saznaj-vise/#cjenik"');
    expect(main).toContain('Besplatno tijekom bete');
  });

  it('C-05: disclaimer ne tvrdi nepostojece usporedbe niti imenuje proizvode', () => {
    const d = main.match(/<p class="disclaimer">([\s\S]*?)<\/p>/)?.[1] ?? '';
    expect(d).not.toBe('');
    expect(d).not.toMatch(/imenovanje/);
    expect(d).not.toMatch(/drugim pristupima/);
  });

  it('C-06: nema folija, backlink je izvan kartice, nema bočne crte ni dijagonalnog ukrasa', () => {
    expect(main).not.toContain('class="folio"');
    expect(style).not.toMatch(/\.folio/);
    expect(style).not.toMatch(/\.paper:before/);
    expect(main).toMatch(/<div class="hero-back"><a class="backlink"[^>]*>[^<]*<\/a><\/div>\s*<div class="paper">/);
    expect(style).toMatch(/main\[data-premium-surface\] \.hero::after\{display:none\}/);
    expect(style).toMatch(/\.backlink\{[^}]*min-height:44px/);
  });

  it('C-07: nijedan border-left akcent i nijedan radius veći od 2px u CSS-u stranice', () => {
    expect(style).not.toMatch(/border-left/);
    for (const m of style.matchAll(/border-radius:\s*(\d+)px/g)) {
      expect(Number(m[1]), m[0]).toBeLessThanOrEqual(2);
    }
  });

  it('C-07: "Kako radi" je jedan numeriran popis, ne druga mreža kartica', () => {
    expect(main.match(/class="pillars"/g)).toHaveLength(1);
    expect(main.match(/<article class="pillar">/g)).toHaveLength(3);
    expect(main).toMatch(/<ol class="steps card">[\s\S]*<li>[\s\S]*<li>[\s\S]*<li>[\s\S]*<\/ol>/);
  });

  it('C-08: FAQ stoji prije završnog CTA-a, a CTA je zadnji sadržaj prije podnožja', () => {
    const faq = main.indexOf('class="section faq-section"');
    const cta = main.indexOf('<div class="cta">');
    expect(faq).toBeGreaterThan(-1);
    expect(cta).toBeGreaterThan(faq);
    expect(main.indexOf('</details>', cta)).toBe(-1);
    expect(main).toMatch(/class="btn btn-primary" data-analyzer-cta/);
    expect(main).not.toMatch(/<a class="btn" /);
  });

  it('kanon: bez em i en crtica', () => {
    expect(html).not.toMatch(EM_EN);
  });
});
