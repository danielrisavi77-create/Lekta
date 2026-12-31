/**
 * PRAZNA FAZA POPRAVKA. Kad ponude nema, `#repairPanelMount` je ostajao prazan i korisnik je vidio
 * samo "Natrag na nalaz". Ovdje dobiva razlog i sljedeci korak. Poruka NIJE ponuda, pa je
 * `imaPonuduPopravka` ne broji: inace bi rezultat nudio popravak kojeg nema.
 */
import { repairBlockerMessage, type DocxRepairBlocker } from '../repair/docx-budget';
import { latexPreamble, type LatexProfile } from '../import/latex-preamble';
import type { ImportSource } from '../import/import-source';
import { escapeHtml } from '../utils/helpers';

export const OZNAKA = 'data-repair-empty';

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

/**
 * Preuzimanje .docx-a nastalog iz PDF-a: bas datoteka iz sesije, bez ponovne pretvorbe. `undefined` znaci
 * da se radnja ne nudi (rad nije iz PDF-a, datoteke nema u memoriji ili paket nije oznacen kao valjan).
 */
export function uvozZaPreuzimanje(r: { details?: { importSource?: ImportSource | null } | null } | null | undefined, file: File | null, spremi: (sadrzaj: File, vrsta: string, ime: string) => void): (() => void) | undefined {
  if (!file || r?.details?.importSource?.downloadable !== true) return undefined;
  return () => spremi(file, file.type, file.name);
}

/**
 * Smije li se popravak UOPCE ponuditi za ovaj dokument. Vraca `true` kad smije.
 *
 * Popravak ima uze granice od analize (cita CIJELI paket, analiza samo XML dijelove koje treba),
 * pa dokument moze proci analizu a biti prevelik za popravak. `details.capability` je izracunat jos
 * pri otvaranju zipa (docx-budget.docxCapability), bez ijedne dodatne dekompresije.
 *
 * Zove se PRIJE izbora panela, pa vrijedi i za serverski i za lokalni put. Kad je stajala samo u
 * serverskom panelu, lokalni je i dalje obecavao popravak koji nije mogao izvesti.
 */
export function renderRepairCapabilityBlock(mount: HTMLElement, r: { details?: { capability?: { canRepair?: boolean; repairBlocker?: DocxRepairBlocker | null } | null } | null } | null): boolean {
  const capability = r?.details?.capability;
  if (!capability || capability.canRepair !== false) return true;
  const wrap = document.createElement('div');
  wrap.className = 'lekta-repair-panel';
  wrap.dataset.testid = 'repair-workflow';
  const blocked = document.createElement('p');
  blocked.className = 'lekta-repair-panel__blocked';
  blocked.innerHTML = `<strong>Automatski popravak nije moguć za ovaj dokument.</strong> ${capability.repairBlocker ? escapeHtml(repairBlockerMessage(capability.repairBlocker)) : ''} Analiza iznad vrijedi i možeš je koristiti za ručni ispravak.`;
  wrap.appendChild(blocked);
  mount.appendChild(wrap);
  return false;
}
