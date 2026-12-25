/**
 * Brojcane tvrdnje o VLASTITOM istrazivanju, neovisne o struci: velicina uzorka, broj intervjua,
 * razdoblje provedbe, udio uz "X od N" i zbroj po spolu. Koristi ga numeric-consistency.ts.
 *
 * Nacelo: bolje propustiti nego krivo upozoriti. Broj se uzima samo uz izricitu oznaku ukupnosti
 * ("sudjelovalo je N", "na uzorku od N"), imenica stoji odmah iza broja (pridjev izmedju = podskup),
 * a recenice s citatom, tudjim istrazivanjem, skupinama, planom ili iskljucivanjem se preskacu.
 *
 * Slaba oznaka ("na 14 provedenih intervjua", "analizom 66 presuda") moze biti i podskup pa se
 * javlja samo kad je broj VECI od vec navedene cjeline.
 *
 * Poznate granice: broj napisan slovima izvan 11-99, brojevi iz celija tablica, engleski tekst i tudje
 * istrazivanje bez ikakve oznake ("Studija je obuhvatila 300 ispitanika.") nisu pokriveni.
 */
import type { NumericConflictCandidate, NumericConsistencyParagraph, NumericOccurrence } from './numeric-consistency';

const NUM = '(\\d{1,3}(?:[.\\u00a0\\u202f]\\d{3}){1,3}|\\d{1,9})';

/** Zenski oblici imaju vlastiti kljuc: "95 studentica" je cesto podskup od "120 studenata". */
const PERSONS: Array<[string, string]> = [
  ['ispitanik', 'ispitanik[a]?'],
  ['ispitanik', 'sudionik[a]?'],
  ['ispitanica', 'ispitanic[ae]'],
  ['ispitanica', 'sudionic[ae]'],
  ['studentica', 'studentic[ae]'],
  ['student', 'studen(?:t|ta|ata)'],
  ['ucenica', 'učenic[ae]'],
  ['ucenik', 'učenik[a]?'],
  ['pacijent', 'pacijen(?:a)?ta'],
  ['zaposlenik', 'zaposlenik[a]?'],
  ['djelatnik', 'djelatnik[a]?'],
  ['radnik', 'radnik[a]?'],
  ['nastavnik', 'nastavnik[a]?'],
  ['ucitelj', 'učitelj[a]'],
  ['odgojitelj', 'odgojitelj[a]|odgajatelj[a]'],
  ['profesor', 'profesor[a]'],
  ['lijecnik', 'liječnik[a]?'],
  ['sestra', 'sestar[a]|sestr[ea]'],
  ['clan', 'član(?:ova|a)?'],
  ['gradanin', 'građana'],
  ['stanovnik', 'stanovnik[a]?'],
  ['polaznik', 'polaznik[a]?'],
  ['volonter', 'volonter[a]'],
  ['sportas', 'sportaš[a]'],
  ['kupac', 'kup(?:aca|ca)'],
  ['posjetitelj', 'posjetitelj[a]'],
  ['turist', 'turist[a]'],
  ['vozac', 'vozač[a]'],
  ['roditelj', 'roditelja'],
  ['korisnik', 'korisnik[a]?'],
  ['dijete', 'djece'],
  ['poduzetnik', 'poduzetnik[a]?'],
  ['bolesnik', 'bolesnik[a]?'],
  ['pas', 'pasa|psa'],
  ['presuda', 'presud[ae]'],
  ['uzorak', 'uzoraka|uzorka'],
  ['clanak', 'član(?:ak|aka|ka)'],
  ['govedo', 'goveda'],
  ['konj', 'konja'],
];
/** Stvari i zivotinje dolaze u serijama: usporedjuju se samo uz istu dopunu na svim mjestima. */
const THINGS = new Set(['uzorak', 'presuda', 'pas', 'clanak', 'govedo', 'konj']);
const PERSON_ALT = PERSONS.map(([, re]) => re).join('|');
const PERSON_MATCHERS = PERSONS.map(([lemma, re]) => [lemma, new RegExp(`^(?:${re})$`, 'iu')] as const);

