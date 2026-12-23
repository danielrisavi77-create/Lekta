/**
 * DOHVAT LIJENOG DIJELA RADNE POVRSINE (`result-parts.ts`), s oporavkom kad dohvat padne.
 *
 * Dva razloga zbog kojih dio ne stigne: prekid mreze i nova objava (stari komad vise ne postoji na
 * posluzitelju). Neuspjeh se zato NE pamti, pa ponovni pokusaj stvarno ide na mrezu; za drugi
 * razlog pomaze samo osvjezavanje stranice, koje poruka nudi od drugog pokusaja nadalje.
 *
 * Izracunat rezultat se pri tom ne baca: `ponovi` ga drzi u zatvorenju pozivatelja.
 */
import type { ResultParts } from './result-parts';

export const PORUKA_DIO_NIJE_UCITAN = 'Prikaz rezultata nije se učitao, vjerojatno zbog prekida mreže. Rad je i dalje ovdje, a analiza je gotova.';
export const PORUKA_PRIMJER_NIJE_UCITAN = 'Primjer rezultata nije se učitao, vjerojatno zbog prekida mreže.';
export const PORUKA_PRIJEM_NIJE_UCITAN = 'Provjera dokumenta nije se učitala, vjerojatno zbog prekida mreže. Rad ne moraš ponovno birati, samo pokušaj ponovno. Osvježi stranicu ako ni to ne uspije.';
export const PORUKA_REZULTAT_SE_PRIPREMA = 'Analiza je gotova. Rezultat se priprema.';
const PORUKA_NOVA_OBJAVA = ' Možda je objavljena nova verzija Lekte. Nakon osvježavanja po potrebi ponovno odaberi rad.';

/** Dohvat koji pamti uspjeh i zajednicki let, a nikad neuspjeh. */
export function createPartLoader<T>(dohvati: () => Promise<T>): { load: () => Promise<T>; prefetch: () => void } {
  let uTijeku: Promise<T> | null = null;
  const load = (): Promise<T> => {
    if (!uTijeku) {
      const ovaj = dohvati();
      uTijeku = ovaj;
      ovaj.catch(() => { if (uTijeku === ovaj) uTijeku = null; });
    }
    return uTijeku;
  };
  // Dohvat unaprijed ne javlja pad: korisnik jos nista nije zatrazio, a `load` ce pokusati ponovno.
  return { load, prefetch: () => { load().catch(() => {}); } };
}

const dijelovi = createPartLoader<ResultParts>(() => import('./result-parts').then((m) => m.resultParts));
export const loadResultParts = dijelovi.load;
export const prefetchResultParts = dijelovi.prefetch;

let uzastopnih = 0;

const izgubljenFokus = (doc: Document): boolean => {
  const a = doc.activeElement;
  return !a || a === doc.body || !!a.closest('.hidden') || a.checkVisibility?.() === false;
};

/** Element s fokusom vise se ne vidi: fokus preuzima prikaz `id`, da ne padne na `body`. */
export function keepFocus(id: string, doc: Document = document): void {
  const cilj = doc.getElementById(id);
  if (!cilj || !izgubljenFokus(doc)) return;
  cilj.tabIndex = -1;
  cilj.focus({ preventScroll: true });
}

/**
 * Trajna poruka u `#dropError` s ponovnim pokusajem; od drugog pada nudi i osvjezavanje stranice.
 * Dok ponovni pokusaj traje, poruka to govori, a gumb ostaje na mjestu i zadrzava fokus.
 */
export function showPartFailure(poruka: string, ponovi: () => void, doc: Document = document): void {
  const okvir = doc.getElementById('dropError');
  if (!okvir) return;
  uzastopnih += 1;
  const gumb = (natpis: string, oznaka: string, klik: () => void): HTMLButtonElement => {
    const el = doc.createElement('button');
    el.type = 'button';
    el.className = 'btn btn-secondary btn-sm';
    el.setAttribute(oznaka, '');
    el.style.margin = '8px 8px 0 0';
    el.textContent = natpis;
    el.addEventListener('click', klik);
    return el;
  };
  const tekst = doc.createElement('span');
  tekst.style.display = 'block';
  tekst.textContent = poruka + (uzastopnih > 1 ? PORUKA_NOVA_OBJAVA : '');
  const pokusaj = gumb('Pokušaj ponovno', 'data-part-retry', () => {
    if (pokusaj.getAttribute('aria-disabled') === 'true') return;
    pokusaj.setAttribute('aria-disabled', 'true');
    pokusaj.textContent = 'Učitavam…';
    tekst.textContent = 'Ponovno učitavam, pričekaj trenutak.';
    okvir.querySelector('[data-part-reload]')?.remove();
    doc.getElementById('dropzone')?.classList.remove('has-error');
    ponovi();
    keepFocus('wizardView', doc);
  });
  okvir.replaceChildren(tekst, pokusaj);
  if (uzastopnih > 1) okvir.append(gumb('Osvježi stranicu', 'data-part-reload', () => doc.defaultView?.location.reload()));
  okvir.classList.remove('hidden');
  doc.getElementById('dropzone')?.classList.add('has-error');
  if (izgubljenFokus(doc)) pokusaj.focus({ preventScroll: true });
}

/** Mice samo ovu poruku; ostale poruke o dokumentu u istom okviru ostaju. */
export function clearPartFailure(doc: Document = document): void {
  const okvir = doc.getElementById('dropError');
  if (!okvir?.querySelector('[data-part-retry]')) return;
  okvir.replaceChildren();
  okvir.classList.add('hidden');
  doc.getElementById('dropzone')?.classList.remove('has-error');
}

/** Dio je stigao: sljedeci pad je opet prvi, pa ne predlaze odmah osvjezavanje. */
export function partLoaded(): void { uzastopnih = 0; }
