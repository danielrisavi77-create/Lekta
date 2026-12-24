// L10, provjera A: najave u uvodu prema vlastitim naslovima rada. "U sestom poglavlju iznosi se rasprava", a sestog
// poglavlja nema; "rad ima pet poglavlja", a ima ih cetiri; metodologija najavljena u trecem, a naslov joj je cetvrti.
// Provjerava se samo slaganje najave i grade rada, nikad sadrzaj. Svaka dvojba (brojanje uvoda, naslov bez stila,
// tude poglavlje, dva moguca tumacenja) znaci sutnju, a ne nalaz. Citanje je po rijecima, linearno u duljini teksta.
import type { CoreBlock, CoreDoc, CoreFinding } from './types.ts';
import { normalize, normalizedWithoutLeadingNumber } from './text.ts';

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
const CARDINALS = ['', 'jedno', 'dva', 'tri', 'cetiri', 'pet', 'sest', 'sedam', 'osam', 'devet', 'deset', 'jedanaest', 'dvanaest'];
const CARDINAL_FORMS: Readonly<Record<string, number>> = { dvaju: 2, triju: 3, cetiriju: 4 };
const ORDINAL = /^(prv|drug|trec|cetvrt|pet|sest|sedm|osm|devet|deset|jedanaest|dvanaest)(?:i|o|a|e|u|om|ome|omu|em|emu|og|oga|eg|ega|oj)$/;
const ORDINAL_STEMS = ['prv', 'drug', 'trec', 'cetvrt', 'pet', 'sest', 'sedm', 'osm', 'devet', 'deset', 'jedanaest', 'dvanaest'];

/** Dijelovi iza zakljucka: mogu nositi broj, ali nisu razrada rada. */
const BACK = /^(?:literatura|popis|bibliografija|izvori|reference|references|prilo[gz]|dodat|dodac|privit|sazetak|summary|abstract|zivotopis|izjava|zahvala|kratice|pojmovnik|biljeske)/;
/** Rijec odmah iza "poglavlja" koja kaze da je rijec o poglavlju tudeg teksta. */
const FOREIGN = /^(?:knjig|zakon|pravilnik|konvencij|ugovor|direktiv|prirucnik|monografij|studij|roman|izvjes|izvjestaj|strategij|ustav|povelj|disertacij|udzben|zbornik|zbirk|kodeks|uredb|norm|smjernic|standard|putopis|svoj|njegov|njezin|propis|poslanic|evan[dđ]elj|biblij|dokument|prethodn|drug|dijel|dio)/;
/** Glagoli kojima rad najavljuje vlastitu gradu; bez ijednog recenica nije najava. */
const ANNOUNCES = /^(?:prikaz|prezentir|opis|donos|iznos|iznes|predstavl|predoc|obras|obrazl|objasnj|obra[dđ]|obuhvac|sadrz|daj|dan[aeio]?$|analiz|razmatr|razra[dđ]|izlaz|izloz|navod|slijed|raspravlj|bav[ei]|posvec|planir|utvr[dđ])/;
/** Ono sto smije stajati ispred "u trecem poglavlju" na pocetku recenice. */
const LEAD = /^(?:u|od|nakon|toga|poslije|uvoda|uvodnog|uvodnoga|dijela|zatim|potom|nadalje|naposljetku|na|kraju|konacno|dok|a|i|te|ovog|ovoga|ovom|ovome|rada|radu|diplomskom|zavrsnom|stoga|takoder|tako|samo|se)$/;
/** Dijelovi istrazivackog rada: recenica koja ih najavljuje govori o ovom radu, ne o poglavlju romana ili propisa. */
const COMPONENT = /^(?:rad|rada|radu|metodolog|rezultat|rasprav|zakljuc|istrazivanj|hipotez|uzor[ak]|preporuk|ogranicenj|anket|empirijsk|teorijsk)/;
/** Vise od ovoga nema nijedan rad; "poglavlje 23" je pregovaracko ili zakonsko poglavlje. */
const MAX_CHAPTER = 15;

