/**
 * Koja je jedinica kataloga na naslovnici: ime fakulteta + sveuciliste + grad. Cisto, bez DOM-a i bez
 * vlastitog uvoza kataloga (jedinice daje pozivatelj, pa se katalog ne udvostrucuje u bundleu).
 *
 * Do 2026-12-22 se jedinica birala samo po imenu, pa je "SVEUCILISTE U RIJECI / MEDICINSKI FAKULTET"
 * davalo zagrebacki MEF, dakle kriva pravila. Izmjereno na 140 jedinica: 83 tocno, 22 istoimeni
 * zagrebacki fakultet, 35 nista. Pravila:
 *
 *  1. Gleda se samo NASLOVNICA: do prvog naslova poput "Sazetak" ili "Uvod". Spomen druge ustanove u
 *     sazetku ili uvodu nije pripadnost.
 *  2. Pobjedjuje NAJRANIJE ime (mentor s drugog fakulteta stoji kasnije), a na istom mjestu najdulje.
 *  3. Sveuciliste prije imena ili odmah iza njega, i grad uz ime ("u Splitu"), odlucuju medju
 *     istoimenima. Ako proturjece jedinici, rezultat je null: kriv fakultet je gori od nikakvog.
 *  4. Bez toga odlucuje mjesto uz godinu ("Rijeka, 2026."). Bez icega ostaje jedinica koja se u
 *     katalogu zove tocno tako (u praksi zagrebacka), ali kao PRETPOSTAVKA koju korisnik potvrdjuje.
 */
import { phraseAt, rawWords } from './detect-words';

export interface CoverUnit {
  id: string;
  name: string;
  institutionId?: string;
  institutionName?: string;
}

export interface CoverMatch<U extends CoverUnit> {
  unit: U;
  /** Naslovnica ne razrjesava kojem sveucilistu ime pripada. */
  assumed: boolean;
}

/** Koliko rijeci od pocetka jos moze biti naslovnica kad nijedan naslov poglavlja ne stoji prije. */
const COVER_WORDS = 300;
const BODY_HEADING = /^(sazetak|abstract|summary|sadrzaj|uvod|predgovor|zahvala)$/;

/** Gradovi u imenima ustanova i jedinica: [nominativ, ostali padezi]. Prvi oblik je kljuc. */
const CITIES: ReadonlyArray<readonly string[]> = [
  ['zagreb', 'zagrebu', 'zagreba'],
  ['rijeka', 'rijeci', 'rijeke'],
  ['split', 'splitu', 'splita'],
  ['osijek', 'osijeku', 'osijeka'],
  ['zadar', 'zadru', 'zadra'],
  ['pula', 'puli', 'pule'],
  ['dubrovnik', 'dubrovniku', 'dubrovnika'],
  ['slavonski brod', 'slavonskom brodu', 'slavonskog broda'],
  ['opatija', 'opatiji', 'opatije'],
  ['pozega', 'pozegi', 'pozege'],
  ['dakovo', 'dakovu', 'dakova'],
];

/** "Djakovo" i "Tudjman" u katalogu su Đakovo i Tuđman na naslovnici: oba zapisa svode se na `d`. */
const fold = (words: string[]): string[] => words.map((w) => w.toLowerCase().replace(/dj/g, 'd'));

interface CityHit {
  city: string;
  end: number;
  /** "u Splitu", za razliku od golog "Split" kojim moze pocinjati i naslov rada. */
  located: boolean;
}

/** Grad na poziciji `at`. Goli oblik vrijedi samo u nominativu: "rijeci" je bez "u" obicna rijec. */
function cityAt(words: string[], at: number): CityHit | null {
  const located = words[at] === 'u';
  const start = located ? at + 1 : at;
  for (const forms of CITIES) {
    for (const form of located ? forms : forms.slice(0, 1)) {
      const end = start + form.split(' ').length;
      if (words.slice(start, end).join(' ') === form) return { city: forms[0], end, located };
    }
  }
  return null;
}

/** Rijeci naziva bez zavrsnog grada, i taj grad. */
function splitCity(words: string[]): { base: string[]; city: string | null } {
  for (let i = 1; i < words.length; i++) {
    const hit = cityAt(words, i);
    if (hit && hit.end === words.length) return { base: words.slice(0, i), city: hit.city };
  }
  return { base: words, city: null };
}

interface Entry<U> {
  unit: U;
  /** Puno katalosko ime. */
  full: string[];
  /** Ime kako stoji na naslovnici, bez grada, zagrada i pridruzenog sveucilista. */
  base: string[];
  /** Kratica iz zagrade ("FESB"), samo kad je ima jedna jedinica. */
  acronym: string | null;
  /** Katalosko ime razlikuje jedinicu gradom, pa samo `base` jos nije cijelo ime. */
  needsCity: boolean;
  city: string | null;
  cities: string[];
  /** Jedinica je cijela ustanova (veleuciliste, Sveuciliste u Zadru). */
  whole: boolean;
}

