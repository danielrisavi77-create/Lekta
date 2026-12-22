/**
 * RUCNE OBVEZE FPZG-a pred obranu i nakon nje, izdvojeno iz `profileSubmissionBlueprint` (app.ts).
 *
 * Datumi i akademska godina dolaze ISKLJUCIVO iz kalendara. Dok su stajali u tekstu, promjena
 * godine u podacima nije mijenjala ni jednu recenicu, pa je popis trazio potvrdu roka koji je prosao
 * prije pola godine. Gard: `tests/fpzg-schedule.test.ts`.
 */
import {
  dateRange, hrDate, hrLongDate, NEMA_ROKOVA,
  type FpzgCalendar, type FpzgDeadlineEntry, type FpzgScheduleType,
} from './fpzg-schedule';

export interface FpzgProfileKind { type: FpzgScheduleType; label: string; mode: 'text' | 'av' }

export interface ProcedureInput {
  profileId: string;
  kind: FpzgProfileKind;
  calendar: FpzgCalendar;
  deadline: FpzgDeadlineEntry | null;
  before: boolean;
  after: boolean;
}

export type AddProcedureItem = (id: string, label: string, description: string, blocking?: boolean, section?: string) => void;

export function addFpzgProcedure({ profileId, kind, calendar, deadline, before, after }: ProcedureInput, add: AddProcedureItem): void {
  const godina = calendar.academicYear;
  const oznaka = godina.slice(5, 9);
  const rokovi = deadline ? `Godišnji rokovi ${godina}` : 'Rokovi';
  // Bez buduceg roka nema ni datuma teme: ta godina je gotova, a nova jos nije unesena.
  const bezRokova = (): void => add(`${profileId}-deadline-office`, 'Rok obrane i prijave provjeren je u Studentskoj referadi', NEMA_ROKOVA, true, rokovi);

  if (kind.type === 'final') {
    if (before) {
      if (deadline) {
        add(`${profileId}-topic-${oznaka}`, `Tema i mentor odobreni su do ${hrLongDate(calendar.final.topicDeadline)}`, `Za obranu u ${godina} do tog datuma treba imati dogovorenu temu i odobrenu prijavu mentora u aplikaciji.`, true, rokovi);
        add(`${profileId}-${deadline.id}-window`, `Obrana je dogovorena unutar razdoblja ${deadline.label}`, `Dopušteno razdoblje: ${dateRange(deadline.start, deadline.end)} Datum mora biti radni dan i ne smije biti izvan službenog ispitnog roka.`, true, rokovi);
      } else bezRokova();
      add(`${profileId}-three-working-days`, 'Rad i obrana prijavljeni su najmanje tri radna dana prije termina', 'Završni rad predaje se putem aplikacije za ocjenske radove, a obrana se prijavljuje u zasebnoj intranetskoj aplikaciji.', true, rokovi);
      add(`${profileId}-mentor-approved`, 'Mentor je u aplikaciji upisao datum i odobrio obranu', 'Nakon mentorskog odobrenja prijavu obrađuje Ured za studente i studije.', true, 'Prijava i odobrenje');
      add(`${profileId}-all-obligations`, 'Položeni su svi ispiti i sve ocjene evidentirane u ISVU-u', 'Ured provjerava sve prethodne obveze prije konačnog odobrenja obrane.', true, 'Prijava i odobrenje');
      add(`${profileId}-office-approval`, 'Ured za studente i studije dao je konačnu potvrdu obrane', 'Bez odobrenja Ureda student ne može pristupiti obrani niti se može upisati ocjena.', true, 'Prijava i odobrenje');
      add(`${profileId}-statements`, 'Ispunjene su izjava o autorstvu i suglasnosti za pohranu/objavu', 'Izjave se popunjavaju u aplikaciji pri digitalnoj predaji završnog rada.', true, 'Digitalna predaja');
      if (kind.mode === 'text') add(`${profileId}-scope`, 'Tekstualni rad ima 5.000-6.000 riječi i odgovara opterećenju od 5 ECTS', 'Odluka navodi 20-25 kartica teksta odnosno 5.000-6.000 riječi.', true, 'Profil rada');
      else {
        add(`${profileId}-hours`, 'Audiovizualni rad predstavlja približno 150 studentskih radnih sati', 'Odluka propisuje radno opterećenje, ali ne jedinstven format ili trajanje završne datoteke.', true, 'Profil rada');
        add(`${profileId}-av-format`, 'Format, trajanje i način predaje AV rada potvrđeni su s mentorom i administratorom', 'Javno dostupni izvori ne propisuju jedinstveni tehnički standard audiovizualne datoteke.', true, 'Profil rada');
        add(`${profileId}-rights`, 'Provjerena su prava korištenja snimki, glazbe, fotografija i arhivske građe', 'Autor treba moći dokazati dopuštenje ili valjanu osnovu korištenja svakog tuđeg elementa.', true, 'Profil rada');
      }
      add(`${profileId}-xcard`, 'Studentska iskaznica predana je ili je prijavljen gubitak', 'Dokumentacija za završetak prijediplomskog studija predaje se najmanje tri radna dana prije obrane.', true, 'Dokumentacija Studentske referade');
      add(`${profileId}-library`, 'Pribavljena je potvrda knjižnice o vraćenim knjigama', 'Potvrda se traži neovisno o tome jesu li knjige ikada posuđivane.', true, 'Dokumentacija Studentske referade');
      add(`${profileId}-forms`, 'Ispunjeni su anketni obrasci Studentske referade', 'Anketni upitnik i anketa Središnjeg prijavnog ureda preuzimaju se u referadi.', true, 'Dokumentacija Studentske referade');
      add(`${profileId}-payment`, 'Plaćen je aktualni trošak promocije', promocija(calendar), true, 'Dokumentacija Studentske referade');
    }
    if (after) add(`${profileId}-grade`, 'Ocjena završnog rada prenesena je iz aplikacije u ISVU', 'Nakon obrane mentor upisuje ocjenu u aplikaciju, a ona se automatski prenosi u ISVU.', true, 'Nakon obrane');
    return;
  }

  if (before) {
    if (deadline) {
      add(`${profileId}-d1-${oznaka}`, `Tema diplomskog rada i obrazac D1 dovršeni su do ${hrLongDate(calendar.graduate.topicDeadline)}`, `Za obranu u ${godina} do tog datuma treba imati dogovorenu temu i mentorov elektronički potpis na obrascu D1.`, true, rokovi);
      if (deadline.mentorDraftDeadline) add(`${profileId}-${deadline.id}-mentor-draft`, `Završna radna verzija dostavljena je mentoru do ${hrLongDate(deadline.mentorDraftDeadline)}`, 'Za obranu u rujnu traži se cjelovita, sadržajno i koncepcijski zaokružena završna radna verzija.', true, rokovi);
      add(`${profileId}-${deadline.id}-cutoff`, `D2, uvezan rad i dokumentacija predani su do ${hrDate(deadline.cutoff, true)}`, `Nakon tog roka prijava za termin ${deadline.label} ne prihvaća se. Obrane: ${dateRange(deadline.defenseStart, deadline.defenseEnd)}`, true, rokovi);
    } else bezRokova();
    add(`${profileId}-mentor-final`, 'Mentor je u obrascu D2 potvrdio spremnost za usmenu obranu', 'Potpisani elektronički D2 i sva dokumentacija moraju biti predani do roka odabranog termina.', true, 'Prijava obrane');
    add(`${profileId}-bound-copy`, 'Uvezani rad i sva dokumentacija predani su Uredu', 'Odluka o rokovima uvjetuje ulazak na popis obrana pravodobnom predajom.', true, 'Prijava obrane');
    add(`${profileId}-xcard`, 'Studentska iskaznica predana je ili je prijavljen gubitak', 'Administrativna obveza završetka diplomskog studija.', true, 'Dokumentacija Studentske referade');
    add(`${profileId}-library`, 'Pribavljena je potvrda knjižnice o vraćenim knjigama', 'Potvrda se traži neovisno o ranijem posuđivanju.', true, 'Dokumentacija Studentske referade');
    add(`${profileId}-payment`, 'Plaćen je aktualni trošak promocije', promocija(calendar), true, 'Dokumentacija Studentske referade');
    add(`${profileId}-pdfa-24`, 'Konačna verzija u PDF/A formatu učitana je najmanje 24 sata prije obrane', 'Nakon učitavanja treba spremiti promjene i odabrati „Predaj administratoru na pregled”.', true, 'Digitalna predaja');
    add(`${profileId}-admin-confirmed`, 'Administrator je potvrdio digitalnu predaju', 'Provjeri e-poštu i neželjenu poštu; vraćenu izjavu ili datoteku treba doraditi i ponovno poslati.', true, 'Digitalna predaja');
  }
  if (after) add(`${profileId}-post-defense`, 'Ocjena obrane i završni status studija evidentirani su', 'Provjeri ISVU i status u Uredu za studente i studije nakon završene obrane.', true, 'Nakon obrane');
}

function promocija(calendar: FpzgCalendar): string {
  return `Na službenoj stranici ${hrLongDate(calendar.sourceDate)} naveden je iznos 57,50 €; prije uplate provjeri aktualnost.`;
}
