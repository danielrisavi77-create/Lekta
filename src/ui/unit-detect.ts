/**
 * Koja je jedinica kataloga na naslovnici: ime fakulteta + sveuciliste + grad. Cisto, bez DOM-a i bez
 * vlastitog uvoza kataloga (jedinice daje pozivatelj, pa se katalog ne udvostrucuje u bundleu).
 *
 * Do 2026-12-22 se jedinica birala samo po imenu, pa je "SVEUCILISTE U RIJECI / MEDICINSKI FAKULTET"
 * davalo zagrebacki MEF, dakle kriva pravila. Izmjereno na 140 jedinica: 83 tocno, 22 istoimeni
 * zagrebacki fakultet, 35 nista. Pravila:
 *
 *  1. Gleda se samo NASLOVNICA: do prvog naslova poput "Sazetak", "Uvod" ili "Literatura". Spomen
 *     druge ustanove u tekstu ili izdavac u popisu literature nije pripadnost.
 *  2. Ime u nominativu vezano uz sveuciliste pobjedjuje, pa najranije ime u nominativu. Ime u kosom
 *     padezu ("na Fakultetu X") cesto je dio naslova rada i vrijedi samo kad boljeg nema.
 *  3. Sveuciliste prije imena ili odmah iza njega, i grad uz ime ("u Splitu"), odlucuju medju
 *     istoimenima. Ako proturjece jedinici, rezultat je null: kriv fakultet je gori od nikakvog.
 *     Strano sveuciliste na naslovnici uvijek daje null.
 *  4. Bez toga odlucuje mjesto uz godinu ("Rijeka, 2026."). Bez icega ostaje jedinica koja se u
 *     katalogu zove tocno tako (u praksi zagrebacka), ali kao PRETPOSTAVKA koju korisnik potvrdjuje.
 *  5. Sluzbena kratica ("FER, Zagreb") vrijedi samo kad na naslovnici nema punog imena izvan naslova
 *     rada i retka mentora.
 */
import { phraseAt, rawTokens, rawWords, type RawToken } from './detect-words';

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
const BODY_HEADING = /^(sazetak|abstract|summary|sadrzaj|uvod|predgovor|zahvala|literatura|bibliografija|references|bibliography)$/;

/**
 * Sluzbene kratice koje se pisu na naslovnicama, kao id jedinice (kratica = id velikim slovima; test
 * drzi popis uz `kratica` iz `data/coverage/site-stats.json`). Namjerno NISU ovdje kratice koje su
 * rijeci ili nesto drugo znace (GRAD, PRAVO, MORE, MUZA, PAR, VUKA, VSS, OSS, RIT, MEV) ni one koje
 * dijeli vise fakulteta (PMF, MEF, KBF, KIF, FPZ).
 */
export const COVER_ACRONYMS: ReadonlySet<string> = new Set((
  'adu alu efzg erf fbf fer ffzg fhs fkit foi fpzg fsb grf pbf rgnf sfzg ttf ufzg hks zsem tvz zvu vsite vern '
  + 'apuri efri fdmri ffri fmtu fzsri gradri medri pfri pravri riteh ufri '
  + 'efst fesb ffst fgag kbfst kifst ktfst mefst pfst pmfst pravst umas '
  + 'efos fazos fdmz ferit ffos foozos grafos kifos mathos mefos pravos ptfos uaos '
  + 'ffpu fipu mapu mfpu tfpu unizd unidu unin sfsb veleri vub vvg vevu vuv vguk evtos'
).split(' '));

/** Sveuciliste iz kojeg je danasnje nastalo: stariji radovi na istom fakultetu nose staro ime. */
const PREDECESSOR: Readonly<Record<string, string>> = { unisb: 'unios' };

