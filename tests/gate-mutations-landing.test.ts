import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { landingUxProblems, type LandingSources } from './helpers/landing-ux';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const REAL: LandingSources = {
  usporedba: read('landing_usporedba.html'),
  benchmark: read('landing_benchmark.html'),
  notFound: read('public/404.html'),
};

const swap = (s: string, from: string, to: string): string => {
  const next = s.replace(from, () => to);
  if (next === s) throw new Error(`mutacija ne pogadja izvor: ${from}`);
  return next;
};
/** Mutant stvarnog izvora; mijenja se samo jedna stranica. */
const mutate = (key: keyof LandingSources, fn: (s: string) => string): LandingSources => ({ ...REAL, [key]: fn(REAL[key]) });
const commentOut = (rule: string) => (s: string) => swap(s, rule, `/* ${rule} */`);

describe('landing usporedba, benchmark i 404: mutacije izvrsenog garda (B-03, B-09 do B-12)', () => {
  it('cisti baseline', () => {
    expect(landingUxProblems(REAL)).toEqual([]);
  });

  const PECAT = '.paper .btn-primary,.card .btn-primary,.cta .btn{background:var(--paper-ink);color:var(--paper);box-shadow:3px 3px 0 var(--red-deep)}';
  it('B-09: benchmark bez pravila pecata pada na oba gumba', () => {
    expect(landingUxProblems(mutate('benchmark', commentOut(PECAT)))).toEqual([
      'B-09 benchmark: hero primarni gumb nema pecat (sjenu)',
      'B-09 benchmark: zavrsni gumb nema pecat (sjenu)',
    ]);
  });

  it('B-10: poravnanje, backlink 44 px i folio na mobitelu', () => {
    expect(landingUxProblems(mutate('usporedba', commentOut('.hero .paper{text-align:left}')))).toEqual([
      'B-10 usporedba: hero papir nije poravnat ulijevo',
    ]);
    expect(landingUxProblems(mutate('benchmark', (s) => swap(s, 'min-height:44px', 'min-height:20px')))).toEqual([
      'B-10 benchmark: backlink nema min-height 44px',
    ]);
    expect(
      landingUxProblems(mutate('usporedba', (s) => swap(s, '.hero .paper .folio{position:static;display:block;margin:0 0 6px}', ''))),
    ).toEqual(['B-10 usporedba: folio na mobitelu nije u toku']);
  });

  it('B-11: stari naziv, stara meta, nedostaje data-analyzer-cta, stari sekundarni CTA', () => {
    expect(landingUxProblems(mutate('notFound', (s) => swap(s, 'Provjeri rad &rarr;', 'Natrag na provjeru rada &rarr;')))).toEqual([
      'B-11 404: CTA "Natrag na provjeru rada →" (/#top) nije "Provjeri rad" na /#top s data-analyzer-cta',
    ]);
    expect(
      landingUxProblems(mutate('benchmark', (s) => swap(s, '<a class="btn btn-primary" data-analyzer-cta href="/#top">', '<a class="btn btn-primary" data-analyzer-cta href="/">'))),
    ).toEqual(['B-11 benchmark: CTA "Provjeri rad →" (/) nije "Provjeri rad" na /#top s data-analyzer-cta']);
    expect(
      landingUxProblems(mutate('usporedba', (s) => swap(s, '<a class="btn" data-analyzer-cta href="/#top">', '<a class="btn" href="/#top">'))),
    ).toEqual(['B-11 usporedba: CTA "Provjeri rad →" (/#top) nije "Provjeri rad" na /#top s data-analyzer-cta']);
    expect(
      landingUxProblems(mutate('usporedba', (s) => swap(s, 'href="/landing_benchmark.html">Pogledaj primjer provjere', 'href="citat.html">Pogledaj primjer provjere'))),
    ).toEqual(['B-11 usporedba: sekundarni CTA ne vodi na benchmark']);
  });

  it('B-03: stari lazni disclaimer pada; HTML komentar s istinitom recenicom ne spasava', () => {
    const OLD = 'Tvrdnje o drugim pristupima su opisi kategorija, ne imenovanje pojedinih proizvoda.';
    const NEW = 'Navodimo javno dostupne izvore i datum provjere; cijene i uvjeti trećih strana mogu se promijeniti.';
    expect(landingUxProblems(mutate('usporedba', (s) => swap(s, NEW, OLD)))).toEqual([
      'B-03 usporedba: disclaimer nije istinit',
      'B-03 usporedba: disclaimer tvrdi da se proizvodi ne imenuju',
    ]);
    expect(landingUxProblems(mutate('usporedba', (s) => swap(s, NEW, `<!-- ${NEW} -->`)))).toEqual([
      'B-03 usporedba: disclaimer nije istinit',
    ]);
  });

  it('B-12: vracena oznaka T2/T3 i zeleno "Planirano"', () => {
    expect(
      landingUxProblems(mutate('usporedba', (s) => swap(s, 'Planirano za verificirane profile', 'Planirano za verificirane (T2/T3) profile'))),
    ).toEqual(['B-12 usporedba: vidljiva interna oznaka T2/T3']);
    expect(
      landingUxProblems(mutate('usporedba', (s) => swap(s, '<td class="lekta">Planirano za', '<td class="lekta"><span class="yes">Planirano</span> za'))),
    ).toEqual(['B-12 usporedba: "Planirano" je obojeno kao "Da"']);
  });
});