const parenthesised = (name: string): string => /\(([^)]*)\)/.exec(name)?.[1]?.trim() ?? '';
const withoutParens = (name: string): string => name.replace(/\([^)]*\)/g, ' ');

function buildEntries<U extends CoverUnit>(units: U[]): Entry<U>[] {
  const acronyms = units.map((u) => parenthesised(u.name)).filter((x) => /^[A-Z]{3,}$/.test(x));
  return units.map((unit) => {
    const words = fold(rawWords(withoutParens(unit.name).replace(/,\s*sveu[cč]ili[sš]te\b.*$/i, '')));
    const cut = splitCity(words);
    // "Veleuciliste u Rijeci" bez grada je samo vrsta ustanove, pa grad ostaje dio imena.
    const usable = cut.base.length > 1;
    const paren = parenthesised(unit.name);
    const parenCity = cityAt(fold(rawWords(paren)), 0)?.city ?? null;
    const base = usable ? cut.base : words;
    const city = cut.city ?? parenCity;
    const seat = unit.institutionName ? splitCity(fold(rawWords(withoutParens(unit.institutionName)))).city : null;
    const whole = unit.name === unit.institutionName;
    const attached = /,\s*sveu[cč]ili[sš]te\b/i.test(unit.name);
    return {
      unit,
      full: fold(rawWords(unit.name)),
      base,
      acronym: acronyms.filter((a) => a === paren).length === 1 ? paren : null,
      needsCity: !whole && usable && (city !== null || attached),
      city,
      cities: [city, seat].filter((x): x is string => x !== null),
      whole,
    };
  }).filter((e) => e.base.join('').length >= 6);
}

interface Mention {
  at: number;
  end: number;
  institutionId: string;
}