/** Rijec u recenici koja govori o tudem tekstu ili o dijelu rada, pa se cijela recenica preskace. */
const FOREIGN_SENTENCE = /^(?:autor|autoric|navodi|navode|istice|tvrdi|smatra|knjig|djel(?:o|a|u|om)$|cij(?:a|e|i|u|em|im|oj|ih)$|monografij|roman|zbirk|zbornik|prirucnik|udzben|pregov|dio$|dijel)/;
const OWN = /^(?:rad|rada|radu|radnja|disertacija|diplomski|zavrsni|tekst|seminar)$/;
const COMPOSED = /^(?:ima|sadrzi|obuhvaca|cini|cine|sastoji|sastavljen|podijeljen|razdijeljen|rasclanjen|strukturiran|organiziran|koncipiran)[ao]?$/;
const REST = /^(?:ostal|preostal|prv|sljedec|iduc|zadnj|posljednj|jos|svak)/;
const VERB = /^(?:prikaz|prezentir|daj|opis|donos|iznos|iznes|predstavl|obrazl|obrazlaz|navod|objasnj|slijed|izlaz|izloz|dan)/;
const FILLER = new Set(['se', 'je', 'su', 'rada', 'ovog', 'ovoga', 'provedena', 'provedenog', 'provedeni', 'koristena', 'dobiveni', 'dobivene', 'glavni', 'konacni', 'istrazivacka', 'detaljna', 'cjelokupna']);

type Mention = { readonly n: number; readonly block: number; readonly component: boolean };
type Token = { readonly raw: string; readonly norm: string; readonly end: string };
type Topic = 'metodologija' | 'rezultati' | 'rasprava' | 'zakljucak';
const TOPIC_STEM: Readonly<Record<Topic, string>> = { metodologija: 'metod', rezultati: 'rezultat', rasprava: 'rasprav', zakljucak: 'zakljuc' };

/** Recenice kao nizovi rijeci; `end` je ono sto stoji iza rijeci. Tocka iza broja ili kratice ne zavrsava recenicu. */
function sentences(text: string): Token[][] {
  const words = [...text.normalize('NFC').matchAll(/[\p{L}\p{N}]+(?:\.\p{N}+)*/gu)];
  const out: Token[][] = [];
  let current: Token[] = [];
  words.forEach((m, i) => {
    const from = (m.index ?? 0) + m[0].length;
    const end = (m.input as string).slice(from, words[i + 1]?.index ?? from + 3);
    current.push({ raw: m[0], norm: normalize(m[0]), end });
    const next = words[i + 1]?.[0] ?? '';
    const abbreviation = m[0].length <= 3 || /^\p{N}/u.test(m[0]) || ROMAN.includes(m[0].toLowerCase());
    if (!next || (/[.!?;]/.test(end) && /^[\p{Lu}\p{N}]/u.test(next) && !(abbreviation && !/[!?;]/.test(end)))) {
      out.push(current);
      current = [];
    }
  });
  return out;
}

const ordinalOf = (t: Token): number | null => {
  const word = ORDINAL.exec(t.norm);
  if (word) return ORDINAL_STEMS.indexOf(word[1] as string) + 1;
  if (!/^\s*\./.test(t.end)) return null;
  if (/^\d{1,2}$/.test(t.raw)) return Number(t.raw);
  return /^[IVX]+$/.test(t.raw) ? ROMAN.indexOf(t.norm) + 1 || null : null;
};
const cardinalOf = (t: Token): number | null => {
  if (/^\d{1,2}$/.test(t.raw)) return Number(t.raw);
  const at = CARDINALS.indexOf(t.norm);
  return at > 0 ? at : CARDINAL_FORMS[t.norm] ?? null;
};

/** Broj koji naslov sam nosi: "3. Metode", "III. METODE", "Poglavlje 3", "3 Metode". `null` bez broja, NaN za "3.2". */
function typedNumber(text: string): number | null {
  const m = /^\s*(?:poglavlje\s+)?(\d{1,2}(?:\.\d+)*|[IVX]+(?=[.)]))[.)]?(?:\s|:|$)/iu.exec(text);
  if (!m) return null;
  const value = m[1] as string;
  if (/^[IVX]+$/i.test(value)) return ROMAN.indexOf(value.toLowerCase()) + 1 || null;
  return value.includes('.') ? Number.NaN : Number(value);
}

type Chapter = { readonly text: string; readonly bare: string; readonly block: number; readonly number: number | null };
type Structure = {
  readonly intro: readonly CoreBlock[];
  readonly chapters: readonly Chapter[];
  /** Poglavlja nose brojeve 1, 2, 3 pa je jasno koje je koje. */
  readonly numbered: boolean;
  /** Najveci broj koji se ijednim tumacenjem moze procitati iz naslova. */
  readonly highest: number;
};

