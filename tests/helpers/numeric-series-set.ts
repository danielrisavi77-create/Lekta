/** IZMISLJENI radovi (L7): serije stvari, krugovi i faze, zapis N / n. */
import type { CorpusDoc } from './numeric-corpus';

const bad = (name: string, expected: string, ...paragraphs: string[]): CorpusDoc => ({ name, expected: [expected], paragraphs });
const ok = (name: string, ...paragraphs: string[]): CorpusDoc => ({ name, expected: [], paragraphs });

export const SERIES_CONFLICT: CorpusDoc[] = [
  bad('ista serija', 'uzorak|uzorak|tla', 'Ispitano je 14 uzoraka tla.', 'Ispitano je ukupno 41 uzoraka tla.'),
  bad('članci', 'uzorak|clanak', 'Analizirana su 52 članka.', 'Analiziran je 25 članaka.'),
  bad('životinje', 'uzorak|govedo', 'Istraživanjem je obuhvaćeno 64 goveda.', 'Uzorak čini 46 goveda.'),
  bad('veliko N', 'uzorak|ispitanik', 'Uzorak: N = 132 ispitanika.', 'U istraživanju je sudjelovalo 123 ispitanika.'),
  bad('malo n veće od cjeline', 'uzorak|ispitanik', 'U istraživanju je sudjelovalo 57 ispitanika.', 'Prikazani su odgovori (n = 75 ispitanika).'),
  bad('istraživanje na', 'uzorak|roditelj', 'Anketirano je 77 roditelja.', 'Istraživanje na 87 roditelja otvara novu temu.'),
];

export const SERIES_CLEAN: CorpusDoc[] = [
  ok('marke', 'Ispitano je 9 uzoraka čelika klase S235.', 'Ispitano je 15 uzoraka čelika klase S355.'),
  ok('dopuna samo na jednom mjestu', 'Analizirano je 70 članaka.', 'Analizirano je 22 članaka iz tjednika.'),
  ok('dvije novine', 'Analizirano je 40 članaka s portala Sigma.', 'Analizirano je 33 članka s portala Delta.'),
  ok('pasmine', 'Uzorak čini 30 goveda pasmine simentalac.', 'Uzorak čini 18 goveda pasmine holstein.'),
  ok('genitiv serije', 'Ispitano je 8 uzoraka vode.', 'Ispitano je 11 uzoraka mulja.'),
  ok('valovi', 'Prvi val ankete proveden je u travnju 2024.', 'Drugi val ankete proveden je u listopadu 2024.'),
  ok('označene faze', 'U fazi 1 sudjelovalo je 45 ispitanika.', 'U fazi 2 sudjelovalo je 38 ispitanika.'),
  ok('mjerenja', 'Početno mjerenje provedeno je na 66 učenika.', 'Završno mjerenje provedeno je na 59 učenika.'),
  ok('etape', 'Druga etapa istraživanja provedena je 2024. godine.', 'Istraživanje je provedeno 2022. godine u prvoj etapi.'),
  ok('malo n kao dio', 'U istraživanju je sudjelovalo 90 ispitanika.', 'Među njima su pušači (n = 31 ispitanika).', 'Zaposleni (n = 52 ispitanika) odgovarali su češće.'),
  ok('N po spolu', 'U istraživanju je sudjelovalo 90 ispitanika.', 'Od toga žena N = 50 ispitanika.'),
  ok('dnevni prosjek', 'Prosječno je anketirano 12 kupaca dnevno.', 'Ukupno su anketirana 84 kupca.'),
  ok('N jednak', 'Uzorak: N = 90 ispitanika.', 'U istraživanju je sudjelovalo 90 ispitanika.'),
];
