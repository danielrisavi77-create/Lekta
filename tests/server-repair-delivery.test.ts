/**
 * Serverski put popravka: isporuka nakon provjere i T69 izvjestaj (src/ui/server-repair-delivery.ts).
 *
 * Redoslijed u toku panela (isporuka tek nakon detectPassRegressions) cuva
 * tests/repair-delivery-order.test.ts; ovdje se izvrsava sto sucelje u kojem stanju nudi.
 */
import { describe, expect, it } from 'vitest';
import { SERVER_DELIVERY_PENDING_HTML, renderServerRepairDelivery, serverNoChangeSummaryHtml, serverRepairDeliveryHtml, serverRepairReportHtml } from '../src/ui/server-repair-delivery';

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function render(html: string): HTMLElement {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el;
}

describe('serverRepairDeliveryHtml', () => {
  it('provjereno bez regresije: popravljeni je glavna ponuda', () => {
    const el = render(serverRepairDeliveryHtml({ kind: 'verified', regressions: 0 }));
    const fixed = el.querySelector('[data-repair-download]');
    expect(fixed?.className).toBe('btn btn-primary');
    expect(fixed?.textContent).toBe('Preuzmi popravljeni dokument');
    expect(el.querySelector('[data-repair-original]')).toBeNull();
  });

  it('provjereno s regresijom: popravljeni ostaje, ali kao sporedan izbor', () => {
    const el = render(serverRepairDeliveryHtml({ kind: 'verified', regressions: 2 }));
    const fixed = el.querySelector('[data-repair-download]');
    expect(fixed?.className).toBe('btn btn-secondary btn-sm');
    expect(fixed?.textContent).toBe('Ipak preuzmi popravljeni dokument');
  });

  it('provjera nije uspjela: posteno stanje, oba dokumenta, nijedan nije preporucen', () => {
    const el = render(serverRepairDeliveryHtml({ kind: 'unverified' }));
    expect(el.textContent).toContain('Provjeru popravljenog dokumenta nije bilo moguće dovršiti.');
    expect(el.textContent).not.toContain('preuzet');
    const fixed = el.querySelector('[data-repair-download]');
    const original = el.querySelector('[data-repair-original]');
    expect(fixed?.className).toBe('btn btn-secondary');
    expect(original?.className).toBe('btn btn-secondary');
    expect(el.querySelector('.btn-primary')).toBeNull();
  });
});

describe('serverRepairReportHtml (T69)', () => {
  const labelOf = (id: string) => ({ 'final-document-inspector': 'Zavrsna provjera dokumenta', margins: 'Margine' } as Record<string, string>)[id] ?? id;

  it('namjerno preskocena akcija i uklonjeni dio paketa su u izvjestaju', () => {
    const el = render(serverRepairReportHtml({
      changelog: [{ ruleId: 'margins', afterLabel: '2,5 cm' }],
      skipped: ['final-document-inspector'],
      skippedReasons: { 'final-document-inspector': 'already-ok' },
      skippedActions: { 'final-document-inspector': ['komentari nisu uklonjeni'] },
      removedPackageParts: ['word/comments.xml'],
    }, labelOf, esc));
    expect(el.querySelector('[data-repair-skipped-actions]')?.textContent).toBe('Nije provedeno: Zavrsna provjera dokumenta: komentari nisu uklonjeni.');
    expect(el.querySelector('[data-repair-removed-parts]')?.textContent).toContain('word/comments.xml');
    // Stavka s preskocenom akcijom NIJE "vec uskladjena" (T65 krug 3).
    expect(el.textContent).not.toContain('Već usklađeno');
  });

  it('NEGATIVNA KONTROLA: bez skippedActions ista stavka je "vec uskladjeno", bez napomene', () => {
    const el = render(serverRepairReportHtml({
      changelog: [],
      skipped: ['final-document-inspector'],
      skippedReasons: { 'final-document-inspector': 'already-ok' },
    }, labelOf, esc));
    expect(el.textContent).toContain('Već usklađeno, nije trebalo mijenjati: Zavrsna provjera dokumenta.');
    expect(el.querySelector('[data-repair-skipped-actions]')).toBeNull();
    expect(el.querySelector('[data-repair-removed-parts]')).toBeNull();
  });

  it('preskoceno bez razloga ide u "nije primijenjeno"', () => {
    const el = render(serverRepairReportHtml({ changelog: [], skipped: ['margins'] }, labelOf, esc));
    expect(el.textContent).toBe('Nije primijenjeno: Margine.');
  });
});