/** Do dva pridjeva izmedju broja i imenice ("medicinskih sestara"); ulaze u kljuc skupine. */
const ADJECTIVES = '((?:\\p{Ll}{2,20}(?:ih|[sšč]k[ea]|n[ea]) ){0,2})';
const COUNTED_RE = new RegExp(`(^|[^\\p{L}\\p{N}.,])${NUM}\\s+${ADJECTIVES}(${PERSON_ALT})(?![\\p{L}])`, 'gu');
/** "preostalih 15 novih ispitanika" nije cijeli uzorak; "anketiranih" ne suzava skupinu. */
const REST_ADJECTIVE_RE = /^(?:preostal|ostal|drug|nov|dodatn|prv|posljednj)/u;
const NEUTRAL_ADJECTIVE_RE = /^(?:anketiran|ispitan|pregledan|analiziran|uključen|različit)/u;
/** Genitivna dopuna iza imenice ("razredne nastave", "prve godine") odredjuje o kojoj je skupini rijec. */
const QUALIFIER_RE = /^ (\p{Ll}{2,20}(?:ih|og|e) (?:\p{Ll}{3,20}[ea]|dobi)(?![\p{L}])|\p{Ll}{3,20}[ea](?=$|[.,;:()]))/u;
const NOT_QUALIFIER_RE = /^(?:koj|ob[ae]|dva|dvije|tri|sudjel|ispunil|bil[ao]|čini|odgovor|navel|smatra|putem)/u;
/** Ustanova iz koje ispitanici dolaze ne cini novu skupinu dok je jedina navedena. */
const INSTITUTION_RE = /(?:fakultet|sveučilišt|ustanov)\p{L}*$/u;
const PLACE_RE = /^ (?:(?:iz|s|sa|u|na) (?:\p{Lu}\p{Ll}+|(?:19|20)\d{2})|(?:tipa|serije|vrste|klase|marke) [\p{L}\p{N}]+)/u;

/** Sljedeci dio imenske skupine stvari: oznaka serije, prijedlozna dopuna ili genitiv. */
const THING_COMPLEMENT_RE =
  /^ (?:(?:marke|tipa|serije|vrste|klase|pasmine|skupine) [\p{L}\p{N}/-]+|(?:iz|s|sa|u|na|od|za) [^.,;:()]{1,60}|\p{L}{2,20}(?:og|ih|[ae])(?![\p{L}]))/u;
/** Ovdje imenska skupina zavrsava: pocinje glagol ili particip. */
const COMPLEMENT_END_RE = /^ (?:(?:je|su|nije|nisu|se|bilo|bile|koj\p{L}*)(?![\p{L}])|(?:uključen|ispitan|pregledan|analiziran|obuhvaćen|prikupljen|utvrđ|pokaz|dokaz)\p{L}*)/u;

function thingComplement(rest: string): string {
  const parts: string[] = [];
  let tail = rest;
  while (parts.length < 4 && !COMPLEMENT_END_RE.test(tail)) {
    const next = THING_COMPLEMENT_RE.exec(tail);
    if (!next) break;
    parts.push(next[0].trim());
    tail = tail.slice(next[0].length);
  }
  return parts.join(' ');
}

const TOTAL_BEFORE_RE = new RegExp(
  '(?:sudjel(?:ovalo|ovao|ovala|ovali|uje)(?: je| su)?' +
    '|(?:anketiran|ispitan|intervjuiran)[aoie]?(?: je| su)?' +
    '|(?:analiziran|pregledan)[aoe]?(?: je| su)?' +
    '|u (?:istraživanje|studiju|uzorak) (?:je |su )?(?:bilo )?uključen[aoie]?(?: je| su)?' +
    '|obuhva(?:tio|tilo|tila|ća|ćen[oa]?)(?: je| su)?' +
    '|uzor(?:ak|ku) od' +
    '|uzorak(?: je)? (?:čini|činilo|činili|činio)(?: je| su)?' +
    '|uzorak(?: se)? (?:sastoji|sastojao)(?: se)? od' +
    '|provedeno(?: je)? (?:na|među)' +
    // "analiza je provedena na" opisuje obradu (cesto manji skup), pa se uzima samo anketa.
    '|anket[aeu](?: je)? proveden[ae](?: je)? (?:na|među)' +
    '|(?:anketu|upitnik)(?: je| su)? (?:ispunilo|ispunili)(?: je| su)?' +
    '|na (?:anketu|upitnik)(?: je| su)? (?:odgovorilo|odgovorili)(?: je| su)?' +
    ') (?:ukupno )?$',
  'iu',
);
/** Slabe oznake: isti oblik opisuje i cjelinu i dio nje. */
const WEAK_PREPOSITION_RE = /(?:^|[^\p{L}])(?:[Nn]a(?: temelju)?|[Tt]emeljem) $/u;
const WEAK_ANALYSIS_RE = /(?:^|[^\p{L}])[Aa]nalizom $/u;
const WEAK_STUDY_ON_RE = /(?:^|[^\p{L}])[Ii]straživanje na $/u;
/** "N = 84" je cjelina uzorka, a malo "n" moze biti i dio; broj mora biti uz uzorak ili ispitanike. */
const N_NOTATION_RES = [
  new RegExp(`[Uu]zor\\p{L}{0,8}(?: ispitanika| istraživanja)?\\s?:?\\s?\\(?\\s?([Nn])\\s?=\\s?${NUM}(?![\\p{L}\\p{N}]|[.,]\\d)`, 'u'),
  new RegExp(`(?:^|[^\\p{L}\\p{N}])([Nn])\\s?=\\s?${NUM} (?:ispitanika|sudionika)(?![\\p{L}])`, 'u'),
];
const N_PART_RE = /od (?:toga|čega|kojih)|među|muškar|žen[ae]/iu;
const PARTICIPLE_RE = /(?:^| )(?:ispitan|anketiran|pregledan|analiziran|proveden|obavljen|održan)\p{L}{0,3}(?= |$)/u;
/** Dodatni i izdvojeni pregledi nisu cijeli uzorak. */
const PART_OF_SAMPLE_RE = /dodatn|naknadn|posebno|detaljn|zasebn|zatim|potom|od (?:čega|toga|kojih)|među njima|najviše/iu;
const CHECKING_VERB_RE = /(?:analiziran|pregledan|ispitan)[aoe](?: je| su)? (?:ukupno )?$/iu;
const TOTAL_AFTER_RE =
  /^ (?:(?:je|su) )?(?:ukupno )?(?:sudjelova(?:lo|la|li)|ispunil[oia](?: je)? (?:anketu|upitnik)|(?:čini|činilo|činili)(?: je| su)? uzorak)(?![\p{L}])/iu;
