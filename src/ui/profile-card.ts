/**
 * KARTICA POTVRDE PROFILA: cist HTML iz podataka, bez DOM-a i bez stanja analizatora.
 *
 * Izdvojeno iz `app.ts` iz dva razloga. Prvi je ratchet: `src/ui` ima budzet koji trazi da se
 * `app.ts` SMANJUJE, a kartica je pisana kao zamjena za jednoredni sazetak, pa ga je prebacila
 * preko granice (357,2 naspram 357 kB). Drugi je da se ovako moze testirati bez preglednika.
 *
 * KONTEKST JE POTVRDA, NE FORMULAR (`docs/UX_PRINCIPLES.md`, odjeljak 2): "jedan redak s
 * popunjenim defaultom, primarna akcija Potvrdi, promjena sekundarna i skrivena iza promijeni,
 * cilj nula do jedan tap". Do 2026-09-07 je bilo obrnuto: devet selectova kao glavni sadrzaj, a
 * potvrda se pojavljivala samo kad profil nije verificiran.
 */

import type { Assumptions } from './profile-origin';

export interface ProfileCardData {
  /** Fakultet ili akademija; kad ga nema, ustanova (sveuciliste). */
  readonly naslov: string;
  readonly studij?: string | null;
  readonly vrsta: string;
  readonly citiranje?: string | null;
  /** Akademska godina VERIFIKACIJE, format "2025./2026."; `null` kad je nema. */
  readonly akademskaGodina?: string | null;
  readonly statusKey: string;
  readonly statusLabel: string;
  /**
   * Je li profil samo ZADAN, a ne prepoznat iz dokumenta. `isConfidentDetection` je istinit samo
   * kad je iz teksta prepoznat STUDIJ; kod višeznačnog studija tražimo izbor.
   * Kartica koja bi zadani odabir prikazala jednako kao prepoznat profil
   * tvrdila bi korisniku cija se pravila primjenjuju, a ne zna.
   */
  readonly nesiguran: boolean;
  readonly needsStudy?: boolean;
  readonly conflict?: string;
  /** Pravila se jos dohvacaju: podaci su iz popisa profila, a oznaka ne tvrdi nista o pravilima. */
  readonly pravilaStizu?: boolean;
  /** Dohvat pravila fakulteta je pao; provjera ide po općim pravilima (`profileRulesFailed`). */
  readonly pravilaNedostupna?: boolean;
  /** Uz `pravilaNedostupna`: posluzitelj vec nosi pravila druge objave (`rules_version_mismatch`). */
  readonly pravilaSeAzuriraju?: boolean;
  /** Program bez pravila fakulteta (`program-notes.ts`): sto se provjerava i gdje potvrditi pravila. */
  readonly napomena?: string | null;
  /** Sto nije ni iz dokumenta ni od korisnika; potvrduje se istim klikom kao i profil. */
  readonly pretpostavke?: Assumptions;
}

export const PRAVILA_SE_AZURIRAJU = 'Pravila se upravo ažuriraju. Osvježi stranicu za nekoliko minuta.';

export function profileAction(reading: boolean, missingStudy: boolean, conflict: boolean, confirmed: boolean, repeat: boolean, missingFaculty = false): string {
  if (reading) return 'Čitam profil…';
  if (missingFaculty) return 'Odaberi fakultet →';
  if (missingStudy) return 'Odaberi studij →';
  if (conflict) return 'Razriješi odabir →';
  if (!confirmed) return 'Potvrdi profil i provjeri →';
  return repeat ? 'Ponovi provjeru →' : 'Provjeri dokument →';
}

// Nepoznat studij ne dobiva prvu vrijednost s popisa. Jedna jedina mogućnost ostaje valjana.
export function requireStudyChoice(select: HTMLSelectElement | null): void {
  if (!select || select.options.length < 2) return;
  if (![...select.options].some((option) => !option.value)) {
    const placeholder = select.ownerDocument.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Odaberi studij';
    placeholder.disabled = true;
    select.prepend(placeholder);
  }
  select.value = '';
}

type Escape = (value: string) => string;