describe('serverNoChangeSummaryHtml (T69: naslov kao na lokalnom putu)', () => {
  const labelOf = (id: string) => ({ tablice: 'Tablice', margins: 'Margine' } as Record<string, string>)[id] ?? id;
  const headline = (html: string) => render(html).querySelector('strong')?.textContent;

  it('samo namjerno preskocena akcija: naslov ne tvrdi da izmjene nisu bile potrebne', () => {
    const html = serverNoChangeSummaryHtml({
      changelog: [],
      skipped: ['tablice'],
      skippedReasons: { tablice: 'already-ok' },
      skippedActions: { tablice: ['ujednačavanje stupaca preskočeno (spojene ćelije)'] },
    }, labelOf, esc);
    expect(headline(html)).toBe('Nijedna izmjena nije primijenjena, a dio odabranog nije proveden.');
    expect(render(html).querySelector('[data-repair-skipped-actions]')?.textContent).toBe('Nije provedeno: Tablice: ujednačavanje stupaca preskočeno (spojene ćelije).');
  });

  it('NEGATIVNA KONTROLA: bez skippedActions sve vec uskladjeno ima pozitivan naslov', () => {
    const html = serverNoChangeSummaryHtml({ changelog: [], skipped: ['tablice'], skippedReasons: { tablice: 'already-ok' } }, labelOf, esc);
    expect(headline(html)).toBe('Odabrano je već usklađeno, nije bilo potrebno ništa mijenjati.');
    expect(render(html).querySelector('[data-repair-skipped-actions]')).toBeNull();
  });

  it('stavka bez razloga: naslov kaze da nista nije bilo moguce primijeniti', () => {
    expect(headline(serverNoChangeSummaryHtml({ changelog: [], skipped: ['margins'] }, labelOf, esc))).toBe('Nijedan odabrani popravak nije bilo moguće automatski primijeniti.');
  });
});

describe('renderServerRepairDelivery', () => {
  function summaryWith(extra: string): HTMLElement {
    const el = document.createElement('div');
    el.innerHTML = `<strong>Popravljeno</strong>${SERVER_DELIVERY_PENDING_HTML}${extra}`;
    return el;
  }

  it('prije isporuke u sazetku nema gumba za preuzimanje', () => {
    expect(summaryWith('').querySelector('[data-repair-download]')).toBeNull();
  });

  it('uz regresiju zice sporedni popravljeni i izvornik iz bloka regresije', () => {
    const el = summaryWith('<div><button data-repair-original>Preuzmi izvorni dokument</button></div>');
    const calls: string[] = [];
    renderServerRepairDelivery(el, { kind: 'verified', regressions: 1 }, { fixed: () => calls.push('fixed'), original: () => calls.push('original') });
    el.querySelector<HTMLButtonElement>('[data-repair-download]')!.click();
    el.querySelector<HTMLButtonElement>('[data-repair-original]')!.click();
    expect(calls).toEqual(['fixed', 'original']);
    expect(el.textContent).not.toContain('Preuzimanje će biti ponuđeno');
  });

  it('pad provjere: oba gumba su ozicena', () => {
    const el = summaryWith('');
    const calls: string[] = [];
    renderServerRepairDelivery(el, { kind: 'unverified' }, { fixed: () => calls.push('fixed'), original: () => calls.push('original') });
    for (const b of Array.from(el.querySelectorAll<HTMLButtonElement>('button'))) b.click();
    expect(calls).toEqual(['fixed', 'original']);
  });
});