/** Strana mjesta (i dvije rijeci) uz rijec sveuciliste ili ime fakulteta; korijeni, bez padeza. */
const FOREIGN_PLACE = new RegExp('^(' + [
  'mostar', 'sarajev', 'zenic', 'tuzl', 'bihac', 'travni[kc]', 'vitez', 'hercegovin', 'bijeljin', 'trebinj', 'banj[a-z]* lu[kc]',
  'beograd', 'nov[a-z]* sad', 'nis(u|a)?$', 'kragujev', 'subotic', 'pristin', 'novi pazar', 'podgoric', 'skop[jl]',
  'ljubljan', 'maribor', 'kop(er|r)', 'nov[a-z]* goric', 'celj',
  'graz', 'wien', 'vienn', 'bec(u|a)?$', 'innsbruck', 'salzburg', 'klagenfurt', 'munchen', 'muenchen', 'munich', 'berlin', 'heidelberg',
  'budimpest', 'budapest', 'pecuh', 'trst', 'triest', 'padov', 'bologn', 'prag(u|a|ue)?$', 'bratislav', 'sofij', 'krakov',
].join('|') + ')');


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

const foreignAt = (words: string[], at: number): boolean => {
  const start = words[at] === 'u' || words[at] === 'v' ? at + 1 : at;
  return start < words.length && FOREIGN_PLACE.test(words.slice(start, start + 2).join(' '));
};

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
  /** Isto ime drugim redom rijeci ("Libertas medunarodno sveuciliste"). */
  reordered: string[][];
  /** Katalosko ime razlikuje jedinicu gradom, pa samo `base` jos nije cijelo ime. */
  needsCity: boolean;
  city: string | null;
  cities: string[];
  /** Jedinica je cijela ustanova (veleuciliste, Sveuciliste u Zadru). */
  whole: boolean;
}

const parenthesised = (name: string): string => /\(([^)]*)\)/.exec(name)?.[1]?.trim() ?? '';
const withoutParens = (name: string): string => name.replace(/\([^)]*\)/g, ' ');

/** "Sveuciliste Libertas" pise se i "Libertas sveuciliste" i "Libertas medunarodno sveuciliste". */
function reorder(name: string[]): string[][] {
  const noun = name.find((w) => w === 'sveuciliste' || w === 'veleuciliste');
  const rest = name.filter((w) => w !== noun);
  if (!noun || !rest.length) return [];
  return [[noun, ...rest], [...rest, noun], [...rest, 'medunarodno', noun]].filter((f) => f.join(' ') !== name.join(' '));
}

/** Duljina imena jedinice na poziciji `at`, 0 kad ga nema. */
function nameLength(e: Entry<unknown>, words: string[], at: number): number {
  if (phraseAt(words, e.base, at)) return e.base.length;
  // "... na sjever. Sveuciliste u Zagrebu": rijec prije tada pripada recenici, ne sveucilistu.
  return Math.max(0, ...e.reordered.filter((f) => phraseAt(words, f, at) && words[at + f.length] !== 'u').map((f) => f.length));
}

