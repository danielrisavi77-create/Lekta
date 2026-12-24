/**
 * PRAZNA FAZA POPRAVKA. Kad ponude nema, `#repairPanelMount` je ostajao prazan i korisnik je vidio
 * samo "Natrag na nalaz". Ovdje dobiva razlog i sljedeci korak. Poruka NIJE ponuda, pa je
 * `imaPonuduPopravka` ne broji: inace bi rezultat nudio popravak kojeg nema.
 */
const OZNAKA = 'data-repair-empty';

import { latexPreamble, type LatexProfile } from '../import/latex-preamble';
import type { ImportSource } from '../import/import-source';
import { escapeHtml } from '../utils/helpers';

type RazlogBezPopravka = 'bez-profila' | 'pravila-nedostupna' | 'nema-popravaka' | 'iz-pdf-a' | 'iz-latexa';

export function razlogBezPopravka(r: { details?: { profileDefinitionId?: string | null; importSource?: ImportSource | null } | null; settings?: { rulesUnavailable?: boolean } | null }): RazlogBezPopravka {
  const izvor = r.details?.importSource;
  if (izvor?.kind === 'pdf') return izvor.producer === 'latex' ? 'iz-latexa' : 'iz-pdf-a';
  if (r.settings?.rulesUnavailable) return 'pravila-nedostupna';
  return r.details?.profileDefinitionId ? 'nema-popravaka' : 'bez-profila';
}

const TEKST: Record<RazlogBezPopravka, { naslov: string; opis: string; gumb: string }> = {
  'bez-profila': {
    naslov: 'Za popravak odaberi fakultet i studij',
    opis: 'Ovo je bila opća provjera bez pravila fakulteta, pa nema pravila po kojima bi se rad uskladio. Nakon odabira ponovi provjeru.',
    gumb: 'Odaberi fakultet',
  },
  'pravila-nedostupna': {
    naslov: 'Pravila tvog fakulteta nisu se učitala',
    opis: 'Zato je provjera bila opća, a popravak treba pravila fakulteta. Vrati se na profil i ponovi provjeru.',
    gumb: 'Vrati se na profil',
  },
  'iz-pdf-a': {
    naslov: 'PDF se ne može popraviti automatski',
    opis: 'Nalazi vrijede, ali ih treba ispraviti u programu u kojem je rad pisan. Za automatski popravak učitaj rad kao Word (.docx) ili LibreOffice (.odt).',
    gumb: '',
  },
  'iz-latexa': {
    naslov: 'Rad u LaTeX-u ispravi u izvornom kodu',
    opis: 'Nalazi vrijede, a ispravci idu u .tex datoteku. Zatim ponovno prevedi rad i učitaj novi PDF.',
    gumb: '',
  },
  'nema-popravaka': {
    naslov: 'Nema dostupnih automatskih popravaka',
    opis: 'Za ovaj profil i ovaj rad nema zahvata koji bi se mogli napraviti automatski. Nalaze ispravi u Wordu pa učitaj novu verziju.',
    gumb: '',
  },
};

export function renderRepairEmpty(mount: HTMLElement, razlog: RazlogBezPopravka, naProfil: () => void, profil?: LatexProfile | null): void {
  const { naslov, opis, gumb } = TEKST[razlog];
  const redci = razlog === 'iz-latexa' ? latexPreamble(profil) : [];
  const preambula = redci.length ? `<p>Ovi redci u preambuli postavljaju oblik koji traži tvoj fakultet:</p><pre class="latex-preambula" tabindex="0">${escapeHtml(redci.join('\n'))}</pre>` : '';
  mount.innerHTML = `<div class="lekta-repair-panel" ${OZNAKA}><h3>${naslov}</h3><p>${opis}</p>${preambula}`
    + `${gumb ? `<button type="button" class="btn btn-primary">${gumb}</button>` : ''}</div>`;
  mount.querySelector('button')?.addEventListener('click', naProfil);
}

export function imaPonuduPopravka(mount: Element | null | undefined): boolean {
  return [...(mount?.children ?? [])].some((el) => !el.hasAttribute(OZNAKA));
}

/** Za kokpit: rad iz PDF-a dobiva upute umjesto zahvata. */
export function uvozBezPopravka(r: { details?: { importSource?: ImportSource | null } | null } | null | undefined): 'pdf' | 'latex' | null {
  const izvor = r?.details?.importSource;
  return izvor?.kind === 'pdf' ? (izvor.producer === 'latex' ? 'latex' : 'pdf') : null;
}
