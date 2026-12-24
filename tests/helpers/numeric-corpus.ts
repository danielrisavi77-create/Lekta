/**
 * Ogledni skup IZMISLJENIH kratkih radova za brojcanu dosljednost (L7). Svaki rad ima popis
 * ocekivanih id-eva nalaza; prazan popis znaci da je rad ispravan i nijedan nalaz nije dopusten.
 */
export interface CorpusDoc {
  name: string;
  expected: string[];
  paragraphs: string[];
}

export const CONFLICT_DOCS: CorpusDoc[] = [
  {
    name: 'pedagogija: 120 i 95 ispitanika',
    expected: ['uzorak|ispitanik'],
    paragraphs: [
      'U istraživanju je sudjelovalo 120 ispitanika iz triju osnovnih škola.',
      'Rezultati upućuju na pozitivan stav prema suradničkom učenju.',
      'Na uzorku od 95 ispitanika može se zaključiti da je stav pozitivan.',
    ],
  },
  {
    name: 'psihologija: sudionik i ispitanik kao isti uzorak',
    expected: ['uzorak|ispitanik'],
    paragraphs: [
      'U istraživanju je sudjelovalo ukupno 84 sudionika.',
      'Istraživanje je provedeno na 48 ispitanika metodom samoprocjene.',
    ],
  },
  {
    name: 'sestrinstvo: uzorak (n = ...) protiv teksta',
    expected: ['uzorak|ispitanik'],
    paragraphs: [
      'Uzorak ispitanika (N = 210) činili su zdravstveni djelatnici.',
      'Anketu je ispunilo 201 ispitanika.',
    ],
  },
  {
    name: 'ekonomija: studenti, tisućice',
    expected: ['uzorak|student'],
    paragraphs: [
      'Anketirano je 1.200 studenata ekonomskih fakulteta.',
      'Uzorak je činilo 1020 studenata.',
    ],
  },
  {
    name: 'sociologija: broj intervjua',
    expected: ['intervju|broj'],
    paragraphs: [
      'Za potrebe rada provedeno je 12 polustrukturiranih intervjua.',
      'Na temelju provedenih intervjua izdvojene su tri teme.',
      'Ukupno je provedeno 15 intervjua sa stanovnicima otoka.',
    ],
  },
  {
    name: 'kineziologija: udio ne odgovara broju',
    expected: ['udio|p0'],
    paragraphs: ['Redovito vježba 95 od 120 ispitanika (60 %).'],
  },
  {
    name: 'menadžment: zbroj po spolu veći od ukupnog',
    expected: ['zbroj|p0'],
    paragraphs: ['U istraživanju je sudjelovalo 100 ispitanika, od čega 62 žene i 48 muškaraca.'],
  },
  {
    name: 'turizam: postoci po spolu iznad 100',
    expected: ['zbroj|p0'],
    paragraphs: ['U uzorku je bilo 58 % žena i 47 % muškaraca.'],
  },
  {
    name: 'povijest obrazovanja: dvije godine istraživanja',
    expected: ['razdoblje|istrazivanje'],
    paragraphs: [
      'Istraživanje je provedeno tijekom ožujka 2023. godine.',
      'Podaci su obrađeni deskriptivnom statistikom.',
      'Anketiranje je provedeno u svibnju 2022. godine.',
    ],
  },
  {
    name: 'informatika: upitnik i dva broja sudionika',
    expected: ['uzorak|ispitanik'],
    paragraphs: [
      'Aplikaciju su korisnici vrednovali kroz upitnik o sučelju sustava.',
      'U vrednovanju aplikacije sudjelovalo je 32 sudionika.',
      'Na uzorku od 23 ispitanika sustav je ocijenjen preglednim.',
    ],
  },
  {
    name: 'logopedija: učenici',
    expected: ['uzorak|ucenik|četvrtih razreda'],
    paragraphs: ['Uzorak je obuhvatio 64 učenika četvrtih razreda.', 'Ispitano je 46 učenika četvrtih razreda.'],
  },
];