/** Prije broja uz glagol IZA imenice: pocetak recenice, "ukupno" ili "u anketi/istrazivanju je". */
const LEAD_BEFORE_AFTER_VERB_RE = /(?:^|[Uu]kupno (?:je |su )?|(?:anket|istraživanj)\p{L}{0,4} (?:je |su )?)$/u;
/** "ukupno" ispred broja uz glagol sudjelovanja bilo gdje u recenici (slobodan red rijeci). */
const TOTAL_WORD_RE = /(?:^|[^\p{L}])[Uu]kupno (?:(?:je|su|bilo) )?$/u;
const PARTICIPATION_RE = /sudjel|anketiran|obuhva[ćt]|ispunil|čini\p{L}{0,3} uzorak|uzorak\p{L}{0,3} čini/iu;
/** "Ukupan broj ispitanika je N"; samo za ispitanike, jer "broj studenata" cesto opisuje populaciju. */
const TOTAL_NUMBER_RE = new RegExp(
  `ukup(?:an|ni) broj (?:ispitanika|sudionika|anketiranih)(?: (?:je|iznosi|iznosio je|bio je|bio))? ${NUM}(?![\\p{L}\\p{N}]|[.,]\\d)`,
  'iu',
);
const UZORAK_N_RE = new RegExp(`uzor\\p{L}{0,12}[^,;:.()]{0,40}\\(\\s*N\\s*=\\s*${NUM}\\s*\\)`, 'iu');

const OTHERS_RE =
  /\[\d[\d,;\s\u2013-]*\]|\([^()]{0,80}(?:19|20)\d{2}[a-z]?\.?[^()]{0,30}\)|(?:^|[^\p{L}])(?:[Pp]rema\s+\p{Lu}|i sur\.|et al|[Aa]utor(?:i|a|ica)?(?![\p{L}])|njihov|[Pp]rethodn|[Rr]anij|[Pp]rijašnj|[Tt]uđ|(?:sličn|drugim)\p{L}* istraživanj)/u;
const OTHERS_VERB_RE = /(?:^|[^\p{L}])prove(?:o|la|li)(?![\p{L}])(?! (?:sam|smo))/iu;
const OWN_VERB_RE = /(?:^|[^\p{L}])(?:sam|smo) prove(?:o|la|li)/iu;
const SUBGROUP_RE =
  /skupin|grup[aeiu]|podskup|(?:prv|drug|treć|četvrt|posljednj|zadnj|glavn|početn|uvodn|preliminarn)\p{L}*[ -](?:krug|faz|val|mjerenj|dio|dijel|etap)|(?:^|[^\p{L}])(?:krug|faz|val|mjerenj|dio|dijel|etap)\p{L}{0,3} (?:\d|[IVX]+(?!\p{L})|[A-C](?!\p{L}))|\d\. (?:krug|faz|val|mjerenj|dio|etap)|svak[aoi]|(?:^|[^\p{L}])po \p{Ll}+[iu](?![\p{L}])|pilot|predistraž|pretest|(?:prv|drug|treć)\p{L}* (?:istraživanj|val|faz|dijel)|(?:^|[^\p{L}])[Uu] (?:prvom|drugom|trećem)(?![\p{L}])/iu;
