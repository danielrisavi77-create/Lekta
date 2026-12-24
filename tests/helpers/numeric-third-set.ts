/**
 * Treci skup IZMISLJENIH radova (L7): napisan nakon pravila za participe, stvari, mjesece i slabe
 * oznake, prije prvog pokretanja nad njim. Prva mjera je zapisana u testu.
 */
import type { CorpusDoc } from './numeric-corpus';

const bad = (name: string, expected: string, ...paragraphs: string[]): CorpusDoc => ({ name, expected: [expected], paragraphs });
const ok = (name: string, ...paragraphs: string[]): CorpusDoc => ({ name, expected: [], paragraphs });

export const THIRD_CONFLICT: CorpusDoc[] = [
  bad('povijest', 'intervju|broj', 'Obavljeno je 9 intervjua.', 'Zaključci počivaju na 11 obavljenih intervjua.'),
  bad('kemija', 'uzorak|uzorak|vode', 'Analizirano je 40 uzoraka vode.', 'Analizom 44 uzoraka vode dokazano je onečišćenje.'),
  bad('stomatologija', 'uzorak|bolesnik', 'Istraživanje je obuhvatilo 72 bolesnika.', 'U studiju je uključeno 27 bolesnika.'),
  bad('geografija', 'razdoblje|istrazivanje', 'Anketiranje je trajalo od siječnja do veljače 2024.', 'Anketiranje je provedeno od veljače do travnja 2024.'),
  bad('logistika', 'zbroj|p0', 'Anketirano je 80 vozača: 50 muškaraca i 20 žena.'),
  bad('pedijatrija', 'uzorak|dijete', 'Ispitano je trideset dvoje djece.', 'Ispitano je četrdeset dva djece.', 'Uzorak čini 30 djece.'),
  bad('menadžment', 'uzorak|poduzetnik', 'Anketirano je 61 poduzetnika.', 'Upitnik je ispunilo 16 poduzetnika.'),
  bad('kriminalistika', 'uzorak|presuda', 'Pregledano je 120 presuda.', 'Uzorak čini 102 presude.'),
];

export const THIRD_CLEAN: CorpusDoc[] = [
  ok('podskup s participom', 'Provedeno je 16 intervjua.', 'U 4 provedena intervjua spomenut je stres.', 'Na 3 provedena intervjua nije bilo snimke.'),
  ok('podskup uzoraka', 'Ukupno je ispitano 60 uzoraka.', 'Na 12 ispitanih uzoraka pojavile su se pukotine.'),
  ok('dodatna analiza', 'Analizirano je 90 presuda.', 'Posebno je analizirano 20 presuda.'),
  ok('godina presuda', 'Analizirano je 80 presuda.', 'Analizirano je 30 presuda iz 2021. godine.'),
  ok('serije', 'Ispitano je 12 uzoraka tipa A.', 'Ispitano je 9 uzoraka tipa B.'),
  ok('po lokaciji', 'Ispitano je 48 uzoraka.', 'Uzeto i ispitano je 8 uzoraka po lokaciji.'),
  ok('tuđe razdoblje', 'Anketiranje je provedeno od svibnja do lipnja 2025.', 'Prijašnje anketiranje provedeno je od ožujka do travnja 2021.'),
  ok('faze istog rada', 'Istraživanje je provedeno od ožujka do lipnja 2025.', 'Anketiranje je provedeno od travnja do svibnja 2025.'),
  ok('mjesec unutar raspona', 'Istraživanje je provedeno od ožujka do svibnja 2025.', 'Anketiranje je provedeno u travnju 2025.'),
  ok('popis s trećom skupinom', 'Uzorak čini 90 ispitanika: 40 žena i 40 muškaraca, 10 bez odgovora.'),
  ok('najviše', 'Uzorak čini 90 ispitanika: najviše je žena.', 'Anketirano je 90 ispitanika, među njima 40 žena i 30 muškaraca.'),
  ok('dio od toga', 'Anketirano je 90 ispitanika, od toga 40 žena i 30 muškaraca.'),
  ok('riječima isto', 'Sudjelovalo je četrdeset pet učenika.', 'Uzorak čini 45 učenika.'),
  ok('manje riječima', 'Sudjelovalo je 45 učenika.', 'Sudjelovalo je pet učenika s teškoćama.'),
  ok('dva grada', 'Anketirano je 70 turista u Zadru.', 'U Puli je anketirano 40 turista.'),
  ok('dodatni uzorci', 'Uzorak se sastoji od 38 pasa.', 'Naknadno je pregledano 6 pasa.'),
];
