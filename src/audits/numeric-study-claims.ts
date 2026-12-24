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
  ['roditelj', 'roditelja'],
  ['korisnik', 'korisnik[a]?'],
  ['dijete', 'djece'],
];
const PERSON_ALT = PERSONS.map(([, re]) => re).join('|');
const PERSON_MATCHERS = PERSONS.map(([lemma, re]) => [lemma, new RegExp(`^(?:${re})$`, 'iu')] as const);

const COUNTED_RE = new RegExp(`(^|[^\\p{L}\\p{N}.,])${NUM}\\s+(${PERSON_ALT})(?![\\p{L}])`, 'giu');

const TOTAL_BEFORE_RE = new RegExp(
  '(?:sudjel(?:ovalo|ovao|ovala|ovali|uje)(?: je| su)?' +
    '|(?:anketiran|ispitan|intervjuiran)[oi]?(?: je| su)?' +
    '|obuhva(?:tio|tilo|tila|ća|ćeno)(?: je)?' +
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
  /^ (?:(?:je|su) )?(?:sudjelova(?:lo|la|li)|ispunil[oi](?: je)? (?:anketu|upitnik)|(?:čini|činilo|činili)(?: je| su)? uzorak)(?![\p{L}])/iu;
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
const NOT_FINAL_RE = /planira|predvi[dđ]|trebal|poslan|pozvan|zamoljen|distribuir|nakon|isključ|konačn|valjan|odustal/iu;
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
  occurrence: NumericOccurrence;
}

interface StudyClaimsResult {
  conflicts: NumericConflictCandidate[];
  totalMatches: number;
}

const INTERVIEW_RE = new RegExp(
  `(?:(?:proveden|obavljen|vođen)[oi](?: je| su)? (?:ukupno )?)${NUM} (?:(?:polustrukturiran|strukturiran|dubinsk|individualn)\\p{L}* )?intervjua?(?![\\p{L}])( sa? \\p{L}+)?`,
  'iu',
);
const ADDITIONAL_RE = /zatim|potom|dodatn|naknadn|(?:^|[^\p{L}])još(?![\p{L}])/iu;
const PERIOD_TOPIC_RE = /istraživanj|anketiranj|anket[aeu]|prikupljanj\p{L}* podataka/iu;
const PERIOD_VERB_RE = /proveden|provođen|trajal|prikupljeni|proveli smo|provela sam/iu;
const YEAR_RE = /(^|[^\p{L}\p{N}.,])((?:19|20)\d{2})(?![\p{L}\p{N}]|,\d)/gu;

const SHARE_RE = new RegExp(
  `(^|[^\\p{L}\\p{N}.,])${NUM} od ${NUM} (?:${PERSON_ALT})\\s*\\(\\s*(\\d{1,3}(?:,\\d+)?)\\s*%`,
  'iu',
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

function personClaims(sentence: string): Array<{ lemma: string; raw: string }> {
  const counted = [...sentence.matchAll(COUNTED_RE)];
  const found: Array<{ lemma: string; raw: string }> = [];
  for (const m of counted) {
    const start = (m.index ?? 0) + m[1].length;
    const end = (m.index ?? 0) + m[0].length;
    const before = sentence.slice(Math.max(0, start - 80), start);
    const after = sentence.slice(end, end + 60);
    if (/^\s*\(\s*\d+(?:,\d+)?\s*%/.test(after)) continue;
    const total = TOTAL_BEFORE_RE.test(before) || (/(?:^|^[Uu]kupno )$/u.test(before) && TOTAL_AFTER_RE.test(after));
    if (!total) continue;
    // "60 studenata i 40 nastavnika": nabrajanje dijelova, nijedan broj nije cijeli uzorak.
    if (/^ (?:i|te|a) \d/u.test(after)) continue;
    const lemma = PERSON_MATCHERS.find(([, re]) => re.test(m[3]))?.[0];
    if (lemma) found.push({ lemma, raw: m[2] });
  }
  const n = UZORAK_N_RE.exec(sentence);
  if (n && !found.some((f) => toInt(f.raw) === toInt(n[1]))) found.push({ lemma: 'ispitanik', raw: n[1] });
  return found;
}

export function analyzeStudyClaims(paragraphs: NumericConsistencyParagraph[], excerptOf: (s: string) => string): StudyClaimsResult {
  const fullText = paragraphs.map((p) => p.text || '').join('\n');
  const severalStudies = SEVERAL_STUDIES_RE.test(fullText);
  // Mjesovite metode: anketni i intervjuski uzorak smiju se razlikovati.
  const mixed = /anket|upitni[kc]/iu.test(fullText) && /intervju|fokus/iu.test(fullText);

  const claims: Claim[] = [];
  const single: NumericConflictCandidate[] = [];
  const addSingle = (kind: string, keyword: string, unit: string, values: string[], occurrence: NumericOccurrence) => {
    const base = `${kind}|p${occurrence.paragraphIndex}`;
    const taken = single.filter((c) => c.id === base || c.id.startsWith(`${base}:`)).length;
    single.push({ id: taken ? `${base}:${taken}` : base, keyword, unit, values, occurrences: [occurrence] });
  };

  for (const p of paragraphs) {
    for (const sentence of splitStudySentences(p.text || '')) {
      if (OTHERS_RE.test(sentence) || NAMED_STUDY_RE.test(sentence) || (OTHERS_VERB_RE.test(sentence) && !OWN_VERB_RE.test(sentence))) continue;
      const at = (value: string): NumericOccurrence => ({ paragraphIndex: p.index, value, excerpt: excerptOf(sentence) });

      const share = SHARE_RE.exec(sentence);
      if (share) {
        const part = toInt(share[2]);
        const whole = toInt(share[3]);
        const real = whole ? (part / whole) * 100 : 0;
        if (whole && part <= whole && Math.abs(real - decimal(share[4])) > 1) {
          const computed = `${String(Math.round(real * 10) / 10).replace('.', ',')} %`;
          addSingle('udio', 'udio', '%', [`${share[4]} %`, computed], at(`${share[4]} %`));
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
        for (const { lemma, raw } of personClaims(sentence)) {
          const key = mixed ? `uzorak|${lemma}|${method}` : `uzorak|${lemma}`;
          claims.push({ key, keyword: lemma, unit: 'osoba', value: raw, numeric: toInt(raw), occurrence: at(raw) });
        }
      }

      const interview = INTERVIEW_RE.exec(sentence);
      // "s nastavnicima" suzuje broj na dio uzorka, osim kad recenica izricito kaze "ukupno".
      if (interview && !ADDITIONAL_RE.test(sentence) && (!interview[2] || /ukupno/iu.test(sentence))) {
        claims.push({ key: 'intervju|broj', keyword: 'intervju', unit: 'kom.', value: interview[1], numeric: toInt(interview[1]), occurrence: at(interview[1]) });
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
  for (const c of claims) buckets.set(c.key, [...(buckets.get(c.key) ?? []), c]);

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
    conflicts.push({ id: key, keyword: group[0].keyword, unit: group[0].unit, values: [...values.values()], occurrences: group.map((c) => c.occurrence) });
  }

  return { conflicts: [...conflicts, ...single], totalMatches: claims.length + single.length };
}