/** Odgovori na pojedino pitanje ili u pojedinom mjestu nisu cijeli uzorak. */
const PARTIAL_RE = /prosječno|dnevno|tjedno|mjesečno|pitanj|čestic|tvrdnj|varijabl|(?:^|[^\p{L}])[Uu] \p{Lu}\p{Ll}+ (?:je|su)(?![\p{L}])/u;
const NAMED_STUDY_RE = /(?:istraživanj|studij)\p{L}* \p{Lu}\p{Ll}+/u;
const NOT_FINAL_RE = /planira|predvi[dđ]|trebal|poslan|pozvan|zamoljen|distribuir|nakon|isključ|konačn|završn|valjan|odusta/iu;
const SEVERAL_STUDIES_RE =
  /(?:dva|dvije|tri) (?:zasebn\p{L}* |odvojen\p{L}* )?(?:istraživanj|uzorka|ankete)|(?:drugo|treće) istraživanj|(?:drugom|trećem) istraživanj|(?:drug|treć)\p{L}* val|longitudinaln/iu;

/** Cijepa na recenice samo ispred velikog slova: "1.200" i "2023. godine" ostaju cijeli. */
export function splitStudySentences(text: string): string[] {
  return text
    .replace(/([.!?])\s+(?=\p{Lu})/gu, '$1\n')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function toInt(raw: string): number {
  return Number(raw.replace(/\D/g, ''));
}

function decimal(raw: string): number {
  return Number(raw.replace(',', '.'));
}

const TENS = ['dvadeset', 'trideset', 'četrdeset', 'pedeset', 'šezdeset', 'sedamdeset', 'osamdeset', 'devedeset'];
const TEENS = ['jedanaest', 'dvanaest', 'trinaest', 'četrnaest', 'petnaest', 'šesnaest', 'sedamnaest', 'osamnaest', 'devetnaest'];
const UNITS: Record<string, number> = { jedan: 1, jedna: 1, dva: 2, dvije: 2, tri: 3, četiri: 4, pet: 5, šest: 6, sedam: 7, osam: 8, devet: 9 };
const WORD_NUMBER_RE = new RegExp(
  `(^|[^\\p{L}])(?:(${TENS.join('|')})(?: (?:i )?(${Object.keys(UNITS).join('|')}))?|(${TEENS.join('|')}))(?![\\p{L}])`,
  'giu',
);

/** "dvadeset pet" postaje "25"; samo 11-99, manji brojevi rijecima su najcesce dijelovi. */
export function wordsToDigits(sentence: string): string {
  return sentence.replace(WORD_NUMBER_RE, (_all, lead: string, tens: string | undefined, unit: string | undefined, teen: string | undefined) =>
    lead + String(teen ? 11 + TEENS.indexOf(teen.toLocaleLowerCase('hr')) : 20 + 10 * TENS.indexOf((tens ?? '').toLocaleLowerCase('hr')) + (unit ? UNITS[unit.toLocaleLowerCase('hr')] : 0)),
  );
}

const MONTHS = [
  'siječ(?:anj|nja|nju)', 'veljač[aei]', 'ožuj(?:ak|ka|ku)', 'trav(?:anj|nja|nju)', 'svib(?:anj|nja|nju)', 'lip(?:anj|nja|nju)',
  'srp(?:anj|nja|nju)', 'kolovoz[au]?', 'ruj(?:an|na|nu)', 'listopad[au]?', 'studen(?:i|oga|og|om|ome)', 'prosin(?:ac|ca|cu)',
];
const MONTH = `(${MONTHS.join('|')})`;
const MONTH_RANGE_RE = new RegExp(`od ${MONTH}(?: ((?:19|20)\\d{2})\\.?)?(?: godine)? do ${MONTH} ((?:19|20)\\d{2})`, 'iu');
const MONTH_YEAR_RE = new RegExp(`${MONTH} ((?:19|20)\\d{2})`, 'iu');
const monthNumber = (word: string) => MONTHS.findIndex((m) => new RegExp(`^${m}$`, 'iu').test(word)) + 1;

interface Period {
  from: number;
  to: number;
  value: string;
  /** Izricit raspon mjeseci "od ... do ...". */
  range: boolean;
}

/** Razdoblje iz recenice u mjesecima (godina * 12 + mjesec), s tekstom za prikaz. */
function periodOf(sentence: string): Period | null {
  const r = MONTH_RANGE_RE.exec(sentence);
  if (r) {
    const endYear = Number(r[4]);
    const from = Number(r[2] ?? r[4]) * 12 + monthNumber(r[1]);
    const to = endYear * 12 + monthNumber(r[3]);
    if (from <= to) return { from, to, value: r[0], range: true };
  }
  const years = [...sentence.matchAll(YEAR_RE)].map((m) => Number(m[2]));
  if (!years.length) return null;
  const first = Math.min(...years);
  const last = Math.max(...years);
  const single = first === last ? MONTH_YEAR_RE.exec(sentence) : null;
  if (single) {
    const at = first * 12 + monthNumber(single[1]);
    return { from: at, to: at, value: single[0], range: false };
  }
  return { from: first * 12 + 1, to: last * 12 + 12, value: first === last ? String(first) : `${first}-${last}`, range: false };
}

interface Claim {
  weak?: boolean;
  range?: boolean;
  key: string;
  keyword: string;
  unit: string;
  value: string;
  numeric: number;
  to?: number;
  subject?: string;
  group?: string;
  occurrence: NumericOccurrence;
}

interface StudyClaimsResult {
  conflicts: NumericConflictCandidate[];
  totalMatches: number;
}

const INTERVIEW_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}.,])${NUM} (?:(?:polustrukturiran|strukturiran|dubinsk|individualn|proveden|obavljen|održan)\\p{L}{0,3} ){0,2}intervjua?(?![\\p{L}])`,
  'iu',
);
const INTERVIEW_VERB_BEFORE_RE = /(?:proveden|obavljen|vođen|održan)[oi](?: je| su)? (?:ukupno )?$|(?:^|[^\p{L}])ukupno (?:je |su )?$/iu;
const INTERVIEW_VERB_AFTER_RE = /^(?: sa? \p{Ll}+)? (?:(?:je|su) )?(?:ukupno )?(?:proveden|obavljen|održan)/iu;
/** S kim su intervjui vodjeni; dvije razlicite skupine znace da su brojevi dijelovi. */
const INTERVIEWEE_RE = /(?:^|[^\p{L}])sa? (\p{Ll}{3,20}(?:ima|ama))(?![\p{L}])/gu;
const ADDITIONAL_RE = /zatim|potom|dodatn|naknadn|od (?:čega|toga|kojih)|(?:^|[^\p{L}])još(?![\p{L}])/iu;

const PERIOD_TOPIC_RE = /istraživanj|anketiranj|anket[aeu]|prikupljanj\p{L}* podataka/iu;
const PERIOD_VERB_RE = /proveden|provođen|trajal|prikupljeni|proveli smo|provela sam/iu;
const YEAR_RE = /(^|[^\p{L}\p{N}.,])((?:19|20)\d{2})(?![\p{L}\p{N}]|,\d)/gu;

/** Skupine 1 i 2 su dio i cjelina, ovisno o obliku; 3 je udio. */
const SHARE_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}.,])${NUM} od ${NUM} (?:\\p{Ll}{2,20}ih ){0,2}(?:${PERSON_ALT})\\s*\\(\\s*(\\d{1,3}(?:,\\d+)?)\\s*%\\s*\\)`,
  'iu',
);
const SHARE_OF_RE = new RegExp(
  `(^|[^\\p{L}])[Oo]d (?:ukupno )?${NUM} (?:(?:\\p{Ll}{2,20}ih ){0,2}(?:${PERSON_ALT})|anketiranih|ispitanih),? (?:njih )?(?:(?:čak|samo) )?${NUM}(?: (?:${PERSON_ALT}))?\\s*\\(\\s*(\\d{1,3}(?:,\\d+)?)\\s*%\\s*\\)`,
  'u',
);
const FEMALE = '(?:žen\\p{L}*|djevoj\\p{L}*|studentic\\p{L}*|učenic\\p{L}*)';
const MALE = '(?:muškar\\p{L}*|mladić\\p{L}*|dječak\\p{L}*)';
const SPLIT_COUNT_RE = new RegExp(
  `${NUM} (?:${PERSON_ALT})(:|, od (?:čega|toga)(?: je| su)?(?: bilo)?) ${NUM} (${FEMALE}|${MALE}) (?:i|a)(?: njih)? ${NUM} (${FEMALE}|${MALE})`,
  'iu',
);
/** Iza drugog broja popis zavrsava; treca skupina znaci da zbroj dvaju nije cjelina. */
const LIST_ENDS_RE = /^\s{0,3}(?:\(\d[^)]{0,20}\))?(?:\s{0,3}[.;!?]|\s{0,3}$)/u;
const SPLIT_PERCENT_RE = new RegExp(
  `(\\d{1,3}(?:,\\d+)?)\\s*% (${FEMALE}|${MALE}) (?:i|a|te) (\\d{1,3}(?:,\\d+)?)\\s*% (${FEMALE}|${MALE})`,
  'iu',
);
const COMPOSITION_RE = /uzor(?:ak|ku)|sudjel|ispitanika je|sudionika je|anketiranih je bilo/iu;
const OPINION_RE = /zadovolj|smatra|slaž|slaže|odgovori|preferira|koristi/iu;
const REMAINDER_RE = /ostal|nije|nisu|drug|neizja|spol|nebinar|bez odgovora/iu;

