/** Ogledni skup za tablice i slike bez spomena u tekstu (L10, provjera B). Svi su radovi IZMISLJENI. */
import { tijelo } from './rad.ts';

/** Tekst, natpis tablice, celija, izvor; okolo ispuna, da susjedni odlomci ne spominju nista. */
const T = (tekst: string, natpis = 'Tablica 1. Dob ispitanika', poslije: readonly string[] = []) => ['# Rezultati', tekst, tijelo, tijelo, tijelo, natpis, '| 18 do 25', '| 40 %', 'Izvor: izrada autora', tijelo, tijelo, tijelo, ...poslije];
const S = (tekst: string, natpis = 'Slika 1. Karta područja') => ['# Rezultati', tekst, tijelo, tijelo, tijelo, '', natpis, 'Izvor: izrada autora', tijelo, tijelo, tijelo];
/** Natpis s neposredno susjednim tekstom. */
const uz = (prije: string, natpis: string, poslije = tijelo) => [tijelo, prije, natpis, '| a', 'Izvor: izrada autora', poslije, tijelo];
const vise = (tekst: string, ...natpisi: string[]) => ['# Rezultati', tekst, ...natpisi.flatMap((n) => [tijelo, tijelo, tijelo, n, '| a', 'Izvor: izrada autora']), tijelo, tijelo, tijelo];

export const ISPRAVNI: readonly (readonly string[])[] = [
  // padezi
  T('Dob ispitanika prikazana je u Tablici 1.'), T('Tablica 1 prikazuje dob ispitanika.'), T('Iz tablice 1 vidljivo je da prevladavaju mlađi.'),
  T('Podaci su sažeti tablicom 1.'), T('Usporedite tablicu 1 s ranijim nalazima.'), T('Prema Tabeli 1 udio je stabilan.', 'Tabela 1. Udio'),
  S('Područje je prikazano na slici 1.'), S('Sliku 1 izradio je autor prema karti.'), S('Slikom 1 dan je pregled postaja.'),
  T('Kretanje cijena vidi se na grafikonu 1.', 'Grafikon 1. Cijene'), T('Grafikonom 1 prikazan je trend.', 'Grafikon 1: Trend'),
  // kratice i zagrade
  T('Većina je mlađa od 25 godina (tabl. 1).'), T('Većina je mlađa (tab. 1).'), S('Postaje su raspoređene uz obalu (sl. 1).'), S('Postaje su uz obalu (Sl.1.).'),
  T('Udio raste (v. tablicu 1).'), T('Udio raste (usp. tabl. br. 1).'), T('Vrijednosti su dane u tablici broj 1.'), T('Cijene su dane na graf. 1.', 'Grafikon 1. Cijene'),
  // rasponi i nabrajanja
  vise('Tablice 1 i 2 prikazuju uzorak.', 'Tablica 1. Dob', 'Tablica 2. Spol'),
  vise('U tablicama 1-3 prikazan je uzorak.', 'Tablica 1. Dob', 'Tablica 2. Spol', 'Tablica 3. Staž'),
  vise('U tablicama od 1 do 3 prikazan je uzorak.', 'Tablica 1. Dob', 'Tablica 2. Spol', 'Tablica 3. Staž'),
  vise('Na slikama 1, 2 i 3 prikazani su uzorci tla.', 'Slika 1. Glina', 'Slika 2. Pijesak', 'Slika 3. Prah'),
  vise('Rezultati (tablice 1, 2 te 3) su očekivani.', 'Tablica 1. Dob', 'Tablica 2. Spol', 'Tablica 3. Staž'),
  vise('Nalazi su u tablici 1 odnosno 2.', 'Tablica 1. Dob', 'Tablica 2. Spol'),
  vise('Nosivost je dana u tablicama 2.1 do 2.3.', 'Tablica 2.1. Čelik', 'Tablica 2.2. Drvo', 'Tablica 2.3. Beton'),
  vise('Shema je na slici 3.2, a presjek na slici 3.1.', 'Slika 3.1. Presjek', 'Slika 3.2. Shema'),
  // broj ispred, redni broj rijecju
  T('U 1. tablici navedena je dob.'), S('Na prvoj slici vidi se postaja.'), T('Prva tablica donosi dob ispitanika.'),
  // spomen bez broja uz element
  uz('Dob ispitanika prikazana je u sljedećoj tablici.', 'Tablica 1. Dob'), uz('Raspodjela je prikazana u nastavku.', 'Tablica 1. Dob'),
  uz('Karta je dana na slici ispod.', 'Slika 1. Karta'), uz(tijelo, 'Tablica 1. Dob', 'Iz tablice je vidljivo da prevladavaju mlađi.'),
  uz('Slijedi pregled dobi:', 'Tablica 1. Dob'), uz(tijelo, 'Slika 1. Karta', 'Na slici su označene sve postaje.'),
  // popis tablica na kraju nije drugi natpis, a ni spomen
  T('Dob je u tablici 1.', 'Tablica 1. Dob', ['# Popis tablica', 'Tablica 1. Dob\t12']),
  // tablice u prilogu
  [tijelo, '# Prilozi', tijelo, tijelo, tijelo, 'Tablica 1. Cijeli upitnik', '| a', tijelo, tijelo, tijelo],
  // rijec "slika" i "tablica" bez natpisa
  [tijelo, 'Slika o sebi razvija se u djetinjstvu.', 'Tablica množenja uči se u trećem razredu.'],
  T('Podaci su u Tablicama 1a i 1b.', 'Tablica 1. Dob'),
  T('Graf 1 pokazuje cijene.', 'Slika 1. Cijene'), T('Dijagram 1 prikazuje tijek.', 'Slika 1. Tijek'),
  ['# Rezultati', tijelo, '# Prilozi', '## Upitnik', tijelo, tijelo, tijelo, 'Tablica 1. Pitanja', '| a', tijelo, tijelo, tijelo],
  T('As shown in Table 1, age varies.', 'Table 1. Age'), S('The site is shown in Fig. 1.', 'Figure 1. Site'),
];