/** Kratak odlomak bez zavrsne interpunkcije iza kojeg slijedi dug tekst: moguce poglavlje bez stila naslova. */
function looksLikeHeading(blocks: readonly CoreBlock[], at: number): boolean {
  const b = blocks[at] as CoreBlock;
  const text = b.text.trim();
  if (b.kind !== 'paragraph' || text.length === 0 || text.length > 90 || !/^[\p{Lu}\p{N}]/u.test(text) || /[.,:;!?)]$/.test(text)) return false;
  if (/^(?:tablica|slika|grafikon|tabela|izvor)\b/i.test(text)) return false;
  let next = at + 1;
  while (next < blocks.length && next < at + 6 && !(blocks[next] as CoreBlock).text.trim()) next += 1;
  const following = blocks[next];
  return following?.kind === 'paragraph' && following.text.length > 90;
}

/** Poglavlja od uvoda do popisa literature, ili `null` kad se grada rada ne moze pouzdano procitati. */
function structureOf(doc: CoreDoc): Structure | null {
  const blocks = doc.blocks;
  const headings = blocks.flatMap((b, at) => (b.kind === 'heading' && b.text.trim() ? [{ at, level: b.level ?? 1, block: b.index, text: b.text, bare: normalizedWithoutLeadingNumber(b.text), typed: typedNumber(b.text), auto: b.numbered === true }] : []));
  const exact = headings.filter((h) => /^(?:uvod|uvodn[aoi] (?:razmatranja|dio|poglavlje|rijec))$/.test(h.bare));
  const intros = exact.length > 0 ? exact : headings.filter((h) => h.bare.startsWith('uvod '));
  const intro = intros.length === 1 ? intros[0] : undefined;
  if (!intro) return null;
  const after = headings.filter((h) => h.at >= intro.at);
  if (after.some((h) => h.level < intro.level)) return null;
  const same = after.filter((h) => h.level === intro.level);
  const firstBack = same.findIndex((h) => BACK.test(h.bare));
  const chapters = firstBack < 0 ? same : same.slice(0, firstBack);
  const back = firstBack < 0 ? [] : same.slice(firstBack);
  const concludes = chapters.some((h) => /^(?:umjesto )?zakljuc|^zavrsn/.test(h.bare));
  // Bez zakljucka i bez popisa literature rad vjerojatno jos nije cijel, pa najava ispred grade nije nalaz.
  if (chapters.length < 2 || (!concludes && back.length === 0) || back.some((h) => /zakljuc/.test(h.bare))) return null;
  // Potpoglavlje na razini poglavlja, dijelovi rada ili broj poglavlja na krivoj razini: grada nije pouzdana.
  if (same.some((h) => Number.isNaN(h.typed) || /^(?:\p{L}+ )?dio\b/u.test(h.bare))) return null;
  if (after.some((h) => h.level > intro.level && h.typed !== null && !Number.isNaN(h.typed))) return null;
  const end = back[0]?.at ?? blocks.length;
  for (let at = intro.at + 1; at < end; at += 1) if (looksLikeHeading(blocks, at)) return null;

  const allTyped = chapters.every((h, i) => h.typed === i + 1);
  const allAuto = chapters.every((h) => h.typed === null && h.auto);
  const numbered = allTyped || allAuto;
  // Dijelovi iza zakljucka broje se kad nose broj, ili kad se ni za poglavlja ne vidi nose li ga.
  const backCount = back.filter((h) => !numbered || h.typed !== null || h.auto).length;
  const typedMax = Math.max(0, ...same.map((h) => h.typed ?? 0));
  const second = same[1]?.at ?? end;
  return {
    intro: blocks.slice(intro.at + 1, second).filter((b) => b.kind !== 'heading' && b.kind !== 'table'),
    chapters: chapters.map((h, i) => ({ text: h.text, bare: h.bare, block: h.block, number: numbered ? i + 1 : h.typed })),
    numbered,
    highest: Math.max(chapters.length + backCount, typedMax),
  };
}