const isFemale = (word: string) => new RegExp(`^${FEMALE}$`, 'iu').test(word);

interface PersonClaim {
  lemma: string;
  /** Pridjevi i dopuna koji suzavaju skupinu; prazno kad je imenica gola. */
  group: string;
  raw: string;
  /** Imenica s pridjevima i dopunom, kako stoji u recenici. */
  subject: string;
  weak?: boolean;
}

function personClaims(written: string): PersonClaim[] {
  const sentence = wordsToDigits(written);
  const found: PersonClaim[] = [];
  for (const m of sentence.matchAll(COUNTED_RE)) {
    const start = (m.index ?? 0) + m[1].length;
    const before = sentence.slice(Math.max(0, start - 80), start);
    let after = sentence.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 80);
    const adjectives = m[3].split(' ').filter(Boolean);
    if (adjectives.some((w) => REST_ADJECTIVE_RE.test(w))) continue;
    const group = adjectives.filter((w) => !NEUTRAL_ADJECTIVE_RE.test(w)).map((w) => w.replace(/(?:ih|[ea])$/u, ''));
    const qualifier = QUALIFIER_RE.exec(after);
    if (qualifier && !NOT_QUALIFIER_RE.test(qualifier[1])) {
      group.push(qualifier[1]);
      after = after.slice(qualifier[0].length);
    }
    const place = PLACE_RE.exec(after);
    if (place) group.push(place[0].trim());
    if (/^\s*\(\s*\d+(?:,\d+)?\s*%/.test(after)) continue;
    // "60 studenata i 40 nastavnika": nabrajanje dijelova, nijedan broj nije cijeli uzorak.
    if (/^ (?:i|te|a) \d/u.test(after)) continue;
    if (CHECKING_VERB_RE.test(before) && PART_OF_SAMPLE_RE.test(sentence)) continue;
    const total =
      TOTAL_BEFORE_RE.test(before) ||
      (LEAD_BEFORE_AFTER_VERB_RE.test(before) && TOTAL_AFTER_RE.test(after)) ||
      (TOTAL_WORD_RE.test(before) && PARTICIPATION_RE.test(sentence));
    const weak = !total && (WEAK_ANALYSIS_RE.test(before) || WEAK_STUDY_ON_RE.test(before) || (WEAK_PREPOSITION_RE.test(before) && PARTICIPLE_RE.test(m[3].trim())));
    if (!total && !weak) continue;
    const lemma = PERSON_MATCHERS.find(([, re]) => re.test(m[4]))?.[0];
    if (lemma && THINGS.has(lemma)) {
      group.length = 0;
      const all = adjectives.filter((w) => !NEUTRAL_ADJECTIVE_RE.test(w)).map((w) => w.replace(/(?:ih|[ea])$/u, ''));
      const complement = thingComplement(sentence.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 80));
      group.push(...all, ...(complement ? [complement] : []));
    }
    const subject = `${m[3]}${m[4]}${qualifier && !NOT_QUALIFIER_RE.test(qualifier[1]) ? qualifier[0] : ''}`;
    if (lemma) found.push({ lemma, group: group.join(' '), raw: m[2], subject, weak });
  }
  const extra = (raw: string, weak: boolean) => {
    if (!found.some((f) => toInt(f.raw) === toInt(raw))) found.push({ lemma: 'ispitanik', group: '', raw, subject: '', weak });
  };
  for (const re of [UZORAK_N_RE, TOTAL_NUMBER_RE]) {
    const n = re.exec(sentence);
    if (n) extra(n[1], false);
  }
  if (!N_PART_RE.test(sentence)) {
    for (const re of N_NOTATION_RES) {
      const n = re.exec(sentence);
      if (n) extra(n[2], n[1] === 'n');
    }
  }
  return found;
}

