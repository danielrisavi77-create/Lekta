/**
 * Brojcane tvrdnje o VLASTITOM istrazivanju, neovisne o struci: velicina uzorka, broj intervjua,
 * razdoblje provedbe, udio uz "X od N" i zbroj po spolu. Koristi ga numeric-consistency.ts.
 *
 * Nacelo: bolje propustiti nego krivo upozoriti. Broj se uzima samo uz izricitu oznaku ukupnosti
 * ("sudjelovalo je N", "na uzorku od N"), imenica stoji odmah iza broja (pridjev izmedju = podskup),
 * a recenice s citatom, tudjim istrazivanjem, skupinama, planom ili iskljucivanjem se preskacu.
 *
 * Poznate granice: broj napisan slovima, brojevi iz celija tablica, engleski tekst i tudje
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
];
const PERSON_ALT = PERSONS.map(([, re]) => re).join('|');
const PERSON_MATCHERS = PERSONS.map(([lemma, re]) => [lemma, new RegExp(`^(?:${re})$`, 'iu')] as const);

/** Do dva pridjeva izmedju broja i imenice ("medicinskih sestara"); ulaze u kljuc skupine. */
const ADJECTIVES = '((?:\\p{Ll}{2,20}(?:ih|[sšč]k[ea]|n[ea]) ){0,2})';
const COUNTED_RE = new RegExp(`(^|[^\\p{L}\\p{N}.,])${NUM}\\s+${ADJECTIVES}(${PERSON_ALT})(?![\\p{L}])`, 'gu');
/** "preostalih 15 novih ispitanika" nije cijeli uzorak; "anketiranih" ne suzava skupinu. */
const REST_ADJECTIVE_RE = /^(?:preostal|ostal|drug|nov|dodatn|prv|posljednj)/u;
const NEUTRAL_ADJECTIVE_RE = /^(?:anketiran|ispitan|uključen|različit)/u;
/** Genitivna dopuna iza imenice ("razredne nastave", "prve godine") odredjuje o kojoj je skupini rijec. */
const QUALIFIER_RE = /^ (\p{Ll}{2,20}(?:ih|og|e) (?:\p{Ll}{3,20}[ea]|dobi)(?![\p{L}])|\p{Ll}{3,20}[ea](?=$|[.,;:()]))/u;
const NOT_QUALIFIER_RE = /^(?:koj|ob[ae]|dva|dvije|tri|sudjel|ispunil|bil[ao]|čini|odgovor|navel|smatra|putem)/u;
/** Ustanova iz koje ispitanici dolaze ne cini novu skupinu dok je jedina navedena. */
const INSTITUTION_RE = /(?:fakultet|sveučilišt|ustanov)\p{L}*$/u;
const PLACE_RE = /^ (?:iz|s|sa|u|na) \p{Lu}\p{Ll}+/u;

const TOTAL_BEFORE_RE = new RegExp(
  '(?:sudjel(?:ovalo|ovao|ovala|ovali|uje)(?: je| su)?' +
    '|(?:anketiran|ispitan|intervjuiran)[oi]?(?: je| su)?' +
    '|obuhva(?:tio|tilo|tila|ća|ćen[oa]?)(?: je| su)?' +
    '|uzor(?:ak|ku) od' +
    '|uzorak(?: je)? (?:čini|činilo|činili|činio)(?: je| su)?' +
    '|uzorak(?: se)? (?:sastoji|sastojao)(?: se)? od' +
    '|provedeno(?: je)? (?:na|među)' +
    '|(?:anketu|upitnik)(?: je| su)? (?:ispunilo|ispunili)(?: je| su)?' +
    '|na (?:anketu|upitnik)(?: je| su)? (?:odgovorilo|odgovorili)(?: je| su)?' +
    ') (?:ukupno )?$',
  'iu',
);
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
  /\[\d[\d,;\s\u2013-]*\]|\([^()]{0,80}(?:19|20)\d{2}[a-z]?\.?[^()]{0,30}\)|(?:^|[^\p{L}])(?:[Pp]rema\s+\p{Lu}|i sur\.|et al|[Aa]utor(?:i|a|ica)?(?![\p{L}])|njihov|(?:ranij|prethodn|sličn|drugim)\p{L}* istraživanj)/u;
const OTHERS_VERB_RE = /(?:^|[^\p{L}])prove(?:o|la|li)(?![\p{L}])(?! (?:sam|smo))/iu;
const OWN_VERB_RE = /(?:^|[^\p{L}])(?:sam|smo) prove(?:o|la|li)/iu;
const SUBGROUP_RE =
  /skupin|grup[aeiu]|podskup|svak[aoi]|pilot|predistraž|pretest|(?:prv|drug|treć)\p{L}* (?:istraživanj|val|faz|dijel)|(?:^|[^\p{L}])[Uu] (?:prvom|drugom|trećem)(?![\p{L}])/iu;