/** Redni brojevi uz rijec "poglavlje" na mjestu `at`: ispred ("trecem i cetvrtom") i iza ("poglavlje 3"). */
function announcedNumbers(s: readonly Token[], at: number): number[] {
  const out: number[] = [];
  let j = at - 1;
  while (j >= 0 && /^(?:(?:se|je|su)$|glavn|sredisnj|empirijsk|teorijsk)/.test((s[j] as Token).norm)) j -= 1;
  for (; j >= 0; j -= 1) {
    const t = s[j] as Token;
    const n = ordinalOf(t);
    if (n !== null) out.unshift(n);
    else if (out.length === 0 || !/^(?:i|te|ili|do|od|a|u)$/.test(t.norm)) break;
  }
  const next = s[at + 1];
  if (out.length === 0 && next && /^\s+$/.test((s[at] as Token).end) && /^\d{1,2}(?:\.\d+)*$/.test(next.raw)) out.push(Number(next.raw.split('.')[0]));
  return out;
}

/** Tema koju recenica najavljuje odmah iza glagola: "prikazuje se metodologija". Sve drugo je `null`. */
function announcedTopic(s: readonly Token[], at: number): { topic: Topic; words: string[] } | null {
  let stop = at + 1;
  while (stop < s.length && stop < at + 12 && !(s[stop] as Token).norm.startsWith('poglavlj') && ordinalOf(s[stop] as Token) === null) stop += 1;
  const words = s.slice(at + 1, stop).map((t) => t.norm);
  if (words.some((w) => /^(?:dosadasnj|prethodn|ranij|drug|teorij|literatur)/.test(w))) return null;
  let i = 0;
  while (i < words.length && FILLER.has(words[i] as string)) i += 1;
  if (!VERB.test(words[i] ?? '')) return null;
  i += 1;
  while (i < words.length && FILLER.has(words[i] as string)) i += 1;
  const word = words[i] ?? '';
  // Tema je samostalna: "metode istrazivanja." da, "metode istrazivanja tla" i "rasprava o slobodi" ne.
  let last = i;
  const closed = () => last + 1 >= words.length || /^\s*[.,;:]/.test((s[at + 1 + last] as Token).end);
  while (!closed() && last < i + 3 && /^(?:istraziv|provede|ankete|mjerenja|rada|intervju)/.test(words[last + 1] as string)) last += 1;
  const ending = closed();
  const next = last > i ? words[i + 1] as string : '';
  const topic: Topic | null = /^metodologij[aue]$/.test(word) || (word === 'metode' && next !== '') ? 'metodologija'
    : /^rezultat[ie]$/.test(word) ? 'rezultati' : /^raspravu?a?$/.test(word) ? 'rasprava' : /^zakljuc(?:ak|ci|ke)$/.test(word) ? 'zakljucak' : null;
  return topic && ending ? { topic, words: words.slice(i) } : null;
}

/** Poglavlje na koje tema sigurno pripada, kad to nije najavljeno poglavlje; inace `null`. */
function chapterOfTopic(doc: CoreDoc, s: Structure, n: number, topic: Topic, words: readonly string[]): number | null {
  const stem = TOPIC_STEM[topic];
  const named = doc.blocks.filter((b) => b.kind === 'heading' && normalize(b.text).includes(stem));
  const at = s.chapters.findIndex((c) => c.block === named[0]?.index);
  const announced = s.chapters[n - 1];
  if (!s.numbered || named.length !== 1 || at < 0 || at === n - 1 || !announced) return null;
  const shared = words.some((w) => w.length >= 5 && announced.bare.includes(w.slice(0, 5)));
  return shared ? null : at + 1;
}

/**
 * Najavljuje li recenica poglavlja OVOGA rada. Ispred prvog rednog broja smije stajati samo uvodna rijec ("Nakon
 * uvoda, u trecem ...") ili bezlicni glagol najave ("Metodologija je opisana u ...", "Rezultati se iznose u ...").
 * "Ustav u trecem poglavlju jamci" i "Kovac o tome pise u petom poglavlju" zato nisu najave.
 */
function announcesOwnChapters(s: readonly Token[]): boolean {
  if (!s.some((t) => ANNOUNCES.test(t.norm))) return false;
  let first = s.findIndex((t) => t.norm.startsWith('poglavlj'));
  const ordinal = s.findIndex((t) => ordinalOf(t) !== null);
  if (ordinal >= 0 && ordinal < first) first = ordinal;
  const lead = s.slice(0, first).map((t) => t.norm);
  if (lead.every((w) => LEAD.test(w) || /^(?:glavn|sredisnj|empirijsk|teorijsk|zavrsn)/.test(w))) return true;
  if (lead.some((w) => FOREIGN.test(w) && !/^drug/.test(w))) return false;
  return lead.some((w, i) => ANNOUNCES.test(w) && (/^(?:se|je|su)$/.test(lead[i - 1] ?? '') || /^(?:se|je|su)$/.test(lead[i + 1] ?? '')));
}

