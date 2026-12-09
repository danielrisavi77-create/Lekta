/**
 * Gard za UX popravke B-03, B-09, B-10, B-11, B-12 (revizija ux/w1-landing).
 *
 * Mjeri IZVRSENO ponasanje: stranica se ucita u DOM, njezin <style> se primijeni, a presuda dolazi iz
 * izracunatog stila (getComputedStyle) i iz DOM-a (sidra, tekst bez komentara). Zakomentirano CSS
 * pravilo ili HTML komentar zato ne prolazi. Mobilni raspored se dobiva razvijanjem
 * `@media(max-width:720px)` bloka (happy-dom ne mijenja viewport). Vraca popis problema; prazan je cisto.
 * Mutacije su u `tests/gate-mutations-landing.test.ts`.
 */

export type LandingSources = { usporedba: string; benchmark: string; notFound: string };

/** Razvija `@media(max-width:720px){...}` u obicna pravila (mobilno) ili ga odbacuje (sirok zaslon). */
function flattenMedia(css: string, mobile: boolean): string {
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let out = '';
  let i = 0;
  while (i < noComments.length) {
    const at = noComments.indexOf('@media', i);
    if (at < 0) {
      out += noComments.slice(i);
      break;
    }
    out += noComments.slice(i, at);
    const open = noComments.indexOf('{', at);
    const cond = noComments.slice(at, open).replace(/\s+/g, '');
    let depth = 1;
    let j = open + 1;
    while (j < noComments.length && depth > 0) {
      if (noComments[j] === '{') depth++;
      else if (noComments[j] === '}') depth--;
      j++;
    }
    const inner = noComments.slice(open + 1, j - 1);
    if (mobile && cond.includes('(max-width:720px)')) out += inner;
    i = j;
  }
  return out;
}

function load(html: string, mobile: boolean): void {
  const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => flattenMedia(m[1], mobile)).join('\n');
  const main = /<main[\s\S]*?<\/main>/.exec(html)?.[0] ?? html.slice(html.indexOf('<body'));
  document.head.innerHTML = '';
  const st = document.createElement('style');
  st.textContent = css;
  document.head.append(st);
  document.body.innerHTML = main.replace(/<script[\s\S]*?<\/script>/g, '');
}

const cs = (sel: string) => {
  const el = document.querySelector(sel);
  return el ? getComputedStyle(el) : null;
};

export function landingUxProblems(src: LandingSources): string[] {
  const out: string[] = [];
  const pages = [
    ['usporedba', src.usporedba],
    ['benchmark', src.benchmark],
  ] as const;

  for (const [name, html] of pages) {
    load(html, false);
    if (!cs('.hero .btn-primary')?.boxShadow.includes('3px 3px 0')) out.push(`B-09 ${name}: hero primarni gumb nema pecat (sjenu)`);
    if (!cs('.cta .btn')?.boxShadow.includes('3px 3px 0')) out.push(`B-09 ${name}: zavrsni gumb nema pecat (sjenu)`);
    if (cs('.hero .paper')?.textAlign !== 'left') out.push(`B-10 ${name}: hero papir nije poravnat ulijevo`);
    if (cs('.hero .paper .backlink')?.minHeight !== '44px') out.push(`B-10 ${name}: backlink nema min-height 44px`);
    load(html, true);
    if (document.querySelector('.folio') && cs('.folio')?.position !== 'static') out.push(`B-10 ${name}: folio na mobitelu nije u toku`);
  }

  for (const [name, html] of [...pages, ['404', src.notFound]] as const) {
    load(html, false);
    const ctas = [...document.querySelectorAll('.hero-actions a.btn-primary, .cta a.btn, a.cta')];
    if (ctas.length === 0) out.push(`B-11 ${name}: nema primarnog CTA`);
    for (const a of ctas) {
      const text = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!a.hasAttribute('data-analyzer-cta') || a.getAttribute('href') !== '/#top' || !/^Provjeri rad( →)?$/.test(text)) {
        out.push(`B-11 ${name}: CTA "${text}" (${a.getAttribute('href')}) nije "Provjeri rad" na /#top s data-analyzer-cta`);
      }
    }
  }
  load(src.usporedba, false);
  const secondary = document.querySelector('.hero-actions a.btn-ghost');
  if (secondary?.getAttribute('href') !== '/landing_benchmark.html') out.push('B-11 usporedba: sekundarni CTA ne vodi na benchmark');

  const disc = (document.querySelector('p.disclaimer')?.textContent ?? '').replace(/\s+/g, ' ');
  if (!disc.includes('Navodimo javno dostupne izvore i datum provjere; cijene i uvjeti trećih strana mogu se promijeniti.')) out.push('B-03 usporedba: disclaimer nije istinit');
  if (disc.includes('ne imenovanje')) out.push('B-03 usporedba: disclaimer tvrdi da se proizvodi ne imenuju');

  const text = document.body.textContent ?? '';
  if (text.includes('T2/T3')) out.push('B-12 usporedba: vidljiva interna oznaka T2/T3');
  const planirano = [...document.querySelectorAll('.yes')].some((e) => (e.textContent ?? '').includes('Planirano'));
  if (planirano) out.push('B-12 usporedba: "Planirano" je obojeno kao "Da"');
  if (!text.includes('Planirano')) out.push('B-12 usporedba: redak "Planirano" nestao');

  return out;
}
