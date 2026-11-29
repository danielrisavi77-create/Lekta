// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { freeToolsProblems } from './helpers/free-tools-consistency';

/**
 * Besplatni alati: dosljednost, kanon i istinite tvrdnje (revizija UX, nalazi C-01, C-02, C-03,
 * C-09, C-11, C-14, C-16, C-19). Cita izvor stranica kao tekst; ponasanje u pregledniku mjeri
 * `tests/ux/`.
 */
const read = (f: string): string => readFileSync(path.join(process.cwd(), f), 'utf8').replace(/\r\n/g, '\n');
const ALATI = ['citat.html', 'literatura.html', 'naslovnica.html', 'izjava.html', 'kartice.html'] as const;
const CSS = read('src/shared/tool-page.css');

it('gard (helper) nad stvarnim izvorom je cist; mutacije su u gate-mutations-free-tools.test.ts', () => {
  expect(freeToolsProblems(read)).toEqual([]);
});

function jsonLd(html: string, type: string): any {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  return blocks.find((b) => b['@type'] === type);
}

describe('C-01: povratak s alata vodi na hub', () => {
  it.each(ALATI)('%s: backlink je "Svi alati" i vodi na /alati.html', (page) => {
    const m = read(page).match(/<a class="backlink" href="([^"]*)">([^<]*)<\/a>/);
    expect(m, page).not.toBeNull();
    expect(m![1]).toBe('/alati.html');
    expect(m![2]).toContain('Svi alati');
    expect(m![2]).not.toContain('Natrag na Lektu');
  });
  it('hub zadrzava "Natrag na Lektu" na pocetnu', () => {
    expect(read('alati.html')).toContain('<a class="backlink" href="/#top">&larr; Natrag na Lektu</a>');
  });
});

describe('C-02 i C-03: hub pokazuje alate prvi i broji ih istinito', () => {
  const html = read('alati.html');
  const cards = [...html.matchAll(/<a class="tool-card" href="([^"]+)"/g)].map((m) => m[1]);
  it('mreza alata dolazi prije uvodnih kartica', () => {
    expect(html.indexOf('class="tools-grid"')).toBeGreaterThan(0);
    expect(html.indexOf('class="tools-grid"')).toBeLessThan(html.indexOf('class="premium-tool-index"'));
  });
  it('broj kartica, JSON-LD popis i tvrdnja "Pet" se podudaraju', () => {
    const items = jsonLd(html, 'CollectionPage').mainEntity.itemListElement.map((i: any) => i.url.split('/').pop());
    expect(cards.length).toBe(5);
    expect(items).toEqual(cards);
    expect(html).not.toContain('05 lokalnih');
    expect(html).toContain('Pet brzih alata');
  });
  it('nema drugog popisa alata "Koji alat kada?", a "Treba ti kad:" stoji u svakoj kartici', () => {
    expect(html).not.toContain('Koji alat kada');
    expect(html).not.toContain('pick-list');
    expect((html.match(/Treba ti kad:/g) || []).length).toBe(cards.length);
  });
  it('privatnost: Crossref iznimka je u uvodu huba, ne samo u FAQ-u', () => {
    const lead = html.match(/<p class="lead">([^<]*)<\/p>/)![1];
    expect(lead).toContain('Crossref');
    expect(html).toContain('Bez uploadanja dokumenta.');
    expect(html).not.toContain('Bez uploadanja.<br>');
  });
  it('podnozje: "Automatska provjera je lokalna" (D-03)', () => {
    expect(html).toContain('Automatska provjera je lokalna, u tvom pregledniku');
    expect(html).not.toContain('>Provjera je lokalna, u tvom pregledniku');
  });
});

describe('C-09: napomena nema bocni akcent', () => {
  it('tool-page.css: .note je blok s crtom iznad, bez border-left', () => {
    const rule = CSS.match(/(^|\n)\.note\{([^}]*)\}/)![2];
    expect(rule).toContain('border-top:1px solid');
    expect(rule).not.toContain('border-left');
  });
  it.each(['alati.html', ...ALATI])('%s nema lokalni border-left na .note niti crvenu napomenu', (page) => {
    const html = read(page);
    expect(html).not.toMatch(/\.note\s*\{[^}]*border-left/);
    expect(html).not.toMatch(/\.note[^{]*\{[^}]*border-left-color/);
  });
  it.each(ALATI)('%s: oznaka napomene je mono klasa', (page) => {
    const html = read(page);
    expect(html).not.toContain('<b>Napomena:</b>');
    expect(html).toContain('class="note-label">Napomena</b>');
  });
});

describe('C-11: naslovnica ne tvrdi broj sluzbenih rasporeda', () => {
  const html = read('naslovnica.html');
  const lead = html.match(/<p class="lead">([\s\S]*?)<\/p>/)![1];
  it('uvod nema rucno upisan broj ni "sluzbeni raspored za"', () => {
    expect(lead).not.toMatch(/\d{2,}/);
    expect(lead).not.toContain('Prepoznaje službeni raspored');
    expect(lead).toContain('izveden iz službenih uputa ili javnih radova');
    expect(lead).toContain('id="tp-coverage-count"');
  });
  it('broj puni skripta iz podataka (predlozaka), ne iz HTML-a', () => {
    const ts = read('src/tools/naslovnica-page.ts');
    expect(ts).toMatch(/new Set\(TITLE_PAGE_TEMPLATES\.map/);
  });
});

describe('C-14: mete na mobitelu', () => {
  it('backlink ima min-height 44px', () => {
    expect(CSS).toMatch(/\.backlink\{[^}]*min-height:44px/);
  });
  it('poveznice u retku "sibling" imaju padding mete na uskom zaslonu', () => {
    expect(CSS).toMatch(/@media\(max-width:640px\)\{\.hero \.sibling a\{display:inline-block;padding:12px 6px\}\}/);
  });
});

describe('C-16: citat prvi ekran', () => {
  const html = read('citat.html');
  it('uvod je jedna rečenica bez Crossref iznimke; iznimka stoji uz polje DOI', () => {
    const lead = html.match(/<p class="lead">([^<]*)<\/p>/)![1];
    expect(lead).not.toContain('Crossref');
    expect((lead.match(/\./g) || []).length).toBe(1);
    expect(html).toMatch(/id="f-doi-note">[^<]*Crossref/);
  });
  it('select se skracuje elipsom umjesto da se reze', () => {
    expect(CSS).toMatch(/\.field select\{[^}]*text-overflow:ellipsis/);
  });
});

describe('C-19: brojac kartica ne obecava tocan broj recenica', () => {
  const html = read('kartice.html');
  it('FAQ (HTML i JSON-LD) ne odgovara "Da." i kaze da je broj procjena', () => {
    expect(html).not.toContain('Broji li se točno broj rečenica');
    expect(html).not.toMatch(/<p>Da\. Brojač prepoznaje/);
    const faq = jsonLd(html, 'FAQPage').mainEntity.find((q: any) => /rečenica/.test(q.name));
    expect(faq.name).toContain('Koliko je točan broj rečenica');
    expect(faq.acceptedAnswer.text).toContain('procjena');
    expect(faq.acceptedAnswer.text).not.toMatch(/^Da\./);
    expect(html).toContain(faq.acceptedAnswer.text);
  });
  it('opis stranica kaze da prazan unos pokazuje 0 (kao prikaz)', () => {
    expect(html).toContain('prazan unos pokazuje 0');
  });
});