/** Nalazi `announced-missing`, `announced-count` i `announced-topic`. Bez nalaza vraca prazan popis. */
export function checkAnnouncements(doc: CoreDoc): CoreFinding[] {
  const structure = structureOf(doc);
  if (!structure) return [];
  const { chapters, highest, numbered } = structure;
  const found = chapters.length;
  const out: CoreFinding[] = [];
  const seen = new Set<string>();
  const add = (id: string, block: number, values: Record<string, string | number>) => {
    const key = `${id}:${Object.values(values).join(':')}`;
    if (!seen.has(key)) out.push({ area: 'announcements', id, status: 'info', values, block });
    seen.add(key);
  };
  const mentions: Mention[] = [];
  const named = new Set<number>();
  let described = false;
  for (const b of structure.intro) {
    if (/\([^()]{0,80}\b(?:1[5-9]|20)\d\d/.test(b.text) && !/\brad/i.test(b.text)) continue;
    for (const s of sentences(b.text)) {
      if (s.some((t) => FOREIGN_SENTENCE.test(t.norm))) continue;
      const announces = announcesOwnChapters(s);
      const component = announces && s.some((x) => COMPONENT.test(x.norm));
      // "U drugom poglavlju ..., u trecem ..., u cetvrtom ...": izostavljena rijec ipak potvrduje da uvod opisuje rad.
      if (announces) s.forEach((t, at) => {
        const n = /^(?:u|a)$/.test(s[at - 1]?.norm ?? '') && !/^(?:stoljec|razred|godin|dijel)/.test(s[at + 1]?.norm ?? '') ? ordinalOf(t) : null;
        if (n !== null && n <= highest) named.add(n);
      });
      s.forEach((t, at) => {
        if (!t.norm.startsWith('poglavlj')) return;
        const following = s.slice(at + 1, at + 3).filter((x) => !/^\d/.test(x.raw));
        // "poglavlje Zakona", "poglavlje Evandelja po Mateju", "Ustav u trecem poglavlju": poglavlje tudeg teksta.
        if (following.some((x) => FOREIGN.test(x.norm)) || /^\p{Lu}/u.test(following[0]?.raw ?? '')) return;
        const numbers = announces ? announcedNumbers(s, at) : [];
        for (const n of numbers) mentions.push({ n, block: b.index, component });
        const only = numbers.length === 1 ? numbers[0] as number : null;
        const about = only !== null ? announcedTopic(s, at) : null;
        const actual = about && only !== null ? chapterOfTopic(doc, structure, only, about.topic, about.words) : null;
        if (about && only !== null && actual !== null) add('announced-topic', b.index, { topic: about.topic, number: only, actual });
        // "Rad ima pet poglavlja": broj do dvije rijeci ispred, a prije njega rad i glagol sastava.
        for (let j = at - 1; j >= Math.max(0, at - 3); j -= 1) {
          const claimed = cardinalOf(s[j] as Token);
          if (claimed === null || ordinalOf(s[j] as Token) !== null) continue;
          const before = s.slice(Math.max(0, j - 20), j).map((x) => x.norm);
          const own = before.some((w) => OWN.test(w)) && before.some((w) => COMPOSED.test(w)) && !REST.test(before.at(-1) ?? '') && !before.some((w) => /^koj/.test(w));
          // Uvod i zakljucak se smiju, ali ne moraju brojati; bez brojeva uz naslove manjak nije siguran.
          if (own) described = true;
          if (own && claimed <= MAX_CHAPTER && (claimed > highest || (numbered && claimed > 1 && claimed < found - 2 && /^\s*[.,;]/.test(t.end)))) add('announced-count', b.index, { claimed, found });
          break;
        }
      });
    }
  }
  // Jedna usputna recenica moze govoriti o poglavlju knjige. Nalaz trazi potvrdu da uvod opisuje ovaj rad:
  // naveden broj poglavlja, dio istrazivackog rada u istoj recenici ili jos dva najavljena poglavlja koja postoje.
  for (const m of mentions) if (m.n <= highest) named.add(m.n);
  for (const m of mentions) {
    if (m.n > highest && m.n <= MAX_CHAPTER && (described || m.component || named.size >= 2)) add('announced-missing', m.block, { number: m.n, found });
  }
  return out;
}