export function renderProfileCard(data: ProfileCardData, escapeHtml: Escape): string {
  const redak = (oznaka: string, vrijednost: string | null | undefined): string => (vrijednost
    ? `<div class="ap-red"><span>${escapeHtml(oznaka)}</span><b>${escapeHtml(String(vrijednost))}</b></div>`
    : '');
  const { faculty = '', work = '', style = '' } = data.pretpostavke ?? {};
  const pretpostavke = [faculty, work, style].filter(Boolean);
  return `<div class="ap-kartica${data.nesiguran ? ' ap-nesigurno' : ''}">`
    + `<div class="ap-head"><span class="profile-status ${escapeHtml(data.pravilaStizu ? 'generic' : data.statusKey)}">`
    + `${data.pravilaStizu ? '● Dohvaćam pravila…' : `${data.statusKey === 'verified' ? '✓' : '●'} ${escapeHtml(data.statusLabel)}`}</span></div>`
    + '<div class="ap-tijelo">'
    + `<div class="ap-ustanova">${escapeHtml(data.naslov)}</div>`
    + (data.studij ? `<div class="ap-studij">${escapeHtml(data.studij)}</div>` : '')
    + `<div class="ap-vrsta">${escapeHtml(data.vrsta)}${work ? ' · pretpostavka' : ''}</div>`
    // Godina se IZOSTAVLJA kad je nema, umjesto da se napise nesto priblizno: `verifiedAt` je datum
    // kad je covjek citao izvor, a "ak. godina verifikacije" NE znaci "pravila vrijede za tu
    // godinu" (vidi biljesku uz `academicYear` u `profile-schema.ts`).
    // Godina stize s pravilima; dotad redak cuva mjesto da se gumb ispod kartice ne pomakne.
    + redak('Pravila provjerena', data.statusKey === 'verified' ? (data.pravilaStizu ? 'stiže' : data.akademskaGodina) : null)
    + redak('Citiranje', style && data.citiranje ? `${data.citiranje} · pretpostavka` : data.citiranje)
    + '</div>'
    // Redak "Pravila provjerena" je gore samo za potvrdjen profil: za djelomican ili neprovjeren bi
    // tvrdio provjeru izvora, a sazetak uz njega kaze da pravila nisu potvrdjena.
    + (data.napomena ? `<p class="ap-upozorenje" role="status">${escapeHtml(data.napomena)}</p>` : '')
    + (data.pravilaNedostupna
      ? `<p class="ap-upozorenje" role="status">${data.pravilaSeAzuriraju ? `${PRAVILA_SE_AZURIRAJU} Do tada` : 'Pravila ovog fakulteta trenutno nisu učitana, pa'} će provjera`
        + ` ići po općim pravilima, ne po pravilima tvog fakulteta.${data.pravilaSeAzuriraju ? '' : ' Pokušaj ponovno kasnije.'}</p>`
      : '')
    + (data.conflict
      ? `<p class="ap-upozorenje" role="status">${escapeHtml(data.conflict)} Pregledaj profil i potvrdi odabir.</p>`
      : data.needsStudy
      ? '<p class="ap-upozorenje" role="status">Nisam prepoznao studij. Odaberi svoj studij prije provjere.</p>'
      : data.nesiguran && !pretpostavke.length
      ? '<p class="ap-upozorenje">Nisam prepoznao studij iz dokumenta, pa je ovo zadani odabir.'
        + ' Provjeri ga prije provjere, inače rezultat neće odgovarati tvojoj ustanovi.</p>'
      : '')
    + (pretpostavke.length
      ? `<p class="ap-upozorenje" role="status">${escapeHtml(pretpostavke.join(' '))} Potvrdi ili promijeni profil.</p>`
      : '')
    + '<div class="ap-akcije">'
    + '<button class="btn btn-ghost btn-sm" type="button" data-change-profile>Promijeni profil</button>'
    + '</div></div>';
}

/** Terenski uzorak validacije profila (`fieldValidation.sample`, `departmentValidation.sample`). */
export interface ValidationSample {
  readonly docxAudits?: number;
  readonly syntheticDocxAudits?: number;
  readonly publicPdfAudits?: number;
  readonly publicTextSnippetAudits?: number;
  readonly metadataSpotChecks?: number;
  readonly fullTextAudits?: number;
}

/**
 * Jednoredni opis terenskog uzorka za karticu profila i sazetak validacije. Izdvojeno iz `app.ts`
 * bez promjene ponasanja (ratchet u `tests/ui-module-budget.test.ts`); tekst se ne escapea ovdje,
 * pozivatelj ga escapea kao i prije.
 */
export function sampleSummary(sample: ValidationSample = {}): string {
  const parts: string[] = [];
  if (sample.docxAudits) parts.push(`${sample.docxAudits} stvarnih DOCX`);
  if (sample.syntheticDocxAudits) parts.push(`${sample.syntheticDocxAudits} sintetičkih DOCX testova`);
  if (sample.publicPdfAudits) parts.push(`${sample.publicPdfAudits} javnih PDF audita`);
  if (sample.publicTextSnippetAudits) parts.push(`${sample.publicTextSnippetAudits} javna tekstualna isječka`);
  if (sample.metadataSpotChecks) parts.push(`${sample.metadataSpotChecks} metapodatkovnih provjera`);
  if (sample.fullTextAudits && !sample.publicPdfAudits) parts.push(`${sample.fullTextAudits} punih tekstualnih audita`);
  return parts.join(' + ') || 'bez terenskog uzorka';
}