/** Ustanova kao jedina dopuna neke imenice ne odvaja je od gole imenice. */
function sampleKeys(claims: Array<Claim & { group?: string }>): Claim[] {
  const groups = new Map<string, Set<string>>();
  for (const c of claims) {
    if (c.group) groups.set(c.key, (groups.get(c.key) ?? new Set()).add(c.group));
  }
  // Stvari: cim se dopune na dva mjesta razlikuju, nije sigurno da je rijec o istom skupu.
  const series = new Map<string, Set<string>>();
  for (const c of claims) {
    if (THINGS.has(c.key.split('|')[1])) series.set(c.key, (series.get(c.key) ?? new Set()).add(c.group ?? ''));
  }
  return claims.filter((c) => (series.get(c.key)?.size ?? 1) === 1).map((c) => {
    if (series.has(c.key)) return c.group ? { ...c, key: `${c.key}|${c.group}` } : c;
    const onlyInstitution = INSTITUTION_RE.test(c.group ?? '') && groups.get(c.key)?.size === 1;
    return c.group && !onlyInstitution ? { ...c, key: `${c.key}|${c.group}` } : c;
  });
}

export function analyzeStudyClaims(paragraphs: NumericConsistencyParagraph[], excerptOf: (s: string) => string): StudyClaimsResult {
  const fullText = paragraphs.map((p) => p.text || '').join('\n');
  const severalStudies = SEVERAL_STUDIES_RE.test(fullText);
  // Mjesovite metode: anketni i intervjuski uzorak smiju se razlikovati.
  const mixed = /anket|upitni[kc]/iu.test(fullText) && /intervju|fokus/iu.test(fullText);

  const claims: Claim[] = [];
  const samples: Array<Claim & { group: string }> = [];
  const interviewees = new Set<string>();
  for (const sentence of splitStudySentences(fullText)) {
    if (!/intervju/iu.test(sentence)) continue;
    for (const m of sentence.matchAll(INTERVIEWEE_RE)) interviewees.add(m[1].toLocaleLowerCase('hr'));
  }
  const single: NumericConflictCandidate[] = [];
  const addSingle = (kind: string, keyword: string, unit: string, values: string[], occurrence: NumericOccurrence) => {
    const base = `${kind}|p${occurrence.paragraphIndex}`;
    const taken = single.filter((c) => c.id === base || c.id.startsWith(`${base}:`)).length;
    single.push({ id: taken ? `${base}:${taken}` : base, keyword, unit, values, occurrences: [occurrence], study: true });
  };

  for (const p of paragraphs) {
    for (const sentence of splitStudySentences(p.text || '')) {
      if (OTHERS_RE.test(sentence) || NAMED_STUDY_RE.test(sentence) || (OTHERS_VERB_RE.test(sentence) && !OWN_VERB_RE.test(sentence))) continue;
      const at = (value: string): NumericOccurrence => ({ paragraphIndex: p.index, value, excerpt: excerptOf(sentence) });

      const share = SHARE_RE.exec(sentence);
      const shareOf = share ? null : SHARE_OF_RE.exec(sentence);
      const found = share ?? shareOf;
      if (found) {
        const part = toInt(found[share ? 2 : 3]);
        const whole = toInt(found[share ? 3 : 2]);
        const real = whole ? (part / whole) * 100 : 0;
        if (whole && part <= whole && Math.abs(real - decimal(found[4])) > 1) {
          const computed = `${String(Math.round(real * 10) / 10).replace('.', ',')} %`;
          addSingle('udio', 'udio', '%', [`${found[4]} %`, computed], at(`${found[4]} %`));
        }
      }
      const split = SPLIT_COUNT_RE.exec(sentence);
      if (split && isFemale(split[4]) !== isFemale(split[6])) {
        const whole = toInt(split[1]);
        const sum = toInt(split[3]) + toInt(split[5]);
        // Manji zbroj javlja se samo za iscrpan popis iza dvotocke; "od toga" moze izostaviti dio.
        const exhaustive = split[2] === ':' && LIST_ENDS_RE.test(sentence.slice(split.index + split[0].length));
        if (sum > whole || (sum < whole && exhaustive && !REMAINDER_RE.test(sentence) && !PART_OF_SAMPLE_RE.test(sentence))) {
          addSingle('zbroj', 'zbroj po spolu', 'osoba', [split[1], String(sum)], at(String(sum)));
        }
      }
      const percent = SPLIT_PERCENT_RE.exec(sentence);
      if (percent && isFemale(percent[2]) !== isFemale(percent[4]) && COMPOSITION_RE.test(sentence) && !OPINION_RE.test(sentence)) {
        const sum = decimal(percent[1]) + decimal(percent[3]);
        if (sum > 101) {
          const shown = `${String(Math.round(sum * 10) / 10).replace('.', ',')} %`;
          addSingle('zbroj', 'zbroj udjela po spolu', '%', ['100 %', shown], at(shown));
        }
      }

      if (severalStudies || SUBGROUP_RE.test(sentence) || NOT_FINAL_RE.test(sentence)) continue;

      const method = /intervju|fokus/iu.test(sentence) ? 'intervju' : /anket|upitni[kc]/iu.test(sentence) ? 'anketa' : '';
      if ((!mixed || method) && !PARTIAL_RE.test(sentence)) {
        for (const { lemma, group, raw, subject, weak } of personClaims(sentence)) {
          const key = mixed ? `uzorak|${lemma}|${method}` : `uzorak|${lemma}`;
          samples.push({ key, group, subject, weak, keyword: group ? `${group} ${lemma}` : lemma, unit: 'osoba', value: raw, numeric: toInt(raw), occurrence: at(raw) });
        }
      }

      const interview = INTERVIEW_RE.exec(sentence);
      if (interview && !ADDITIONAL_RE.test(sentence) && interviewees.size < 2) {
        const start = interview.index + interview[1].length;
        const rest = sentence.slice(interview.index + interview[0].length);
        const before = sentence.slice(Math.max(0, start - 60), start);
        const strong = INTERVIEW_VERB_BEFORE_RE.test(before) || INTERVIEW_VERB_AFTER_RE.test(rest);
        const weak = !strong && (WEAK_PREPOSITION_RE.test(before) || WEAK_ANALYSIS_RE.test(before)) && /proveden|obavljen|održan/iu.test(interview[0]);
        if (strong || weak) {
          claims.push({ key: 'intervju|broj', keyword: 'intervju', unit: 'kom.', value: interview[2], numeric: toInt(interview[2]), weak, occurrence: at(interview[2]) });
        }
      }

      if (PERIOD_TOPIC_RE.test(sentence) && PERIOD_VERB_RE.test(sentence)) {
        const period = periodOf(sentence);
        if (period) {
          const topic = PERIOD_TOPIC_RE.exec(sentence)?.[0].slice(0, 5).toLocaleLowerCase('hr');
          claims.push({ key: 'razdoblje|istrazivanje', keyword: 'razdoblje istraživanja', unit: 'godina', value: period.value, numeric: period.from, to: period.to, range: period.range, group: topic, occurrence: at(period.value) });
        }
      }
    }
  }

  const buckets = new Map<string, Claim[]>();
  for (const c of [...sampleKeys(samples), ...claims]) buckets.set(c.key, [...(buckets.get(c.key) ?? []), c]);

  const conflicts: NumericConflictCandidate[] = [];
  for (const [key, all] of buckets) {
    const strong = all.filter((c) => !c.weak);
    if (!strong.length) continue;
    const largest = Math.max(...strong.map((c) => c.numeric));
    const group = all.filter((c) => !c.weak || c.numeric > largest);
    // Razdoblja: sukob je kad se ne preklapaju ili kad isti pojam ima dva razlicita raspona mjeseci.
    const disagree = group.some((a) =>
      group.some((b) =>
        a.to === undefined
          ? a.numeric !== b.numeric
          : a.numeric > (b.to ?? b.numeric) || (a.range === true && b.range === true && a.group === b.group && (a.numeric !== b.numeric || a.to !== b.to)),
      ),
    );
    if (!disagree) continue;
    const values = new Map<string, string>();
    for (const c of group) {
      const id = `${c.numeric}|${c.to ?? ''}`;
      if (!values.has(id)) values.set(id, c.value);
    }
    const subject = group.find((c) => c.subject)?.subject;
    conflicts.push({ id: key, keyword: group[0].keyword, unit: group[0].unit, values: [...values.values()], occurrences: group.map((c) => c.occurrence), study: true, subject });
  }

  return { conflicts: [...conflicts, ...single], totalMatches: samples.length + claims.length + single.length };
}

/** Brojane osobe, presude, uzorci i intervjui u recenici, svaki s oznakom kako stoji u tekstu. Bez tvrdnje da je broj cjelina. */
export function countedMentions(sentence: string): Array<{ index: number; raw: string; label: string }> {
  const out = [...sentence.matchAll(COUNTED_RE)].map((m) => {
    const label = m[0].slice(m[1].length);
    return { index: (m.index ?? 0) + m[1].length, raw: m[2], label };
  });
  const interview = INTERVIEW_RE.exec(sentence);
  if (interview) out.push({ index: interview.index + interview[1].length, raw: interview[2], label: interview[0].slice(interview[1].length) });
  for (const re of N_NOTATION_RES) {
    const n = re.exec(sentence);
    if (n && !out.some((o) => toInt(o.raw) === toInt(n[2]))) out.push({ index: n.index, raw: n[2], label: `${n[1]} = ${n[2]}` });
  }
  return out;
}