/** Oblici imena sveucilista: puno ime, "Sveuciliste u Osijeku", "Sveuciliste J. J. Strossmayera", engleski. */
function universityMentions(units: CoverUnit[], words: string[]): Mention[] {
  const names = new Map<string, string>();
  for (const u of units) if (u.institutionId && u.institutionName) names.set(u.institutionId, u.institutionName);
  const out: Mention[] = [];
  for (const [institutionId, name] of names) {
    const full = fold(rawWords(withoutParens(name)));
    if (!full.includes('sveuciliste')) continue;
    const forms = [full];
    const { base, city } = splitCity(full);
    if (city) {
      forms.push(['sveuciliste', ...full.slice(base.length)], ['university', 'of', ...city.split(' ')]);
      if (base.length > 2) {
        forms.push(base, base.map((w, i) => (i === 0 || i === base.length - 1 ? w : w[0])));
      }
    }
    for (let at = 0; at < words.length; at++) {
      const hits = forms.filter((f) => phraseAt(words, f, at)).map((f) => f.length);
      if (hits.length) out.push({ at, end: at + Math.max(...hits), institutionId });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Grad iz retka "Rijeka, lipanj 2026." ili "U Rijeci, 15. 6. 2026.". */
function dateCity(words: string[]): string | null {
  for (let i = 0; i < words.length; i++) {
    const hit = cityAt(words, i);
    if (hit && words.slice(hit.end, hit.end + 4).some((w) => /^((19|20)\d\d|godina)$/.test(w))) return hit.city;
  }
  return null;
}

/** Jedinice tog grada; ako ih nema, one kojima se grad iz kataloga ne zna. */
function inCity<U>(candidates: Entry<U>[], city: string): Entry<U>[] {
  const own = candidates.filter((c) => c.cities.includes(city));
  return own.length ? own : candidates.filter((c) => !c.cities.length);
}

/** Dvije jedinice ISTE ustanove istog imena bez grada: odlucuje pise li grad uz ime ili ne. */
function byOwnCity<U extends CoverUnit>(candidates: Entry<U>[], city: string | null): Entry<U>[] {
  const id = candidates[0]?.unit.institutionId;
  if (candidates.length < 2 || !id || candidates.some((c) => c.unit.institutionId !== id)) return candidates;
  return candidates.filter((c) => c.city === city);
}

const isMentor = (w: string): boolean => /^(ko|su)?mentor/.test(w);

function resolveAt<U extends CoverUnit>(
  found: Entry<U>[],
  entries: Entry<U>[],
  at: number,
  end: number,
  words: string[],
  universities: Mention[],
): CoverMatch<U> | null {
  let candidates = found;
  const city = cityAt(words, end);
  const next = universities.find((u) => u.at === end || (city && u.at === city.end));
  const before = new Set(universities.filter((u) => u.end <= at).map((u) => u.institutionId));
  const from = (ids: Set<string>) => candidates.filter((c) => !c.unit.institutionId || ids.has(c.unit.institutionId));

  // "Fakultet zdravstvenih studija, Hrvatsko katolicko sveuciliste": ustanova je u katalogu jedna jedinica.
  const owner = next && !before.size ? entries.find((e) => e.whole && e.unit.institutionId === next.institutionId) : undefined;
  if (owner) return { unit: owner.unit, assumed: false };

  if (city?.located) candidates = inCity(candidates, city.city);
  if (next) candidates = from(new Set([next.institutionId]));
  if (before.size) candidates = from(before);
  if (!candidates.length) return null;

  let evidence = !!city?.located || !!next || before.size > 0;
  if (!evidence) {
    // Sveuciliste dalje na naslovnici (npr. uz mentora) ne potvrdjuje jedinicu, ali je smije oboriti.
    const later = universities.filter((u) => u.at >= end);
    const contradicts = (c: Entry<U>) => !c.whole && !!c.unit.institutionId
      && later.length > 0 && !later.some((u) => u.institutionId === c.unit.institutionId);
    if (candidates.length > 1) {
      const place = dateCity(words.slice(end));
      if (place) {
        candidates = inCity(candidates, place);
        evidence = candidates.length === 1;
      } else if (city) {
        candidates = inCity(candidates, city.city);
      } else {
        candidates = candidates.filter((c) => !c.needsCity);
      }
    }
    if (candidates.some(contradicts)) return null;
  }
  candidates = byOwnCity(candidates, city?.city ?? null);
  if (candidates.length !== 1) return null;

  const [only] = candidates;
  // Ustanova odmah iza rijeci "Mentor" moze biti mentorova: ime se nudi, ali ga korisnik potvrdjuje.
  const nearMentor = (i: number): boolean => words.slice(Math.max(0, i - 10), i).some(isMentor);
  const mentors = nearMentor(at) && !universities.some((u) => u.end <= at && !nearMentor(u.at));
  if (evidence) return { unit: only.unit, assumed: mentors };
  // "Odjel za fiziku" ima svako drugo sveuciliste, i kad je u katalogu samo jedan.
  const partial = only.needsCity && (only.city === null || city?.city !== only.city) && !phraseAt(words, only.full, at);
  if (partial && /odjel/i.test(only.unit.name)) return null;
  const shared = new Set(found.map((e) => e.unit.institutionId ?? e.unit.id)).size > 1;
  return { unit: only.unit, assumed: shared || partial || mentors };
}

/** Gdje naslovnica prestaje: prvi naslov poglavlja ("Uvod u ..." je naslov rada ili kolegija). */
function coverEnd(raw: string[], words: string[]): number {
  // Neuredan rad zna poceti sadrzajem, a naslovnica dolazi iza njega: stavke "Uvod 3" tada nisu kraj.
  const tocFirst = words[0] === 'sadrzaj';
  const end = words.findIndex((w, i) => BODY_HEADING.test(w) && /^[A-Z]/.test(raw[i]) && words[i + 1] !== 'u'
    && !(tocFirst && (i === 0 || /^\d+$/.test(words[i + 1] ?? ''))));
  return end < 0 ? words.length : end;
}

/** Jedinica s naslovnice, ili null kad je nema, kad naslovnica proturjeci ili kad je dvosmislena. */
export function detectUnitOnCover<U extends CoverUnit>(units: U[], rawText: string): CoverMatch<U> | null {
  const raw = rawWords(rawText).slice(0, COVER_WORDS);
  const all = fold(raw);
  const words = all.slice(0, coverEnd(raw, all));
  const entries = buildEntries(units);
  const universities = universityMentions(units, words);

  for (let at = 0; at < words.length; at++) {
    const lengthOf = (e: Entry<U>): number =>
      phraseAt(words, e.base, at) ? e.base.length : e.acronym !== null && raw[at] === e.acronym ? 1 : 0;
    const hits = entries.map((e) => ({ e, len: lengthOf(e) })).filter((h) => h.len > 0);
    if (!hits.length) continue;
    const len = Math.max(...hits.map((h) => h.len));
    // "Sveuciliste u Splitu ... mentor: X, Medicinski fakultet": fakultet je mentorov, ne studentov.
    const header = universities.filter((u) => u.end <= at).at(-1);
    if (header && words.slice(header.end, at).some(isMentor)) continue;
    return resolveAt(hits.filter((h) => h.len === len).map((h) => h.e), entries, at, at + len, words, universities);
  }
  return null;
}