/** [opis, brojevi bez spomena, rad] */
export const POGRESNI: readonly (readonly [string, readonly string[], readonly string[]])[] = [
  ['nigdje', ['table 1'], T(tijelo)],
  ['slika nigdje', ['figure 1'], S(tijelo)],
  ['grafikon nigdje', ['chart 1'], T(tijelo, 'Grafikon 1. Cijene')],
  ['spomenuta druga', ['table 2'], vise('Dob je u tablici 1.', 'Tablica 1. Dob', 'Tablica 2. Spol')],
  ['raspon ne obuhvaca zadnju', ['table 4'], vise('U tablicama 1-3 je uzorak.', 'Tablica 1. A', 'Tablica 2. B', 'Tablica 3. C', 'Tablica 4. D')],
  ['tablica 1 nije tablica 11', ['table 1'], vise('Podaci su u tablici 11.', 'Tablica 1. A', 'Tablica 11. B')],
  ['2.1 nije 2.2', ['table 2.2'], vise('Nosivost je u tablici 2.1.', 'Tablica 2.1. A', 'Tablica 2.2. B')],
  ['samo popis tablica', ['table 1'], T(tijelo, 'Tablica 1. Dob', ['# Popis tablica', 'Tablica 1. Dob\t12'])],
  ['samo popis bez stranice', ['figure 1'], [...S(tijelo), '# Popis slika', 'Slika 1. Karta područja']],
  ['slika 1 nije tablica 1', ['figure 1'], [...T('Dob je u tablici 1.'), 'Slika 1. Karta', tijelo, tijelo]],
  ['rijec bez broja daleko', ['figure 1'], S('Slika o sebi razvija se u djetinjstvu.')],
  ['susjedni tekst govori o drugoj', ['table 2'], [...vise('U tablici 1 je dob.', 'Tablica 1. Dob'), 'Tablica 1 pokazuje da prevladavaju mlađi.', 'Tablica 2. Spol', '| a', tijelo, tijelo]],
  ['dvije bez spomena', ['table 1', 'table 2'], vise(tijelo, 'Tablica 1. A', 'Tablica 2. B')],
  ['prilika 1', ['figure 1'], S('Prilika 1 od 10 smatra se malom.')],
  ['natpis bez tocke', ['table 1'], T(tijelo, 'Tablica 1 Dob ispitanika')],
  ['nastavak iste tablice', ['table 1'], vise(tijelo, 'Tablica 1. Dob', 'Tablica 1. Dob (nastavak)')],
];

