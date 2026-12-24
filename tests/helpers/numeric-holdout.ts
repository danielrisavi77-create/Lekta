/**
 * Drugi skup IZMISLJENIH radova (L7), napisan nakon pravila, a prije prvog pokretanja nad njim.
 * Prva mjera je zapisana u testu; nakon nje ovaj skup vise nije neovisan.
 */
import type { CorpusDoc } from './numeric-corpus';

const bad = (name: string, expected: string, ...paragraphs: string[]): CorpusDoc => ({ name, expected: [expected], paragraphs });
const ok = (name: string, ...paragraphs: string[]): CorpusDoc => ({ name, expected: [], paragraphs });

export const HOLDOUT_CONFLICT: CorpusDoc[] = [
  bad('farmacija', 'uzorak|ispitanik', 'Anketom je obuhvaćeno 132 ispitanika ljekarni.', 'Uzorak se sastojao od 123 ispitanika.'),
  bad('agronomija', 'uzorak|ispitanik', 'Ukupno je 58 ispitanika sudjelovalo u anketi o navodnjavanju.', 'Ukupan broj ispitanika iznosi 85.'),
  bad('socijalni rad', 'uzorak|korisnik|domova', 'U istraživanju je sudjelovalo 46 korisnika domova.', 'Anketirano je 64 korisnika domova.'),
  bad('ekonomija', 'udio|p0', 'Od 250 ispitanika njih 100 (25 %) kupuje preko interneta.'),
  bad('forenzika', 'udio|p0', 'Obrazac je prepoznalo 18 od 72 ispitanika (40 %).'),
  bad('glazba', 'zbroj|p0', 'Anketirano je 90 studenata, od toga 55 djevojaka i 45 mladića.'),
  bad('pravo', 'intervju|broj', 'Obavljeno je ukupno 9 dubinskih intervjua.', 'Analiza se temelji na 11 intervjua provedenih tijekom proljeća.'),
  bad('arhitektura', 'razdoblje|istrazivanje', 'Anketiranje stanara provedeno je 2021. godine.', 'Istraživanje je provedeno u lipnju 2024. godine.'),
  bad('dentalna medicina', 'uzorak|pacijent', 'Istraživanjem je obuhvaćeno 112 pacijenata.', 'U konzultacijama je ukupno 121 pacijenata ispunilo upitnik.'),
  bad('knjižničarstvo', 'uzorak|clan|knjižnice', 'Upitnik je ispunilo 203 članova knjižnice.', 'Uzorak čini 230 članova knjižnice.'),
  bad('veterina', 'uzorak|ispitanik', 'Uzorak vlasnika pasa (N = 96) prikupljen je u ambulantama i obuhvatio ispitanike različite dobi.', 'U istraživanju je sudjelovalo 69 ispitanika.'),
  bad('promet', 'uzorak|vozac', 'Anketirano je 340 vozača.', 'Na uzorku od 304 vozača utvrđene su navike.'),
  bad('teologija', 'uzorak|ispitanik', '57 ispitanika sudjelovalo je u istraživanju.', 'Istraživanje je provedeno na 75 ispitanika.'),
];

const N = 'U istraživanju je sudjelovalo 160 ispitanika.';

export const HOLDOUT_CLEAN: CorpusDoc[] = [
  ok('dob', N, 'Sudjelovalo je 40 ispitanika starije dobi.'),
  ok('spol kao pridjev', N, 'U fokus grupama sudjelovalo je 12 zaposlenih ispitanika.'),
  ok('od toga', N, 'Od toga je 70 ispitanika zaposleno.'),
  ok('udio točan', 'Od 250 ispitanika njih 100 (40 %) kupuje preko interneta.'),
  ok('udio drugog obilježja', 'Od 200 ispitanika njih 50 (35 % žena) podržava mjeru.'),
  ok('dvije ustanove', 'Anketirano je 60 studenata tehničkih fakulteta.', 'Anketirano je 80 studenata društvenih fakulteta.'),
  ok('dvije godine studija', 'Anketirano je 52 studenata prve godine.', 'Anketirano je 47 studenata treće godine.'),
  ok('dva predmeta', 'Sudjelovalo je 30 nastavnika matematike.', 'Sudjelovalo je 25 nastavnika povijesti.'),
  ok('dva mjesta', 'Anketirano je 90 stanovnika iz Osijeka.', 'Anketirano je 110 stanovnika iz Rijeke.'),
  ok('populacija', 'Ukupan broj studenata iznosi 4500.', 'Anketirano je 300 studenata.'),
  ok('pozvani', 'Na sudjelovanje je pozvano 500 ispitanika.', N),
  ok('odustali', N, 'Zbog odustajanja je u završnoj fazi sudjelovalo 140 ispitanika.'),
  ok('isključeni', N, 'Iz obrade je isključeno 12 upitnika.', 'Analiza je provedena na 148 ispitanika.'),
  ok('intervjui dvije skupine', 'Provedeno je 6 intervjua s liječnicima i 4 intervjua s pacijentima.', 'Ukupno je provedeno 10 intervjua.'),
  ok('intervjui dio', 'Ukupno je provedeno 18 intervjua.', 'U 5 od 18 provedenih intervjua spominje se umor.'),
  ok('intervjui brojem pa riječju', 'Provedeno je 8 intervjua s odgojiteljima.', 'Ukupno je provedeno 10 intervjua, od čega dva sa stručnim suradnicima.'),
  ok('anketa i intervju', 'Anketu je ispunilo 180 ispitanika.', 'U intervjuu je sudjelovalo 9 ispitanika.'),
  ok('tri razreda', 'Ispitano je 22 učenika petog razreda.', 'Ispitano je 24 učenika šestog razreda.'),
  ok('pojedini zadatak', N, 'Zadatak je riješilo 90 ispitanika.'),
  ok('pitanje', N, 'Na treće pitanje sudjelovalo je 155 ispitanika.'),
  ok('čestica bez oznake', N, 'Ukupno 34 ispitanika navelo je da ne čita novine.'),
  ok('tuđe', N, 'Rezultati se razlikuju od studije Novaka na uzorku od 900 ispitanika (Novak, 2017).'),
  ok('usporedba s ranijim', N, 'U ranijem istraživanju sudjelovalo je 420 ispitanika.'),
  ok('dva uzorka', 'Istraživanje koristi dva uzorka.', 'Uzorak čini 100 učenika.', 'Uzorak čini 30 učenika.'),
  ok('zbroj točan', 'Anketirano je 90 studenata, od toga 55 djevojaka i 35 mladića.'),
  ok('postoci po skupinama', 'Od ispitanih, vozački ispit ima 80 % muškaraca i 65 % žena.'),
  ok('razdoblja se preklapaju', 'Istraživanje je provedeno 2023. i 2024. godine.', 'Anketiranje je provedeno u siječnju 2024.'),
  ok('isti broj na tri mjesta', 'Uzorak čini 87 medicinskih sestara.', 'Obuhvaćeno je ukupno 87 medicinskih sestara.', 'Anketirano je 87 medicinskih sestara.'),
];