const ok = (name: string, ...paragraphs: string[]): CorpusDoc => ({ name, expected: [], paragraphs });
const TOTAL = 'U istraživanju je sudjelovalo 120 ispitanika.';

export const CLEAN_DOCS: CorpusDoc[] = [
  ok('podskup: od N', TOTAL, 'Od 120 ispitanika 95 je žena.'),
  ok('podskup: udio u zagradi', TOTAL, 'Njih 95 ispitanika (79 %) odgovorilo je potvrdno.'),
  ok('podskup: pridjev ispred imenice', TOTAL, 'U upitniku je sudjelovalo i 95 ženskih ispitanika.'),
  ok('podskup: rezultat bez oznake ukupnosti', TOTAL, 'Čak 95 ispitanika smatra da je nastava zanimljiva.'),
  ok('skupine', TOTAL, 'Kontrolnu skupinu činilo je 60 ispitanika.', 'U eksperimentalnoj skupini sudjelovalo je 60 ispitanika.'),
  ok('skupine s n', 'Uzorak od 120 ispitanika podijeljen je u dvije skupine.', 'Uzorak kontrolne skupine (n = 60) bio je ujednačen.'),
  ok('tuđe istraživanje s citatom', TOTAL, 'Na uzorku od 300 ispitanika dobiveni su slični rezultati (Horvat, 2020).'),
  ok('tuđe istraživanje: prema', TOTAL, 'Prema Kovaču (2019) sudjelovalo je 300 ispitanika.'),
  ok('tuđe istraživanje: proveo', TOTAL, 'Babić je 2018. proveo istraživanje na 450 ispitanika.'),
  ok('tuđe istraživanje: i sur.', TOTAL, 'Marić i sur. anketirali su uzorak od 800 ispitanika.'),
  ok('tuđe istraživanje: uglata zagrada', TOTAL, 'Ranije je na uzorku od 75 ispitanika dobiven suprotan nalaz [12].'),
  ok('brojevi slika i tablica', TOTAL, 'Tablica 3 prikazuje odgovore, a slika 5 strukturu sudionika.', 'Više na stranici 45 i u članku 12.'),
  ok('prag', TOTAL, 'Planirano je da sudjeluje najmanje 30 ispitanika.', 'U istraživanju je trebalo sudjelovati više od 100 ispitanika.'),
  ok('planirano i ostvareno', 'Poslano je 150 upitnika, a vraćeno ih je 120.', 'Upitnik je poslan na 150 adresa.', TOTAL),
  ok('konačni uzorak nakon isključivanja', TOTAL, 'Nakon isključivanja nepotpunih odgovora konačni uzorak čini 112 ispitanika.'),
  ok('pilot istraživanje', 'U pilot istraživanju sudjelovalo je 15 ispitanika.', TOTAL),
  ok('anketa i intervju', 'U anketi je sudjelovalo 120 ispitanika.', 'U intervjuima je sudjelovalo 8 sudionika.'),
  ok('mješovite metode bez oznake u rečenici', 'Anketu je ispunilo 120 ispitanika.', 'Potom slijede intervjui.', 'Sudjelovalo je 8 sudionika.'),
  ok('isti broj, tisućice', 'Anketirano je 1.200 studenata.', 'Na uzorku od 1200 studenata provedena je analiza.'),
  ok('decimale', TOTAL, 'Prosječna dob bila je 21,5 godina, a standardna devijacija 2,3.'),
  ok('rasponi', TOTAL, 'Sudjelovalo je od 20 do 25 ispitanika po razredu.'),
  ok('po skupini', TOTAL, 'U svakoj školi sudjelovalo je po 40 ispitanika.'),
  ok('dvije skupine sudionika', 'U istraživanju je sudjelovalo 60 studenata i 40 nastavnika.', 'Uzorak je činilo 100 ispitanika.'),
  ok('zbroj točan', 'U istraživanju je sudjelovalo 100 ispitanika, od čega 52 žene i 48 muškaraca.'),
  ok('zbroj s neodgovorenima', 'U istraživanju je sudjelovalo 100 ispitanika, od čega 50 žena i 48 muškaraca, a ostali se nisu izjasnili.'),
  ok('postoci zaokruženi', 'U uzorku je bilo 66,7 % žena i 33,3 % muškaraca.', 'Vježba 95 od 120 ispitanika (79 %).'),
  ok('postoci iz različitih pitanja', 'Od anketiranih je 60 % žena zadovoljno uslugom, dok je zadovoljno 70 % muškaraca.'),
  ok('udjeli zadovoljnih po spolu', 'U uzorku sudionika zadovoljno je bilo 60 % žena i 70 % muškaraca.'),
  ok('tehnički broj s točkom tisućica', 'Stup je dug 1.200 mm i nosi gredu.', 'Isti stup dug je 1200 mm prema nacrtu od čelika.'),
  ok('broj upitnika u informatici', 'Aplikacija šalje upit u bazu sustava.', 'Pripremljeno je 150 upitnika za korisnike sustava.', 'Ispunjeno je 120 upitnika o sučelju aplikacije.'),
  ok('odgovori na jedno pitanje', TOTAL, 'Na pitanje o prehrani na anketu je odgovorilo 95 ispitanika.'),
  ok('pojedina čestica', TOTAL, 'U analizi pitanja 4 sudjelovalo je 118 ispitanika.'),
  ok('tuđe istraživanje imenovano bez godine', TOTAL, 'U istraživanju Ane Anić sudjelovalo je 300 ispitanika.'),
  ok('po mjestima', TOTAL, 'U Zagrebu je anketirano 70 ispitanika.', 'U Splitu je anketirano 50 ispitanika.'),
  ok('dopuna sužava skupinu', 'Anketirano je 120 nastavnika.', 'Anketirano je 70 nastavnika razredne nastave.'),
  ok('planirani i održani intervjui', 'Planirano je 15 intervjua.', 'Provedeno je 12 intervjua.'),
  ok('uzorak pa konačni uzorak', 'U istraživanju je sudjelovalo 214 ispitanika.', 'Konačni uzorak čini 198 ispitanika.'),
  ok('prvi i drugi val', 'U prvom valu sudjelovalo je 310 ispitanika.', 'U drugom valu sudjelovalo je 270 ispitanika.'),
  ok('pilot i glavno', 'Pilot je proveden na 25 ispitanika.', 'U glavnom istraživanju sudjelovalo je 240 ispitanika.'),
  ok('eksperimentalna i kontrolna uz ukupni', 'Uzorak je činilo 80 učenika.', 'Eksperimentalna skupina obuhvatila je 40 učenika, a kontrolna 40 učenika.'),
  ok('dvije vrste ispitanika', 'U istraživanju je sudjelovalo 75 nastavnika i 320 učenika.', 'Anketirano je 320 učenika.', 'Anketirano je 75 nastavnika.'),
  ok('anketa s postocima', 'Rezultati ankete prikazani su u nastavku.', 'Na upit o zadovoljstvu 40 % ispitanika odgovorilo je pozitivno.', 'Na drugi upit pozitivno je odgovorilo 75 % ispitanika.', 'Sustav ocjenjivanja hvali 55 % ispitanika, a baze znanja 20 %.'),
  ok('godine u literaturi i razdoblju', 'Istraživanje je provedeno od studenoga 2022. do veljače 2023. godine.', 'Anketiranje je provedeno u siječnju 2023. godine.', 'Slično istraživanje provedeno je 2015. godine (Jurić, 2016).'),
  ok('dva istraživanja', 'Provedena su dva istraživanja.', 'U prvom je sudjelovalo 40 ispitanika.', 'U drugom je sudjelovalo 90 ispitanika.'),
  ok('intervjui po skupinama', 'Provedeno je 5 intervjua s nastavnicima.', 'Zatim je provedeno 7 intervjua s roditeljima.'),
];