/** Drugi skup: sastavljen prije podesavanja. */
export const DRUGI_ISPRAVNI: readonly (readonly string[])[] = [
  T('Kako je razvidno iz Tablice 1., uzorak je ujednačen.'), T('Podatci (Tabl. 1.) upućuju na rast.'), T('Uvidom u tablicu pod brojem 1 dolazi se do istog.'),
  vise('Tablice br. 1 i br. 2 sadrže osnovne podatke.', 'Tablica 1. A', 'Tablica 2. B'), vise('Opterećenja su u tablicama 4.1. i 4.2.', 'Tablica 4.1. Snijeg', 'Tablica 4.2. Vjetar'),
  vise('Vidi slike 1 \u2013 4.', 'Slika 1. A', 'Slika 2. B', 'Slika 3. C', 'Slika 4. D'), vise('Fotografije terena (slike 2 i 3) i karta (slika 1) dane su u radu.', 'Slika 1. A', 'Slika 2. B', 'Slika 3. C'),
  vise('U tablici 1 i tablici 2 su podaci.', 'Tablica 1. A', 'Tablica 2. B'), vise('Prve dvije tablice opisuju uzorak.', 'Tablica 1. A', 'Tablica 2. B'),
  S('Tlocrt (slika 1a) i presjek (slika 1b) izrađeni su u mjerilu 1:100.', 'Slika 1. Tlocrt i presjek'), S('Shema 1 prikazuje spoj.', 'Slika 1. Spoj'),
  S('Prikaz 1 daje organizaciju tvrtke.', 'Slika 1. Organizacija'), S('Ilustracija 1 prikazuje junaka.', 'Slika 1. Junak'), S('Na sl.1 vidi se crkva.'),
  uz('Popis korištenih kemikalija nalazi se u tablici koja slijedi.', 'Tablica 3.1. Kemikalije'), uz('Anketni rezultati izgledaju ovako:', 'Tablica 1. Anketa'),
  uz('Raspored je prikazan niže.', 'Slika 2.1. Raspored'), uz(tijelo, 'Slika 4. Oltar', 'Oltar na prikazu nastao je u baroku.'), uz(tijelo, 'Tablica 5. Cijene', 'Gornja tablica pokazuje rast cijena.'),
  uz(tijelo, 'Grafikon 2. Spol', 'Iz grafičkog prikaza može se zaključiti da prevladavaju žene.'), uz('Ispitanike opisuje donji grafikon.', 'Grafikon 1. Ispitanici'),
  T('U tablicama 1 do 3 navode se troškovi.'), T('Tablica 1 i slika 2 potvrđuju pretpostavku.'), T('Dob (Tablica 1, stupac 2) je ujednačena.'),
  T('Rezultate prikazuje Grafikon br. 1.', 'Grafikon 1. Rezultati'), T('Podatci su dani tablično u Tablici\u00a01.'), T('Podatci su u TABLICI 1.', 'TABLICA 1. DOB'),
  T('Usporedba slijedi (tablica 1.; slika 3.).'), T('Detalji su u drugoj i prvoj tablici.'), vise('Tablice 1/2 su usporedive.', 'Tablica 1. A', 'Tablica 2. B'),
];

export const DRUGI_POGRESNI: readonly (readonly [string, readonly string[], readonly string[]])[] = [
  ['bez spomena, tabela', ['table 1'], T('Uzorak čini 120 ispitanika.', 'Tabela 1: Uzorak')],
  ['posljednja od triju', ['figure 3'], vise('Na slikama 1 i 2 su pročelja.', 'Slika 1. A', 'Slika 2. B', 'Slika 3. C')],
  ['po poglavljima', ['figure 4.3'], vise('Slike 4.1 i 4.2 prikazuju stroj.', 'Slika 4.1. A', 'Slika 4.2. B', 'Slika 4.3. C')],
  ['popis na pocetku', ['figure 1'], ['Popis slika', 'Slika 1. Karta područja ........ 7', ...S(tijelo)]],
  ['godina nije broj tablice', ['table 1'], T('Popis stanovništva iz 2021. koristi 1 izvor.')],
  ['grafikon nije tablica', ['chart 2'], vise('U tablici 2 je spol, a na grafikonu 1 dob.', 'Tablica 2. Spol', 'Grafikon 1. Dob', 'Grafikon 2. Staž')],
  ['ilustracija bez broja daleko', ['figure 7'], S('Ilustracije su izrađene u programu za crtanje.', 'Slika 7. Vaza')],
  ['velika slova', ['table 1'], T(tijelo, 'TABLICA 1. DOB')],
  ['dvotocka', ['figure 1'], S(tijelo, 'Slika 1: shema uređaja.')],
  ['razmaci u natpisu', ['table 1'], T('Metoda je opisana ranije.', 'Tablica  1.  Dob')],
  ['tablica 10 nije tablica 1', ['table 1'], T('Udio je u tablici 10.')],
  ['srednja', ['table 2'], vise('Tablica 1 i tablica 3 su ključne.', 'Tablica 1. A', 'Tablica 2. B', 'Tablica 3. C')],
];

