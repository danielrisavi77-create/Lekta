import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Revizija ux/w1-landing: B-03, B-09, B-10, B-11, B-12. Svaki redak pada bez svog popravka.
const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const usporedba = read('landing_usporedba.html');
const benchmark = read('landing_benchmark.html');
const notFound = read('public/404.html');

function primaryCtas(html: string): string[] {
  return [...html.matchAll(/<a class="(?:btn btn-primary|btn|cta)"([^>]*)>([^<]*)/g)].map((m) => m[0]);
}

describe('landing usporedba, benchmark i 404', () => {
  it('B-03: disclaimer ne tvrdi da stranica ne imenuje proizvode', () => {
    expect(usporedba).not.toContain('ne imenovanje pojedinih proizvoda');
    expect(usporedba).toContain('Navodimo javno dostupne izvore i datum provjere; cijene i uvjeti trećih strana mogu se promijeniti.');
  });

  it('B-09: benchmark ima isti pecat primarnog i zavrsnog gumba kao usporedba', () => {
    const rule = '.paper .btn-primary,.card .btn-primary,.cta .btn{background:var(--paper-ink);color:var(--paper);box-shadow:3px 3px 0 var(--red-deep)}';
    expect(usporedba).toContain(rule);
    expect(benchmark).toContain(rule);
  });

  it('B-10: hero papir je poravnan ulijevo, a folio na mobitelu ne lijepi backlink', () => {
    for (const html of [usporedba, benchmark]) {
      expect(html).toContain('.hero .paper{text-align:left}');
      expect(html).toMatch(/\.hero \.paper \.backlink\{[^}]*min-height:44px/);
    }
    expect(usporedba).toContain('.hero .paper .folio{position:static;display:block');
  });

  it('B-11: jedan naziv "Provjeri rad" i jedna meta /#top s data-analyzer-cta', () => {
    for (const [name, html] of [['usporedba', usporedba], ['benchmark', benchmark], ['404', notFound]] as const) {
      const ctas = primaryCtas(html);
      expect(ctas.length, name).toBeGreaterThan(0);
      for (const c of ctas) {
        expect(c, name).toContain('data-analyzer-cta href="/#top"');
        expect(c, name).toMatch(/>Provjeri rad (&rarr;)?$/);
      }
    }
    expect(usporedba).not.toContain('Isprobaj citat generator');
    expect(usporedba).toContain('href="/landing_benchmark.html">Pogledaj dokaz</a>');
  });

  it('B-12: nema interne oznake T2/T3 i "Planirano" nije obojeno kao "Da"', () => {
    expect(usporedba).not.toContain('T2/T3');
    expect(usporedba).not.toMatch(/class="yes">Planirano/);
    expect(usporedba).toContain('Planirano za verificirane profile, kad naplata krene');
  });
});
