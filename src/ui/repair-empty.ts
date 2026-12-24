/**
 * PRAZNA FAZA POPRAVKA. Kad ponude nema, `#repairPanelMount` je ostajao prazan i korisnik je vidio
 * samo "Natrag na nalaz". Ovdje dobiva razlog i sljedeci korak. Poruka NIJE ponuda, pa je
 * `imaPonuduPopravka` ne broji: inace bi rezultat nudio popravak kojeg nema.
 */
const OZNAKA = 'data-repair-empty';

type RazlogBezPopravka = 'bez-profila' | 'pravila-nedostupna' | 'nema-popravaka';

export function razlogBezPopravka(r: { details?: { profileDefinitionId?: string | null } | null; settings?: { rulesUnavailable?: boolean } | null }): RazlogBezPopravka {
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
  'nema-popravaka': {
    naslov: 'Nema dostupnih automatskih popravaka',
    opis: 'Za ovaj profil i ovaj rad nema zahvata koji bi se mogli napraviti automatski. Nalaze ispravi u Wordu pa učitaj novu verziju.',
    gumb: '',
  },
};

export function renderRepairEmpty(mount: HTMLElement, razlog: RazlogBezPopravka, naProfil: () => void): void {
  const { naslov, opis, gumb } = TEKST[razlog];
  mount.innerHTML = `<div class="lekta-repair-panel" ${OZNAKA}><h3>${naslov}</h3><p>${opis}</p>`
    + `${gumb ? `<button type="button" class="btn btn-primary">${gumb}</button>` : ''}</div>`;
  mount.querySelector('button')?.addEventListener('click', naProfil);
}

export function imaPonuduPopravka(mount: Element | null | undefined): boolean {
  return [...(mount?.children ?? [])].some((el) => !el.hasAttribute(OZNAKA));
}