/** Odgovori na pojedino pitanje ili u pojedinom mjestu nisu cijeli uzorak. */
const PARTIAL_RE = /pitanj|čestic|tvrdnj|varijabl|(?:^|[^\p{L}])[Uu] \p{Lu}\p{Ll}+ (?:je|su)(?![\p{L}])/u;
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

interface Claim {
  key: string;
  keyword: string;
  unit: string;
  value: string;
  numeric: number;
  to?: number;
  subject?: string;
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
  `${NUM} (?:${PERSON_ALT}), od (?:čega|toga)(?: je| su)?(?: bilo)? ${NUM} (${FEMALE}|${MALE}) (?:i|a)(?: njih)? ${NUM} (${FEMALE}|${MALE})`,
  'iu',
);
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
}

function personClaims(sentence: string): PersonClaim[] {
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
    const total =
      TOTAL_BEFORE_RE.test(before) ||
      (LEAD_BEFORE_AFTER_VERB_RE.test(before) && TOTAL_AFTER_RE.test(after)) ||
      (TOTAL_WORD_RE.test(before) && PARTICIPATION_RE.test(sentence));
    if (!total) continue;
    const lemma = PERSON_MATCHERS.find(([, re]) => re.test(m[4]))?.[0];
    const written = `${m[3]}${m[4]}${qualifier && !NOT_QUALIFIER_RE.test(qualifier[1]) ? qualifier[0] : ''}`;
    if (lemma) found.push({ lemma, group: group.join(' '), raw: m[2], subject: written });
  }
  for (const re of [UZORAK_N_RE, TOTAL_NUMBER_RE]) {
    const n = re.exec(sentence);
    if (n && !found.some((f) => toInt(f.raw) === toInt(n[1]))) found.push({ lemma: 'ispitanik', group: '', raw: n[1], subject: '' });
  }
  return found;
}

/** Ustanova kao jedina dopuna neke imenice ne odvaja je od gole imenice. */
function sampleKeys(claims: Array<Claim & { group?: string }>): Claim[] {
  const groups = new Map<string, Set<string>>();
  for (const c of claims) {
    if (c.group) groups.set(c.key, (groups.get(c.key) ?? new Set()).add(c.group));
  }
  return claims.map((c) => {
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
      if (split && isFemale(split[3]) !== isFemale(split[5])) {
        const whole = toInt(split[1]);
        const sum = toInt(split[2]) + toInt(split[4]);
        if (sum > whole || (sum < whole && !REMAINDER_RE.test(sentence))) {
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
        for (const { lemma, group, raw, subject } of personClaims(sentence)) {
          const key = mixed ? `uzorak|${lemma}|${method}` : `uzorak|${lemma}`;
          samples.push({ key, group, subject, keyword: group ? `${group} ${lemma}` : lemma, unit: 'osoba', value: raw, numeric: toInt(raw), occurrence: at(raw) });
        }
      }

      const interview = INTERVIEW_RE.exec(sentence);
      if (interview && !ADDITIONAL_RE.test(sentence) && interviewees.size < 2) {
        const start = interview.index + interview[1].length;
        const rest = sentence.slice(interview.index + interview[0].length);
        if (INTERVIEW_VERB_BEFORE_RE.test(sentence.slice(Math.max(0, start - 60), start)) || INTERVIEW_VERB_AFTER_RE.test(rest)) {
          claims.push({ key: 'intervju|broj', keyword: 'intervju', unit: 'kom.', value: interview[2], numeric: toInt(interview[2]), occurrence: at(interview[2]) });
        }
      }

      if (PERIOD_TOPIC_RE.test(sentence) && PERIOD_VERB_RE.test(sentence)) {
        const years = [...sentence.matchAll(YEAR_RE)].map((m) => Number(m[2]));
        if (years.length) {
          const from = Math.min(...years);
          const to = Math.max(...years);
          const value = from === to ? String(from) : `${from}-${to}`;
          claims.push({ key: 'razdoblje|istrazivanje', keyword: 'razdoblje istraživanja', unit: 'godina', value, numeric: from, to, occurrence: at(value) });
        }
      }
    }
  }

  const buckets = new Map<string, Claim[]>();
  for (const c of [...sampleKeys(samples), ...claims]) buckets.set(c.key, [...(buckets.get(c.key) ?? []), c]);

  const conflicts: NumericConflictCandidate[] = [];
  for (const [key, group] of buckets) {
    // Razdoblja se sukobljavaju samo kad se uopce ne preklapaju; ostalo cim se brojevi razlikuju.
    const disagree = group.some((a) => group.some((b) => (a.to === undefined ? a.numeric !== b.numeric : a.numeric > (b.to ?? b.numeric))));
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