/** Treci skup: teze ispravne upute i natpisi, sastavljen nakon prve mjere na drugom. */
export const TRECI_ISPRAVNI: readonly (readonly string[])[] = [
  vise('U tablicama 1. \u2013 3. dani su troškovi.', 'Tablica 1. A', 'Tablica 2. B', 'Tablica 3. C'), vise('Tablice 1, 2 i 3, odnosno slike 1 i 2, čine prilog raspravi.', 'Tablica 1. A', 'Slika 1. C', 'Tablica 2. B', 'Slika 2. D', 'Tablica 3. E'),
  vise('Tablice od 5.1 do 5.3 sadrže mjerenja.', 'Tablica 5.1. A', 'Tablica 5.2. B', 'Tablica 5.3. C'), T('Prema podacima iz tablice br.1 udio raste.'),
  T('Udio raste, što potvrđuje i (Tablica br. 1).'), T('Podaci Državnog zavoda (tablica 1) i Hrvatske narodne banke.'), T('Podatke vidjeti u: tablica 1.'),
  S('Na fotografiji 1 vidi se zvonik.'), S('Dijagramom 1 opisan je tijek podataka.', 'Slika 1. Tijek podataka'), S('Ekran za prijavu (slika\t1) ima dva polja.', 'Slika 1. Prijava'),
  T('Tablični prikaz 1 daje pregled.'), T('Grafički prikaz 1 daje raspodjelu.', 'Grafikon 1. Raspodjela'), T('Graf broj 1 upućuje na porast.', 'Grafikon 1. Porast'),
  uz('U nastavku slijedi pregled lijekova.', 'Tablica 2. Lijekovi'), uz('Na sljedećim slikama prikazan je postupak.', 'Slika 5. Postupak'), uz('Rezultati su sljedeći.', 'Tablica 3. Rezultati'),
  uz('Tablično je to prikazano ovako:', 'Tablica 1. Udio'), uz(tijelo, 'Slika 2. Oltar', 'Kao što se vidi iz priložene slike, oltar ima tri dijela.'), uz(tijelo, 'Slika 2. Kod', 'Slika prikazuje funkciju za prijavu.'),
  [tijelo, 'Slika 1. Shema\u00a0sustava', tijelo, tijelo, tijelo, 'Uređaj sa slike 1 spojen je na mrežu.'], T('Na temelju Tablica 1 i 2 izračunata je potreba.'),
  T('Usporedbom vrijednosti u trećoj i prvoj tablici vidi se rast.'), S('Rezultat (Slika 1 A) je pozitivan.'), S('Rezultat (slika 1, lijevo) je pozitivan.'), S('Rezultat (slike 1a\u2013c) je pozitivan.'),
  vise('Sl. 1. i 2. prikazuju tlo.', 'Slika 1. A', 'Slika 2. B'), vise('Tabl. 1. i tabl. 2. prikazuju tlo.', 'Tablica 1. A', 'Tablica 2. B'), T('Tablicu 1. izradio je autor.'),
  [tijelo, '# Dodatak A', 'Slika 1. Upitnik', tijelo, tijelo, tijelo, tijelo], T('Statistika (vidi Tab.1) je opisna.'),
];

export const TRECI_POGRESNI: readonly (readonly [string, readonly string[], readonly string[]])[] = [
  ['grafikon bez spomena', ['chart 2'], vise('Grafikon 1 prikazuje dob.', 'Grafikon 1. Dob', 'Grafikon 2. Spol')],
  ['raspon po poglavljima', ['table 3.4'], vise('Tablice 3.1 do 3.3 opisuju uzorak.', 'Tablica 3.1. A', 'Tablica 3.2. B', 'Tablica 3.3. C', 'Tablica 3.4. D')],
  ['postotak', ['table 1'], T('Udio je porastao za 1 posto, a trošak za 1 euro.')],
  ['prva i treca', ['figure 2'], vise('Na slikama 1 i 3 je pročelje.', 'Slika 1. A', 'Slika 2. B', 'Slika 3. C')],
  ['slika 12', ['figure 1'], S('Detalj je na slici 12.')],
  ['tablica bez izvora', ['table 6'], [tijelo, tijelo, tijelo, 'Tablica 6. Vrste', '| hrast', tijelo, tijelo, tijelo]],
  ['popis pa stvarni natpis', ['table 1'], ['# Popis tablica', 'Tablica 1. Vrste', 'Tablica 2. Sorte', '# Uvod', 'Sorte su u tablici 2.', tijelo, tijelo, tijelo, 'Tablica 1. Vrste', tijelo, tijelo, tijelo, 'Tablica 2. Sorte', tijelo]],
  ['druga vrsta istog broja', ['figure 2'], vise('U tablici 2 su sorte.', 'Tablica 2. Sorte', 'Slika 2. Vinograd')],
  ['poglavlje 1', ['table 1'], T('Kako je rečeno u poglavlju 1, uzorak je malen.')],
  ['crtica u natpisu', ['table 1'], T(tijelo, 'Tablica 1 - Dob ispitanika')],
  ['engleski', ['figure 1'], S(tijelo, 'Figure 1. Study site')],
  ['dvije razlicite', ['figure 1', 'table 1'], [...T(tijelo), 'Slika 1. Karta', tijelo, tijelo, tijelo]],
];
