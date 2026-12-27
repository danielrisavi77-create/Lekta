/**
 * Osobna imena i adrese e-poste ne ulaze u javni repozitorij. Popis `imena.json` drzi cesta osobna imena
 * podrzanih zemalja; ne jamci da ce uhvatiti svako, pa novu zemlju prije spajanja treba i pregledati.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { svedi } from './pojmovi.mjs';

const IMENA = new Set(JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'imena.json'), 'utf8')));
/** Turski "ana metin" je glavni tekst, a "ana bilim dali" katedra, ne osoba. */
const rijeci = (t) => svedi(t).replace(/\bana (?=metin|metn|bilim|sanat|dal|baslik|bolum|sayfa|hat)/g, '').split(/[^a-z]+/);
/** Osobno ime u tekstu koje nije dio naziva same ustanove. */
export const imaIme = (tekst, ustanova = '') => { const njezine = new Set(rijeci(ustanova)); return rijeci(tekst).some((w) => IMENA.has(w) && !njezine.has(w)); };

const POSTA = /\S+@\S+\.\w+/g;
const FUNKCIJA = /^(.*?(?:Fakültesi|Yüksekokulu|Enstitüsü|Konservatuvarı|[Ff]akultet\w*|[Ff]akulta|[Ff]acult\w*))\s(?:Dekan\w*|Müdür\w*|.*?(?:Prof|Doç|Doc|Dr)\..*)$/u;
/** Prezime velikim slovima je potpis celnika; ustanova nazvana po osobi pise ga obicno i ostaje cijela. */
const CELNIK = /^(?:(?:Prof|Doç|Doc|Dr)\.\s*)+(?:\p{Lu}\p{Ll}+ )+(?:\p{Lu}{2,} )+/u;
/** "Fakültesi Dekan Prof. Dr. Ime posta@…" postaje samo naziv sastavnice. */
export const nazivBezOsobe = (naziv) => naziv.replace(POSTA, '').replace(/\s+/g, ' ').trim().replace(FUNKCIJA, '$1').replace(CELNIK, '');

const PUNO_IME = /\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+){1,2}/gu;
/** Citat ostaje doslovan, ali pocinje tek iza e-poste ili punog imena osobe koje je zateklo pred pravilom. */
export function citatBezOsobe(citat) {
  let od = 0;
  for (const m of citat.matchAll(POSTA)) od = Math.max(od, m.index + m[0].length);
  for (const m of citat.matchAll(PUNO_IME)) if (imaIme(m[0].split(' ')[0]) && !/\bAna\b/.test(m[0])) od = Math.max(od, m.index + m[0].length);
  return citat.slice(od).trim();
}