function buildEntries<U extends CoverUnit>(units: U[]): Entry<U>[] {
  return units.map((unit) => {
    const words = fold(rawWords(withoutParens(unit.name).replace(/,\s*sveu[cč]ili[sš]te\b.*$/i, '')));
    const cut = splitCity(words);
    // "Veleuciliste u Rijeci" bez grada je samo vrsta ustanove, pa grad ostaje dio imena.
    const usable = cut.base.length > 1;
    const parenCity = cityAt(fold(rawWords(parenthesised(unit.name))), 0)?.city ?? null;
    const base = usable ? cut.base : words;
    const city = cut.city ?? parenCity;
    const seat = unit.institutionName ? splitCity(fold(rawWords(withoutParens(unit.institutionName)))).city : null;
    const whole = unit.name === unit.institutionName;
    const attached = /,\s*sveu[cč]ili[sš]te\b/i.test(unit.name);
    return {
      unit,
      full: fold(rawWords(unit.name)),
      base,
      reordered: whole && city === null ? reorder(base) : [],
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
  /** Ustanova iz kataloga, ili null za sveuciliste kojeg u katalogu nema. */
  institutionId: string | null;
  /** Prepoznato kao strano, ne samo nepoznato. */
  foreign: boolean;
}

/** Sveucilista kojih u katalogu nema: strana ("Univerzitet u Sarajevu") i nepoznata ("Sveuciliste u X"). */
function unknownUniversities(raw: RawToken[], words: string[], known: Mention[]): Mention[] {
  const out: Mention[] = [];
  const taken = (i: number): boolean => known.some((k) => i >= k.at && i < k.end);
  words.forEach((w, at) => {
    if (taken(at) || !/^(sveucilist[a-z]{1,3}|univerzitet[a-z]*|univerz[aeiou]|universit[a-z]*)$/.test(w)) return;
    const near = [1, 2, 3, 4, -1, -2].map((d) => at + d).find((i) => i >= 0 && !taken(i) && foreignAt(words, i)
      && (i > at || w.startsWith('universit')));
    const foreign = w.startsWith('univerz') || near !== undefined;
    const named = w.startsWith('sveucilist') && words[at + 1] === 'u' && /^[A-Z]/.test(raw[at + 2]?.text ?? '')
      && !/^(hrvat|republi|europ|svijet)/.test(words[at + 2]);
    if (foreign || named) out.push({ at, end: at + 1, institutionId: null, foreign });
  });
  return out;
}

/** Oblici imena sveucilista: puno ime, "Sveuciliste u Osijeku", "Sveuciliste J. J. Strossmayera", engleski. */
function universityMentions(units: CoverUnit[], raw: RawToken[], words: string[]): Mention[] {
  const names = new Map<string, string>();
  for (const u of units) if (u.institutionId && u.institutionName) names.set(u.institutionId, u.institutionName);
  const out: Mention[] = [];
  for (const [institutionId, name] of names) {
    const full = fold(rawWords(withoutParens(name)));
    if (!full.includes('sveuciliste')) continue;
    const forms = [full, ...(splitCity(full).city ? [] : reorder(full).filter((f) => f.at(-1) !== 'sveuciliste'))];
    const { base, city } = splitCity(full);
    if (city) {
      forms.push(['sveuciliste', ...full.slice(base.length)], ['sveuciliste', ...city.split(' ')], ['university', 'of', ...city.split(' ')]);
      if (base.length > 2) {
        forms.push(base, base.map((w, i) => (i === 0 || i === base.length - 1 ? w : w[0])));
      }
    }
    for (let at = 0; at < words.length; at++) {
      const hits = forms.filter((f) => phraseAt(words, f, at)).map((f) => f.length);
      if (hits.length) out.push({ at, end: at + Math.max(...hits), institutionId, foreign: false });
    }
  }
  return [...out, ...unknownUniversities(raw, words, out)].sort((a, b) => a.at - b.at);
}

/** Grad iz retka "Rijeka, lipanj 2026." ili "U Rijeci, 15. 6. 2026.". */
function dateCity(words: string[]): string | null {
  for (let i = 0; i < words.length; i++) {
    const hit = cityAt(words, i);
    if (hit && words.slice(hit.end, hit.end + 4).some((w) => /^((19|20)\d\d|godina)$/.test(w))) return hit.city;
  }
  return null;
}

const datedAbroad = (words: string[]): boolean =>
  words.some((_, i) => foreignAt(words, i) && words.slice(i + 1, i + 5).some((w) => /^(19|20)\d\d$/.test(w)));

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

/** Rijeci iza kojih na naslovnici stoji tudja ustanova: mentor i clanovi povjerenstva. */
const isMentor = (w: string): boolean => /^((ko|su)?mentor|povjerenstv|komisij|recenzent|clan(ic|ov)?[aei]?$)/.test(w);
const PREPOSITION = /^(na|u|s|sa|iz|pri|kod|od|za|o|uz|prema)$/;
/** "Rad obranjen na ...", "Studentica na ...": izjava o pripadnosti, za razliku od naslova rada. */
const STATEMENT = /^(rad|obranjen|izraden|predan|napisan|student|studentica|polaznik|polaznica|studij)$/;

interface Cover<U> {
  raw: RawToken[];
  words: string[];
  entries: Entry<U>[];
  universities: Mention[];
}

interface NameMention<U> {
  at: number;
  end: number;
  found: Entry<U>[];
  /** Kosi padez ili prijedlog ispred: moze biti dio naslova rada. */
  oblique: boolean;
  /** Izjava "rad izraden na ...". */
  statement: boolean;
  /** Sveuciliste stoji tik uz ime. */
  bound: boolean;
  /** Ime stoji uz mentora, pa moze biti mentorovo. */
  mentor: boolean;
}

const nearMentor = (words: string[], i: number): boolean => words.slice(Math.max(0, i - 10), i).some(isMentor);

/** Uz mentora, osim kad prije imena stoji sveuciliste koje nije uz mentora. */
const mentorOnly = ({ words, universities }: Cover<unknown>, at: number): boolean =>
  nearMentor(words, at) && !universities.some((u) => u.end <= at && !nearMentor(words, u.at));

function nameMentions<U extends CoverUnit>(cover: Cover<U>): NameMention<U>[] {
  const { raw, words, entries, universities } = cover;
  const out: NameMention<U>[] = [];
  for (let at = 0; at < words.length; at++) {
    const hits = entries.map((e) => ({ e, len: nameLength(e, words, at) })).filter((h) => h.len > 0);
    if (!hits.length) continue;
    const len = Math.max(...hits.map((h) => h.len));
    const start = at;
    const end = at + len;
    at = end - 1;
    // "Sveuciliste u Splitu ... mentor: X, Medicinski fakultet": fakultet je mentorov, ne studentov.
    const header = universities.filter((u) => u.end <= start).at(-1);
    if (header && words.slice(header.end, start).some(isMentor)) continue;
    // "Zagreb: Filozofski fakultet" je izdavac u zapisu literature.
    if (raw[start].gap.includes(':') && start > 0 && cityAt(words, start - 1)?.end === start) continue;
    const found = hits.filter((h) => h.len === len).map((h) => h.e);
    const prepositional = PREPOSITION.test(words[start - 1] ?? '');
    const text = words.slice(start, end).join(' ');
    const nominative = found.some((e) => [e.base, ...e.reordered].some((f) => f.join(' ') === text));
    const city = cityAt(words, end);
    out.push({
      at: start,
      end,
      found,
      oblique: prepositional || !nominative,
      statement: prepositional && words.slice(Math.max(0, start - 6), start - 1).some((w) => STATEMENT.test(w)),
      bound: universities.some((u) => u.end === start || u.at === end || u.at === city?.end),
      mentor: mentorOnly(cover, start),
    });
  }
  return out;
}

/** Ime koje govori kome rad pripada; null kad se imena ne mogu razlikovati. */
function ownName<U extends CoverUnit>(names: NameMention<U>[]): NameMention<U> | null {
  const direct = names.filter((n) => !n.oblique);
  const own = direct.filter((n) => !n.mentor);
  if (own.length) return own.find((n) => n.bound) ?? own[0];
  const oblique = names.filter((n) => n.oblique && !n.mentor);
  const stated = oblique.find((n) => n.statement);
  if (stated) return stated;
  const pool = [...oblique, ...direct];
  const same = pool.every((n) => n.found.some((e) => pool[0].found.includes(e)));
  return same ? pool[0] ?? null : null;
}

function resolveName<U extends CoverUnit>(name: NameMention<U>, cover: Cover<U>): CoverMatch<U> | null {
  const { found, at, end } = name;
  const { words, entries, universities } = cover;
  let candidates = found;
  const city = cityAt(words, end);
  const next = universities.find((u) => u.at === end || (city && u.at === city.end));
  const before = new Set(universities.filter((u) => u.end <= at).map((u) => u.institutionId));
  const placed = dateCity(words.slice(end));
  const belongs = (c: Entry<U>, ids: Set<string | null>): boolean => {
    const id = c.unit.institutionId;
    if (!id || ids.has(id)) return true;
    return id in PREDECESSOR && ids.has(PREDECESSOR[id]) && c.city !== null && (city?.city === c.city || placed === c.city);
  };

  // "Fakultet zdravstvenih studija, Hrvatsko katolicko sveuciliste": ustanova je u katalogu jedna jedinica.
  const owner = next && !before.size ? entries.find((e) => e.whole && e.unit.institutionId === next.institutionId) : undefined;
  if (owner) return { unit: owner.unit, assumed: name.mentor };

  if (city?.located) candidates = inCity(candidates, city.city);
  if (next) candidates = candidates.filter((c) => belongs(c, new Set([next.institutionId])));
  if (before.size) candidates = candidates.filter((c) => belongs(c, before));
  if (!candidates.length) return null;

  let evidence = !!city?.located || !!next || before.size > 0;
  // Sveuciliste dalje na naslovnici (npr. uz mentora) ne potvrdjuje jedinicu, ali je smije oboriti.
  const later = universities.filter((u) => u.at >= end && (u.institutionId !== null || u.foreign));
  const contradicts = (c: Entry<U>): boolean => !c.whole && !!c.unit.institutionId
    && later.length > 0 && !later.some((u) => belongs(c, new Set([u.institutionId])));
  const title = name.oblique && !name.statement;
  if (!evidence) {
    if (foreignAt(words, end) || datedAbroad(words)) return null;
    if (candidates.length > 1) {
      if (placed) {
        candidates = inCity(candidates, placed);
        evidence = candidates.length === 1;
      } else if (city) {
        candidates = inCity(candidates, city.city);
      } else {
        candidates = candidates.filter((c) => !c.needsCity);
      }
    }
  }
  if ((!evidence || placed || title) && !next && !before.size && candidates.some(contradicts)) return null;
  candidates = byOwnCity(candidates, city?.city ?? null);
  if (candidates.length !== 1) return null;

  const [only] = candidates;
  // Ime uz mentora ili samo u naslovu rada se nudi, ali ga korisnik potvrdjuje.
  const weak = name.mentor || (title && PREPOSITION.test(words[at - 1] ?? ''));
  if (evidence) return { unit: only.unit, assumed: weak };
  // "Odjel za fiziku" ima svako drugo sveuciliste, i kad je u katalogu samo jedan.
  const partial = only.needsCity && (only.city === null || city?.city !== only.city) && !phraseAt(words, only.full, at);
  if (partial && /odjel/i.test(only.unit.name)) return null;
  const shared = new Set(found.map((e) => e.unit.institutionId ?? e.unit.id)).size > 1;
  return { unit: only.unit, assumed: shared || partial || weak };
}

/**
 * Jedinica po sluzbenoj kratici. Kratica mora stajati kao zaseban podatak naslovnice, ne kao rijec u
 * naslovu ("JE LI TRZISTE FER", "cijena TTF ugovora"), i ne smije proturjeciti ijednom sveucilistu.
 */
function resolveAcronym<U extends CoverUnit>(cover: Cover<U>): CoverMatch<U> | null {
  const { raw, words, entries, universities } = cover;
  const isCaps = (i: number): boolean => /^[A-Z]{2,}$/.test(raw[i].text);
  const split = (i: number): boolean => /[^ \u00a0]/.test(raw[i].gap);
  const bordersBefore = (i: number): boolean => i === 0 || split(i) || PREPOSITION.test(words[i - 1])
    || universities.some((u) => u.end === i) || (/^[A-Z]/.test(raw[i].text) && /^[A-Z][a-z]/.test(raw[i - 1].text));
  const bordersAfter = (i: number): boolean => i >= words.length || split(i) || cityAt(words, i) !== null
    || /^(diplomsk|zavrsn|seminarsk|doktorsk|specijalistick|studij|\d)/.test(words[i]) || (/^[A-Z]/.test(raw[i].text) && !isCaps(i));
  const hits = words.flatMap((w, i) => {
    if (!COVER_ACRONYMS.has(w) || !isCaps(i) || !bordersBefore(i) || !bordersAfter(i + 1) || nearMentor(words, i)) return [];
    const e = entries.find((x) => x.unit.id === w);
    return e ? [{ e, i }] : [];
  });
  if (!hits.length || hits.some((h) => h.e !== hits[0].e)) return null;
  const [{ e, i }] = hits;
  const id = e.unit.institutionId;
  const city = cityAt(words, i + 1);
  if (city && e.cities.length && !e.cities.includes(city.city)) return null;
  if (foreignAt(words, i + 1) || datedAbroad(words)) return null;
  if (universities.length && !universities.some((u) => u.institutionId === id)) return null;
  return { unit: e.unit, assumed: !universities.some((u) => u.end <= i && u.institutionId === id) };
}

/** Gdje naslovnica prestaje: prvi naslov poglavlja ("Uvod u ..." je naslov rada ili kolegija). */
function coverEnd(raw: RawToken[], words: string[]): number {
  // Neuredan rad zna poceti sadrzajem, a naslovnica dolazi iza njega: stavke "Uvod 3" tada nisu kraj.
  const tocFirst = words[0] === 'sadrzaj';
  const isHeading = (i: number): boolean => BODY_HEADING.test(words[i])
    || (/^(popis|izvori)$/.test(words[i]) && words.slice(i + 1, i + 3).some((w) => /^literatur/.test(w)));
  const end = words.findIndex((_, i) => isHeading(i) && /^[A-Z]/.test(raw[i].text) && (words[i] === 'izvori' || !/^[ui]$/.test(words[i + 1] ?? ''))
    && !(tocFirst && (i === 0 || /^\d+$/.test(words[i + 1] ?? ''))));
  return end < 0 ? words.length : end;
}

/** Naslovna ustanova je strana: prvo sveuciliste na naslovnici, u nominativu. */
function isForeignCover({ words, universities }: Cover<unknown>): boolean {
  const [first] = universities;
  return !!first?.foreign && /^(sveuciliste|univerzitet|univerza|universit[a-z]*)$/.test(words[first.at]);
}

/** Jedinica s naslovnice, ili null kad je nema, kad naslovnica proturjeci ili kad je dvosmislena. */
export function detectUnitOnCover<U extends CoverUnit>(units: U[], rawText: string): CoverMatch<U> | null {
  const all = rawTokens(rawText).slice(0, COVER_WORDS);
  const raw = all.slice(0, coverEnd(all, fold(all.map((t) => t.text))));
  const words = fold(raw.map((t) => t.text));
  const cover: Cover<U> = { raw, words, entries: buildEntries(units), universities: universityMentions(units, raw, words) };
  if (isForeignCover(cover)) return null;

  const names = nameMentions(cover);
  const own = ownName(names);
  // Kratica je slabija od punog imena, ali jaca od imena koje je mentorovo ili samo u naslovu rada.
  if (!own || own.mentor || (own.oblique && !own.statement)) {
    const short = resolveAcronym(cover);
    if (short) return short;
  }
  // Strano sveuciliste u kosom padezu ("Masinski fakultet Univerziteta u Sarajevu"), pa mentorov fakultet.
  if (!own || (cover.universities[0]?.foreign && nearMentor(words, own.at))) return null;
  return resolveName(own, cover);
}
