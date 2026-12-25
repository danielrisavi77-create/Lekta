/**
 * Deterministicka SAVJETODAVNA provjera cestih hrvatskih gramatickih i stilskih pogresaka u
 * akademskom tekstu. READ-ONLY i NE-GENERATIVNA (kao registerLint/typoLint): samo oznacava i
 * predlaze, NIKAD ne prepisuje tekst i NE ulazi u bodovnu ocjenu. Radi lokalno nad odlomcima;
 * details.grammarLint se ne salje na mrezu (sanitizeAnalysisResult zadrzava samo whitelist).
 *
 * NIZAK FALSE-POSITIVE je apsolutni prioritet: bolje propustiti nego lazno optuziti. Zato:
 *  - poklapanje je CJELORIJECNO (granica bez \b koji je ASCII i bez lookbehind zbog Safarija <16.4):
 *    vodeca granica je (^|ne-slovo), izraz je grupa 2, prateca granica je lookahead. Time izvedenice
 *    NE okidaju pravilo (npr. "nemogu" ne hvata "nemoguce", "talas" ne hvata "talasoterapija").
 *  - dio provjera je case-sensitive (samo mala slova) da vlastita imena i kratice (Netreba, Ostrvo,
 *    JEL) ne okidaju; posljedica je da se recenicno-inicijalne (velikim slovom) greske propustaju.
 *  - rizicne kategorije su namjerno SUZENE na lingvisticki cvrst podskup (npr. s/sa samo kad nema
 *    suglasnickog skupa o kojem bi se moglo raspravljati; da+prezent samo 1. lice modalni glagol + da + glagol na -m/-mo, tj. isti subjekt).
 *
 * Pravila potjecu iz adversarijalno verificiranog skupa (workflow), pa su rucno kurirana: spojena,
 * suzena i procisceni su ocito pogresni prijedlozi (npr. "izvjestaj" JEST hrvatski standard).
 */

export interface GrammarFinding {
  /** 0-based indeks odlomka (poravnat s registerLint/typoLint; UI pribraja +1). */
  paragraphIndex: number;
  kind: string;
  excerpt: string;
  suggestion: string;
}

export * from './grammar-hr-labels';
import {
  KIND_NE_SPOJENO,
  KIND_KONDICIONAL,
  KIND_DA_PREZENT,
  KIND_VEZNIK,
  KIND_JE_LI,
  KIND_S_SA,
  KIND_SRBIZAM,
  KIND_PLEONAZAM,
  KIND_ADMINISTRATIVIZAM,
  KIND_IJE_JE,
  KIND_ZAREZ,
  KIND_ANGLIZAM,
  KIND_SROCNOST,
} from './grammar-hr-labels';

const EXCERPT_RADIUS = 24;
const EXCERPT_MAX = 70;

function excerptAt(text: string, index: number, length: number): string {
  const start = Math.max(0, index - EXCERPT_RADIUS);
  const end = Math.min(text.length, index + length + EXCERPT_RADIUS);
  const ex = text.slice(start, end).trim();
  return ex.length > EXCERPT_MAX ? ex.slice(0, EXCERPT_MAX).trimEnd() : ex;
}

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Isti popis izraza trazi se u svakom odlomku, pa se izraz slaze jednom po popisu, a ne jednom po odlomku. */
const PHRASE_REGEX = new WeakMap<string[], RegExp>();
function phraseRegex(phrases: string[], caseSensitive: boolean): RegExp {
  const flags = caseSensitive ? 'gu' : 'giu';
  const cached = PHRASE_REGEX.get(phrases);
  if (cached?.flags === flags) return cached;
  const alt = phrases.slice().sort((a, b) => b.length - a.length).map(esc).join('|');
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${alt})(?=$|[^\\p{L}\\p{N}])`, flags);
  PHRASE_REGEX.set(phrases, re);
  return re;
}

/** Iterira cjelorijecna poklapanja bilo kojeg izraza (duzi imaju prednost u alternaciji). */
function* boundedFind(
  text: string,
  phrases: string[],
  caseSensitive: boolean,
): Generator<{ m: string; at: number }> {
  if (!phrases.length) return;
  const re = phraseRegex(phrases, caseSensitive);
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    yield { m: m[2], at: m.index + m[1].length };
    if (m.index === re.lastIndex) re.lastIndex++; // zastita od praznog poklapanja
  }
}

interface PhraseOpts {
  caseSensitive?: boolean;
  /** Preskoci ako izraz slijedi rijec "li" (npr. "bi li" je ispravan 3. lice, nije greska). */
  skipIfLi?: boolean;
  /** Preskoci ako je poklopljeni tekst SVE velikim slovima (kratica, npr. JEL). */
  skipAllCaps?: boolean;
  /** Preskoci ako izrazu neposredno prethodi samostalno „s”/„sa” (npr. „obzirom” unutar ispravnog
   *  „s obzirom”). Bez lookbehinda: provjerava tekst prije poklapanja. */
  skipIfPrecededByS?: boolean;
  /** Iznimka ovisna o kontekstu: `before` je tekst odlomka prije pogotka, `after` poslije njega. */
  skip?: (before: string, hit: string, after: string) => boolean;
}

/** Generic runner: za svaki izraz iz mape prijedlog je pridruzena vrijednost. */
function runPhraseMap(
  paragraphs: string[],
  out: GrammarFinding[],
  kind: string,
  entries: Array<[string, string]>,
  opts: PhraseOpts = {},
): void {
  const phrases = entries.map((e) => e[0]);
  const sugg = new Map(entries.map((e) => [e[0].toLowerCase(), e[1]]));
  paragraphs.forEach((p, pi) => {
    for (const hit of boundedFind(p, phrases, !!opts.caseSensitive)) {
      if (opts.skipAllCaps && hit.m.length > 1 && hit.m === hit.m.toUpperCase() && hit.m !== hit.m.toLowerCase()) continue;
      if (opts.skipIfLi) {
        const after = p.slice(hit.at + hit.m.length);
        if (/^\s+li(?:$|[^\p{L}\p{N}])/u.test(after)) continue;
      }
      if (opts.skipIfPrecededByS && /(?:^|[^\p{L}\p{N}])(?:s|sa)\s+$/iu.test(p.slice(0, hit.at))) continue;
      if (opts.skip && opts.skip(p.slice(0, hit.at), hit.m, p.slice(hit.at + hit.m.length))) continue;
      const s = sugg.get(hit.m.toLowerCase());
      if (s === undefined) continue;
      out.push({ paragraphIndex: pi, kind, excerpt: excerptAt(p, hit.at, hit.m.length), suggestion: s });
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 1. Nijek "ne" pisan sastavljeno s glagolom (treba rastavljeno). Case-sensitive (mala slova) da
//    prezimena (Netreba, Nedam) i recenicno-inicijalne velike ne okidaju. Cjelorijecno poklapanje
//    automatski izuzima izvedenice (nemoguce, neznanje, nebitan, nevolja...).
// ---------------------------------------------------------------------------------------------
const NE_VERB = [
  'nemogu', 'nemože', 'nemožeš', 'nemožemo', 'nemožete',
  'neznam', 'neznaš', 'nezna', 'neznamo', 'neznate', 'neznaju',
  'netreba', 'netrebam', 'netrebaš', 'netrebamo', 'netrebate', 'netrebaju', 'netrebalo', 'netrebao', 'netrebala', 'netrebali', 'netrebale',
  'nebi', 'nebih', 'nebismo', 'nebiste',
  'nesmije', 'nesmiješ', 'nesmijem', 'nesmijemo', 'nesmijete', 'nesmiju',
  'nedam', 'nedaš', 'nedamo', 'nedaju',
  'neželim', 'neželiš', 'neželi', 'neželimo', 'neželite', 'nežele',
  'nevolim', 'nevoliš', 'nevoli', 'nevolimo', 'nevolite', 'nevole',
];

function checkNeSpojeno(paragraphs: string[], out: GrammarFinding[]): void {
  const entries = NE_VERB.map((w) => [w, `nijek „ne” piše se rastavljeno: „ne ${w.slice(2)}”`] as [string, string]);
  runPhraseMap(paragraphs, out, KIND_NE_SPOJENO, entries, { caseSensitive: true });
}

// ---------------------------------------------------------------------------------------------
// 2. Kondicional: slaganje pomocnog glagola s licem uz izrazenu zamjenicu. Preskace "bi li" (upitni
//    3. lice). Cjelorijecna zamjenica ("moja bi", "svi bi" ne okidaju).
// ---------------------------------------------------------------------------------------------
const KONDICIONAL: Array<[string, string]> = [
  ['ja bi', 'ja bih'], ['ja bismo', 'ja bih'],
  ['mi bi', 'mi bismo'], ['mi bih', 'mi bismo'],
  ['vi bi', 'vi biste'], ['vi bih', 'vi biste'], ['vi bismo', 'vi biste'],
];

/** „VI bi” je rimski broj (poglavlje VI), a „kad mi bi jasno” aorist od „biti”: nije kondicional. */
function kondicionalIznimka(before: string, hit: string): boolean {
  const zamjenica = hit.split(' ')[0];
  if (zamjenica.length > 1 && zamjenica === zamjenica.toUpperCase() && hit.endsWith('bi')) return true;
  return /(?:^|[^\p{L}])(?:kad|kada|čim|tad|tada)\s+$/iu.test(before.slice(-12));
}

function checkKondicional(paragraphs: string[], out: GrammarFinding[]): void {
  const entries = KONDICIONAL.map(([t, c]) => [t, `slaganje kondicionala s licem: „${t}” → „${c}”`] as [string, string]);
  runPhraseMap(paragraphs, out, KIND_KONDICIONAL, entries, { skipIfLi: true, skip: kondicionalIznimka });
  checkKondicionalMi(paragraphs, out);
}

// 2b. Izostavljena zamjenica, a pisac nedvosmisleno govori o sebi: "S obzirom na nase rezultate, mogli
//     bi zakljuciti da..." -> "mogli bismo". "mogli bi" je ispravno za 3. lice, zato se traze SVI uvjeti:
//     recenica pocinje okvirom 1. lica mnozine, glagolski sklop stoji odmah iza njega (bez mjesta za
//     drugi subjekt), infinitiv je autorski cin (zakljuciti, reci...) i slijedi "da"/"kako".
//     Oblici (mi bismo radili): https://matura.ihjj.hr/morfologija.html
const KOND_PRILOG = '(?:(?:stoga|dakle|tako|zato|pa|no|također|ipak)\\s+)?';
const KOND_PARTICIP = '(?:mogli|mogle|trebali|trebale)';
const KOND_CIN =
  '(?:zaključiti|reći|ustvrditi|tvrditi|pretpostaviti|istaknuti|konstatirati|kazati|dodati|primijetiti|naglasiti)' +
  '(?=\\s+(?:da|kako)(?!\\p{L}))';
const KOND_MI_OKVIR = [
  // "S obzirom na nase rezultate, mogli bi ..." / "..., stoga bi mogli ..."
  `(?:s obzirom na|na temelju|prema|iz)\\s+naš\\p{L}*[^,;:]{0,60},\\s*(?:${KOND_PRILOG}${KOND_PARTICIP}\\s+bi|(?:stoga|dakle|tako|zato)\\s+bi\\s+${KOND_PARTICIP})`,
  // "Smatramo da bi mogli ..."
  `(?:smatramo|vjerujemo|mislimo)\\s+(?:da|kako)\\s+bi\\s+${KOND_PARTICIP}`,
];

function checkKondicionalMi(paragraphs: string[], out: GrammarFinding[]): void {
  const re = new RegExp(`(^|[.!?]\\s+)((?:${KOND_MI_OKVIR.join('|')})\\s+${KOND_CIN})`, 'giu');
  paragraphs.forEach((p, pi) => {
    for (const m of p.matchAll(re)) {
      const at = (m.index ?? 0) + m[1].length;
      const sklop = m[2].search(/(?:mogl|trebal|bi\s+(?:mogl|trebal))[ie]/iu);
      out.push({
        paragraphIndex: pi,
        kind: KIND_KONDICIONAL,
        excerpt: excerptAt(p, at + Math.max(sklop, 0), m[2].length - Math.max(sklop, 0)),
        suggestion: 'govorite li o sebi (1. lice množine), piše se „bismo”: „mogli bismo”, a ne „mogli bi”',
      });
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 3. "da" + prezent umjesto infinitiva (srbizam) uz ISTI subjekt: modalni/fazni glagol ILI futurski
//    pomocni glagol u 1. licu (jd. ili mn.) + "da" + glagol u 1. licu. Zavrsetak -m/-mo sam NIJE
//    dovoljan ("zelim da tim ostane", "moram da svim sudionicima...", "da problem bude"), pa se priznaju
//    samo poznati oblici i nastavci koje imaju iskljucivo glagoli (-iram, -ujem, -avam, -ivam). Time je
//    subjekt implicitno isti (razlicit subjekt npr. "moram da dodjes" -> zavrsava na -s, ne okida).
//    Futur: "ću/ćemo da radim(o)" -> "radit ću / radit ćemo". 3. lice (mora/moze, kolizija s "more/sea"
//    i epistemickim "mora da je"; ce da) je NAMJERNO izostavljeno.
// ---------------------------------------------------------------------------------------------
const DA_MODALI_1 = [
  'moram', 'moramo', 'mogu', 'možemo', 'želim', 'želimo', 'hoću', 'hoćemo',
  'trebam', 'trebamo', 'pokušavam', 'pokušavamo', 'namjeravam', 'namjeravamo',
  'počinjem', 'počinjemo', 'nastavljam', 'nastavljamo', 'prestajem', 'prestajemo',
  'ću', 'ćemo', // futurski pomocni glagol 1. lica ("ću da napišem" -> "napisat ću")
];

const DA_GLAGOLI_1 = new Set(('idem odem dođem pođem uđem nađem prođem izađem krenem stignem ostanem budem ' +
  'vidim napišem pišem čitam pročitam znam saznam radim napravim uradim učinim kažem dam dodam predam prodam ' +
  'uzmem počnem završim dovršim riješim objasnim istaknem naglasim opišem prikažem pokažem dokažem potvrdim ' +
  'provjerim odredim utvrdim usporedim izračunam izmjerim ispitam provedem predstavim iznesem navedem uvedem ' +
  'odgovorim postavim pokušam uspijem vratim pomognem naučim upišem položim pripremim prikupim obradim ' +
  'primijenim razumijem prihvatim odlučim izaberem odaberem koristim upotrijebim pogledam promotrim ' +
  'razmotrim govorim razgovaram mislim pretpostavim zaključim odustanem nastavim spavam gledam').split(' '));

function jeGlagol1Lica(rijec: string): boolean {
  const jednina = rijec.toLowerCase().replace(/mo$/u, 'm');
  return DA_GLAGOLI_1.has(jednina) || /(?:iram|ujem|avam|ivam)$/u.test(jednina);
}

function checkDaPrezent(paragraphs: string[], out: GrammarFinding[]): void {
  const alt = DA_MODALI_1.slice().sort((a, b) => b.length - a.length).map(esc).join('|');
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])((?:${alt}) da (\\p{L}+m(?:o)?))(?=$|[^\\p{L}\\p{N}])`, 'giu');
  paragraphs.forEach((p, pi) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(p)) !== null) {
      if (!jeGlagol1Lica(m[3])) continue;
      const at = m.index + m[1].length;
      out.push({
        paragraphIndex: pi,
        kind: KIND_DA_PREZENT,
        excerpt: excerptAt(p, at, m[2].length),
        suggestion: 'uz isti subjekt hrvatski standard traži infinitiv, ne „da” + prezent (npr. „moram ići”, „napisat ću” umjesto „moram da idem”, „ću da napišem”)',
      });
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 4. Veznici/prijedlozi: "s obzirom na to da", "u vezi s" + instrumental. Cjelorijecno; duzi izrazi
//    imaju prednost (obzirom na to da prije obzirom na).
// ---------------------------------------------------------------------------------------------
const VEZNIK: Array<[string, string]> = [
  ['obzirom na to da', 's obzirom na to da'], ['obzirom na to', 's obzirom na to'],
  ['obzirom da', 's obzirom na to da'], ['obzirom na', 's obzirom na'],
  ['sa obzirom', 's obzirom'],
  ['s obzirom da', 's obzirom na to da'], ['s obzirom kako', 's obzirom na to da'],
  ['u vezi toga', 'u vezi s tim'], ['u vezi tog', 'u vezi s tim'],
  ['u vezi čega', 'u vezi s čim'], ['u vezi ovoga', 'u vezi s ovim'],
  ['u vezi onoga', 'u vezi s onim'], ['u vezi svega', 'u vezi sa svim'],
  ['u vezi navedenog', 'u vezi s navedenim'], ['u vezi navedenoga', 'u vezi s navedenim'],
  ['u vezi vašeg', 'u vezi s Vašim'], ['u vezi vaše', 'u vezi s Vašom'],
  ['u svezi s', 'u vezi s'], ['u svezi sa', 'u vezi sa'],
  ['u svezi toga', 'u vezi s tim'], ['u svezi navedenog', 'u vezi s navedenim'],
  ['vezano za navedeno', 'u vezi s navedenim'], ['vezano uz navedeno', 'u vezi s navedenim'],
  ['vezano na navedeno', 'u vezi s navedenim'], ['vezano za to da', 'u vezi s tim da'],
  // pleonazam veznika: https://matura.ihjj.hr/sintaksa.html
  ['zbog toga jer', 'zbog toga što” ili samo „jer'],
];

function checkVeznik(paragraphs: string[], out: GrammarFinding[]): void {
  const entries = VEZNIK.map(([t, c]) => [t, `hrvatski standard: „${t}” → „${c}”`] as [string, string]);
  runPhraseMap(paragraphs, out, KIND_VEZNIK, entries, { skipIfPrecededByS: true });
}

// ---------------------------------------------------------------------------------------------
// 5. Upitna cestica "je li" (i inverzija) umjesto "jeli/jel/da li/dal". skipAllCaps stiti kraticu JEL.
//    "jeli su/smo/ste" (glagol jesti) izuzet je jer nije u triggerima (samo "jeli" + upitna rijec).
// ---------------------------------------------------------------------------------------------
const JE_LI: Array<[string, string]> = [
  ['jeli to', 'je li to'], ['jeli tako', 'je li tako'], ['jeli istina', 'je li istina'],
  ['jeli moguće', 'je li moguće'], ['jeli moguce', 'je li moguće'],
  ['jeli točno', 'je li točno'], ['jeli tocno', 'je li točno'],
  ['jeli potrebno', 'je li potrebno'], ['jeli ovo', 'je li ovo'], ['jeli stvarno', 'je li stvarno'],
  ['jel', 'je li'], ["jel'", 'je li'], ['jelda', 'je li'], ['jel da', 'je li'],
  ['da li je', 'je li'], ['da li su', 'jesu li'], ['da li će', 'hoće li'], ['da li ce', 'hoće li'],
  ['da li ima', 'ima li'], ['da li može', 'može li'], ['da li moze', 'može li'],
  ['da li mogu', 'mogu li'], ['da li postoji', 'postoji li'], ['da li treba', 'treba li'],
  ["dal'", 'je li'], ['dal je', 'je li'], ['dal li', 'je li'], ['dal ima', 'ima li'],
];

function checkJeLi(paragraphs: string[], out: GrammarFinding[]): void {
  const entries = JE_LI.map(([t, c]) => [t, `upitna čestica: „${t}” → „${c}”`] as [string, string]);
  runPhraseMap(paragraphs, out, KIND_JE_LI, entries, { skipAllCaps: true });
}

// 6d. "sa" stoji ispred s, š, z, ž, teskih skupova (ks, ps...) i "mnom", inace "s"
//     (https://matura.ihjj.hr/sintaksa.html). Skupovi su sporni, pa se "sa -> s" predlaze samo kad iza
//     prvog glasa (ukljucujuci lj, nj, dz) odmah dolazi samoglasnik, a "s -> sa" samo ispred s/š/z/ž
//     rijeci s nastavkom instrumentala (inace je "s" sekunda ili varijabla: "30 s zatim").
function checkSSaSuglasnik(p: string, pi: number, out: GrammarFinding[]): void {
  const push = (at: number, length: number, suggestion: string) =>
    out.push({ paragraphIndex: pi, kind: KIND_S_SA, excerpt: excerptAt(p, at, length), suggestion });
  const reSa = /(^|[^\p{L}\p{N}])sa\s+(?=(?:lj|nj|dž|[bcčćdđfghjklmnprtv])[aeiou])(?!(?:da|ne)(?!\p{L}))/gu;
  for (const m of p.matchAll(reSa)) {
    push((m.index ?? 0) + m[1].length, 2, 'ovdje se piše „s”; „sa” stoji ispred s, š, z, ž, teških skupova i „mnom”');
  }
  const reS = /(^|[^\p{L}\p{N}'’])s\s+(?=[sšzž]\p{L}{1,}(?:om|em|im|ima|ama)(?!\p{L}))(?!(?:zatim|sasvim|sobom)(?!\p{L}))/gu;
  for (const m of p.matchAll(reS)) {
    const at = (m.index ?? 0) + m[1].length;
    if (/\d\s*$/u.test(p.slice(Math.max(0, at - 4), at))) continue;
    push(at, 1, 'ispred riječi na s, š, z, ž piše se „sa” (npr. „sa sestrom”, „sa zahvalnošću”)');
  }
}

// ---------------------------------------------------------------------------------------------
// 6. Prijedlog s/sa (SUZENO na lingvisticki cvrste slucajeve): "sa" + rijec na samoglasnik uvijek je
//    "s" (sa autom -> s autom); ispred "mnom" i "sobom" uvijek "sa". Suglasnici su u 6d gore; skupovi
//    suglasnika su NAMJERNO izostavljeni (visok FP).
// ---------------------------------------------------------------------------------------------
function checkSSa(paragraphs: string[], out: GrammarFinding[]): void {
  // 6a. "sa" + rijec koja pocinje samoglasnikom -> "s". Preskace set-fraze "sa i bez" / "sa ili".
  const reVok = /(^|[^\p{L}\p{N}])(sa)\s+(?=[aeiouAEIOU])(\p{L}+)/gu;
  // 6b. "s mnom" -> "sa mnom".
  paragraphs.forEach((p, pi) => {
    reVok.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = reVok.exec(p)) !== null) {
      const next = (m[3] || '').toLowerCase();
      if (next === 'i' || next === 'ili') continue; // "sa i bez", "sa ili bez"
      const at = m.index + m[1].length;
      out.push({
        paragraphIndex: pi,
        kind: KIND_S_SA,
        excerpt: excerptAt(p, at, 2),
        suggestion: 'ispred riječi na samoglasnik piše se „s”, ne „sa” (npr. „s autom”, „s Ivanom”)',
      });
      if (m.index === reVok.lastIndex) reVok.lastIndex++;
    }
    checkSSaSuglasnik(p, pi, out);
    for (const hit of boundedFind(p, ['s mnom'], false)) {
      out.push({
        paragraphIndex: pi,
        kind: KIND_S_SA,
        excerpt: excerptAt(p, hit.at, hit.m.length),
        suggestion: 'ispred „mnom” piše se „sa”: „sa mnom”',
      });
    }
    // 6c. "s sobom" -> "sa sobom" (dva ista suglasnika traze "sa"). Cjelorijecno; "sa sobom" ostaje cist.
    for (const hit of boundedFind(p, ['s sobom'], false)) {
      out.push({
        paragraphIndex: pi,
        kind: KIND_S_SA,
        excerpt: excerptAt(p, hit.at, hit.m.length),
        suggestion: 'ispred „sobom” piše se „sa”: „sa sobom”',
      });
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 7. Nestandardni (srpski) oblici -> hrvatski standard. Case-sensitive (mala slova) da vlastita
//    imena/naslovi (Ostrvo s blagom, Saobracajni fakultet) ne okidaju. Cjelorijecno (izvedenice
//    poput "talasoterapija" izuzete). Grupe: forme -> osnovni standard.
// ---------------------------------------------------------------------------------------------
const SRBIZMI: Array<{ forms: string[]; std: string }> = [
  { forms: ['hiljada', 'hiljadu', 'hiljade', 'hiljadi', 'hiljadom', 'hiljadama'], std: 'tisuća' },
  { forms: ['talas', 'talasa', 'talasu', 'talasom', 'talasi', 'talase', 'talasima'], std: 'val' },
  { forms: ['vazduh', 'vazduha', 'vazduhu', 'vazduhom', 'vazdušni', 'vazdušna', 'vazdušno', 'vazdušne', 'vazdušnih', 'vazdušnog'], std: 'zrak (zračni)' },
  { forms: ['izvinjenje', 'izvinjenja', 'izvinjenju', 'izvinjenjem', 'izviniti', 'izvinite', 'izvini', 'izvinjavam', 'izvinjava', 'izvinjavamo'], std: 'isprika / ispričati se' },
  { forms: ['porodični', 'porodična', 'porodično', 'porodičnu', 'porodičnog', 'porodičnom', 'porodičnoj', 'porodičnih', 'porodičnim'], std: 'obiteljski' },
  { forms: ['uslov', 'uslova', 'uslovu', 'uslovom', 'uslovi', 'uslovima', 'uslove', 'uslovni', 'uslovna', 'uslovno', 'uslovljen', 'uslovljena', 'uslovljava', 'bezuslovno', 'bezuslovan'], std: 'uvjet (uvjetovati)' },
  { forms: ['sudija', 'sudije', 'sudiji', 'sudiju', 'sudijom', 'sudijama', 'sudijski', 'sudijska', 'sudijsko'], std: 'sudac (suca, sutkinja)' },
  { forms: ['ostrvo', 'ostrva', 'ostrvu', 'ostrvom', 'ostrvima', 'ostrvski', 'ostrvska', 'ostrvsko'], std: 'otok (otočni)' },
  { forms: ['hljeb', 'hljeba', 'hljebu', 'hljebom', 'hleb', 'hleba', 'hlebu', 'hlebom'], std: 'kruh' },
  { forms: ['sedmično', 'sedmični', 'sedmična', 'sedmične', 'sedmičnu', 'sedmičnog', 'sedmičnom', 'sedmičnih', 'sedmičnim'], std: 'tjedni / tjedno' },
  { forms: ['saobraćaj', 'saobraćaja', 'saobraćaju', 'saobraćajem', 'saobraćajni', 'saobraćajna', 'saobraćajno', 'saobraćajnih', 'saobraćajnica'], std: 'promet (prometni)' },
  { forms: ['fabrika', 'fabrike', 'fabrici', 'fabriku', 'fabrikom', 'fabrikama', 'fabrički', 'fabrička', 'fabričko'], std: 'tvornica (tvornički)' },
  { forms: ['sopstven', 'sopstveni', 'sopstvena', 'sopstveno', 'sopstvenu', 'sopstvenom', 'sopstvenih', 'sopstvenim', 'sopstvenog'], std: 'vlastiti' },
  { forms: ['obezbijediti', 'obezbijedi', 'obezbijedio', 'obezbijedila', 'obezbijeđen', 'obezbjeđenje', 'obezbediti', 'obezbedi', 'obezbedio', 'obezbeđenje'], std: 'osigurati (osiguranje)' },
  { forms: ['prisustvo', 'prisustva', 'prisustvu', 'prisustvom', 'prisustvovati', 'prisustvuje', 'prisustvujem', 'prisustvuju', 'prisustvovao', 'prisustvovala'], std: 'nazočnost / prisutnost' },
  { forms: ['učestvovati', 'učestvuje', 'učestvujem', 'učestvuju', 'učestvujemo', 'učestvovao', 'učestvovala', 'učešće', 'učešća', 'učesnik', 'učesnici', 'učesnika'], std: 'sudjelovati / sudionik' },
  { forms: ['opšti', 'opšta', 'opšte', 'opšteg', 'opštem', 'opštu', 'opštih', 'opštim', 'opština', 'opštine', 'opštini', 'opštinski'], std: 'opći / općina' },
  { forms: ['vjerovatno', 'vjerovatna', 'vjerovatan', 'vjerovatni', 'vjerovatnoća', 'vjerovatnoće', 'vjerovatnoću'], std: 'vjerojatno / vjerojatnost' },
  { forms: ['uticaj', 'uticaja', 'uticaju', 'uticajem', 'uticaji', 'uticaja', 'uticati', 'utiče', 'uticao', 'uticala'], std: 'utjecaj / utjecati' },
  { forms: ['takođe', 'takodje'], std: 'također' },
  { forms: ['uopšte'], std: 'uopće' },
  { forms: ['saglasnost', 'saglasnosti', 'saglasan', 'saglasna', 'saglasno'], std: 'suglasnost / suglasan' },
  { forms: ['spisak', 'spiska', 'spisku', 'spiskovi', 'spiskova'], std: 'popis' },
  { forms: ['zvanično', 'zvanična', 'zvanični', 'zvaničan', 'zvaničnih', 'zvaničnom'], std: 'službeno / službeni' },
  { forms: ['preduzeće', 'preduzeća', 'preduzeću', 'preduzećem', 'preduzeti', 'preduzima', 'preduzeo'], std: 'poduzeće / poduzeti' },
  { forms: ['obim', 'obima', 'obimu', 'obimom', 'obiman', 'obimna', 'obimno'], std: 'opseg / opsežan' },
  { forms: ['bezbjednost', 'bezbjednosti', 'bezbednost', 'bezbjedan', 'bezbedan', 'bezbjedno'], std: 'sigurnost / siguran' },
  { forms: ['štampa', 'štampe', 'štampu', 'štampom', 'štampati', 'štampan', 'štampana', 'štampanje'], std: 'tisak / tiskati' },
  { forms: ['lični', 'lična', 'lično', 'ličnu', 'ličnog', 'ličnom', 'ličnih', 'ličnim'], std: 'osobni / osobno' },
];

function checkSrbizmi(paragraphs: string[], out: GrammarFinding[]): void {
  const entries: Array<[string, string]> = [];
  for (const g of SRBIZMI) for (const f of g.forms) entries.push([f, `nestandardno „${f}”; hrvatski standard: „${g.std}”`]);
  runPhraseMap(paragraphs, out, KIND_SRBIZAM, entries, { caseSensitive: true });
}

// ---------------------------------------------------------------------------------------------
// 8. Pleonazmi i suvisne konstrukcije (stil). Cjelorijecno.
// ---------------------------------------------------------------------------------------------
const PLEONAZMI: Array<[string, string]> = [
  ['čak štoviše', 'zadržite „štoviše” ili „čak”'], ['cak stovise', 'zadržite „štoviše” ili „čak”'],
  ['otprilike oko', 'zadržite jedan izraz: „oko” ili „otprilike”'], ['približno oko', 'zadržite jedan izraz: „oko” ili „približno”'],
  ['oko cca', 'zadržite jedan izraz'], ['cca oko', 'zadržite jedan izraz'],
  ['vremenski period', 'dovoljno je „razdoblje”'], ['vremenskog perioda', 'dovoljno je „razdoblja”'],
  ['vremenskom periodu', 'dovoljno je „razdoblju”'], ['vremenskim periodom', 'dovoljno je „razdobljem”'],
  ['zajednička suradnja', 'dovoljno je „suradnja”'], ['zajedničke suradnje', 'dovoljno je „suradnje”'],
  ['zajedničku suradnju', 'dovoljno je „suradnju”'], ['zajedničkom suradnjom', 'dovoljno je „suradnjom”'],
  ['silaziti dolje', 'dovoljno je „silaziti”'], ['silazi dolje', 'dovoljno je „silazi”'],
  ['penjati se gore', 'dovoljno je „penjati se”'], ['penje se gore', 'dovoljno je „penje se”'],
  ['vratiti se natrag', 'dovoljno je „vratiti se”'], ['vratiti natrag', 'dovoljno je „vratiti se”'],
  ['vratio se natrag', 'dovoljno je „vratio se”'], ['vratili se natrag', 'dovoljno je „vratili se”'],
  ['vratili natrag', 'dovoljno je „vratili se”'], ['vrati se natrag', 'dovoljno je „vrati se”'],
  ['mala sitnica', 'dovoljno je „sitnica”'], ['male sitnice', 'dovoljno je „sitnice”'],
];

function checkPleonazmi(paragraphs: string[], out: GrammarFinding[]): void {
  const entries = PLEONAZMI.map(([t, c]) => [t, `pleonazam/suvišnost: „${t}”: ${c}`] as [string, string]);
  runPhraseMap(paragraphs, out, KIND_PLEONAZAM, entries);
}

// 8b. Dvostruki superlativ: latinski pridjevi koji su vec apsolutni stupanj ("optimalan", "idealan",
//     "minimalan", "maksimalan") ne trpe "naj-". Cjelorijecno s bilo kojim nastavkom; nema valjane
//     hrvatske rijeci "najoptimalan..." pa je FP nula. Ne kolidira s "najam/najava" (drugi korijen).
function checkDvostrukiSuperlativ(paragraphs: string[], out: GrammarFinding[]): void {
  const re = /(^|[^\p{L}\p{N}])(naj(?:optimaln|idealn|minimaln|maksimaln)\p{L}*)(?=$|[^\p{L}\p{N}])/giu;
  paragraphs.forEach((p, pi) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(p)) !== null) {
      const at = m.index + m[1].length;
      out.push({
        paragraphIndex: pi,
        kind: KIND_PLEONAZAM,
        excerpt: excerptAt(p, at, m[2].length),
        suggestion: 'pridjev je već apsolutan stupanj, „naj-” je suvišan (npr. „optimalno” umjesto „najoptimalnije”)',
      });
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 9. Administrativizmi i germanizmi (stil): kancelarijski sklopovi i "za + infinitiv" kalk. Case-
//    insensitive (nisu vlastita imena), cjelorijecno. "od strane 12" (= s 12. stranice), "od strane do
//    strane" i "od strane literature/drzave/valute" (strana = tudja) se preskacu, kao i "po pitanju" u
//    smislu "po pojedinom pitanju ankete".
// ---------------------------------------------------------------------------------------------
const ADMINISTRATIVIZMI: Array<[string, string]> = [
  ['od strane', 'razmislite o aktivnoj rečenici: umjesto „ispitano od strane komisije” bolje „komisija je ispitala”'],
  ['bez da', 'nestandardno „bez da”: koristite „a da (ne)”, npr. „otišao je a da se nije javio”'],
  ['po pitanju', '„po pitanju” zamijenite izrazom „što se tiče” ili „u vezi s”'],
  ['na način da', 'umjesto „na način da” dovoljno je „tako da”'],
  ['iz razloga što', 'umjesto „iz razloga što” koristite „jer” ili „zato što”'],
  ['iz razloga jer', 'umjesto „iz razloga jer” koristite „jer” ili „zato što”'],
  ['za očekivati', 'germanizam „za + infinitiv”: umjesto „za očekivati” koristite „treba očekivati” ili „očekuje se”'],
  ['za pretpostaviti', 'germanizam „za + infinitiv”: umjesto „za pretpostaviti” koristite „može se pretpostaviti”'],
  ['za primijetiti', 'germanizam „za + infinitiv”: umjesto „za primijetiti” koristite „može se primijetiti”'],
  ['za napomenuti', 'germanizam „za + infinitiv”: umjesto „za napomenuti” koristite „treba napomenuti”'],
  ['za vidjeti', 'germanizam „za + infinitiv”: preoblikujte, npr. „može se vidjeti” ili „ostaje vidjeti”'],
  ['za zaključiti', 'germanizam „za + infinitiv”: umjesto „za zaključiti” koristite „može se zaključiti”'],
];

function administrativizamIznimka(before: string, hit: string, after: string): boolean {
  const izraz = hit.toLowerCase();
  if (izraz === 'od strane') return /^\s*(?:\d|do(?!\p{L})|(?:literatur|držav|valut)\p{L}*)/u.test(after);
  if (izraz !== 'po pitanju') return false;
  if (/^\s*(?:$|[.,;:)]|\d|(?:i|te|ili|u|iz|na)(?!\p{L}))/u.test(after)) return true;
  const blizu = before.slice(-160);
  const recenica = blizu.slice(Math.max(blizu.lastIndexOf('. '), 0));
  return /(?:odgovor|ocjen|bodov|grupir|razvrst|prikaz|raspodjel)/iu.test(recenica);
}

function checkAdministrativizmi(paragraphs: string[], out: GrammarFinding[]): void {
  runPhraseMap(paragraphs, out, KIND_ADMINISTRATIVIZAM, ADMINISTRATIVIZMI, { skip: administrativizamIznimka });
}

// ---------------------------------------------------------------------------------------------
// 10. Pisanje ije/je (refleks jata). Popis je KURIRAN: svaki lijevi oblik je nedvosmisleno pogresan
//     (nije hrvatska rijec), a desni je njegov tocan parnjak. Cjelorijecno poklapanje je ovdje
//     kljucno jer valjane srodnice dijele pocetak: "primjeniti" je pogresno ali "primjena/
//     primjenjuje" su tocni; "podjeliti" je pogresno ali "podjela" je tocna; "svjest" je pogresno
//     ali "svjestan" je tocan; "djete" je pogresno ali "djeteta" je tocno. Case-insensitive
//     (nisu vlastita imena) pa se hvataju i recenicno-inicijalni oblici.
// ---------------------------------------------------------------------------------------------
const IJE_JE: Array<[string, string]> = [
  // a) hiperkorekcija: "ije" ondje gdje stoji "je" ili nista
  ['vrijemena', 'vremena'], ['vrijemenu', 'vremenu'], ['vrijemenom', 'vremenom'],
  ['vrijemenski', 'vremenski'], ['vrijemenska', 'vremenska'], ['vrijemensko', 'vremensko'],
  ['prijedsjednik', 'predsjednik'], ['prijedsjednika', 'predsjednika'], ['prijedsjedniku', 'predsjedniku'],
  ['prijedstavnik', 'predstavnik'], ['prijedstavnika', 'predstavnika'],
  ['prijedmet', 'predmet'], ['prijedmeta', 'predmeta'],
  ['prijednost', 'prednost'], ['prijednosti', 'prednosti'],
  ['razumijeti', 'razumjeti'], ['vidijeti', 'vidjeti'],
  ['nijesam', 'nisam'], ['nijesi', 'nisi'], ['nijesmo', 'nismo'], ['nijeste', 'niste'], ['nijesu', 'nisu'],
  ['dijeca', 'djeca'], ['dijelovanje', 'djelovanje'],
  ['poslijedica', 'posljedica'], ['poslijedice', 'posljedice'], ['poslijedicu', 'posljedicu'],
  ['poslijedicama', 'posljedicama'], ['poslijedični', 'posljedični'],
  ['naslijednik', 'nasljednik'], ['naslijednika', 'nasljednika'], ['naslijedstvo', 'nasljedstvo'],
  ['zahtijev', 'zahtjev'], ['zahtijevi', 'zahtjevi'], ['zahtijevima', 'zahtjevima'],
  ['uspijeh', 'uspjeh'], ['uspijeha', 'uspjeha'],
  ['smijer', 'smjer'], ['smijera', 'smjera'],
  ['primijer', 'primjer'], ['primijera', 'primjera'],
  ['cvijetovi', 'cvjetovi'], ['vijekovi', 'vjekovi'], ['vijekova', 'vjekova'],
  // b) obrnuto: "je" ondje gdje stoji "ije"
  ['primjeniti', 'primijeniti'], ['primjenio', 'primijenio'], ['primjenila', 'primijenila'],
  ['primjenili', 'primijenili'], ['primjenjen', 'primijenjen'], ['primjenjena', 'primijenjena'],
  ['primjetiti', 'primijetiti'], ['primjetio', 'primijetio'], ['primjetila', 'primijetila'],
  ['primjetili', 'primijetili'],
  ['podjeliti', 'podijeliti'], ['podjelio', 'podijelio'], ['podjelila', 'podijelila'],
  ['podjelili', 'podijelili'], ['podjeljen', 'podijeljen'], ['podjeljena', 'podijeljena'],
  ['djelovi', 'dijelovi'], ['djelovima', 'dijelovima'], ['djete', 'dijete'],
  ['svjest', 'svijest'], ['svjesti', 'svijesti'],
  ['uvjek', 'uvijek'],
  ['obavjest', 'obavijest'], ['obavjesti', 'obavijesti'], ['obavjestiti', 'obavijestiti'],
  ['zahtjevati', 'zahtijevati'], ['razumjem', 'razumijem'],
  ['mjenjati', 'mijenjati'], ['mjenja', 'mijenja'], ['mjenjao', 'mijenjao'],
];

// "slijedeci" i "sljedeci" su OBA valjane rijeci pa se golo "slijedeci" NE smije oznaciti: kao
// glagolski prilog ("slijedeci upute, autor je...") posve je tocno. Zato okidamo SAMO kad iza njega
// stoji imenica koja nedvojbeno nosi znacenje "iduci" (slijedeci korak/poglavlje/godina/tablica),
// gdje je rijec o pridjevu i pise se "sljedeci". Objekt glagolskog priloga (upute, preporuke,
// smjernice) nije na popisu pa ispravna uporaba ostaje netaknuta.
const SLJEDECI_IMENICE =
  'korak|dan|tjedan|tjedn|mjesec|put|primjer|dio|dijel|razlog|razloz|način|odlomak|odlomk|' +
  'poglavlj|potpoglavlj|razdoblj|pitanj|tablic|slik|godin|faz|etap|skupin|cjelin|prikaz|' +
  'odjelj|točk|stavk|koraci|razin|semestar|semestr';

function checkSljedeci(paragraphs: string[], out: GrammarFinding[]): void {
  const re = new RegExp(
    `(^|[^\\p{L}\\p{N}])(slijedeć(?:i|a|e|eg|ega|em|emu|oj|om|u|ih|im|ima)\\s+(?:${SLJEDECI_IMENICE})\\p{L}*)(?=$|[^\\p{L}\\p{N}])`,
    'giu',
  );
  paragraphs.forEach((p, pi) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(p)) !== null) {
      const at = m.index + m[1].length;
      // "Slijedeći primjer mentorice, studentica..." = glagolski prilog (dok slijedi), ne "iduci".
      if (/^slijedeći\s+(?:primjer|put|način)/iu.test(m[2]) && /^[^.!?]*,/u.test(p.slice(at + m[2].length))) continue;
      const tocno = m[2].replace(/slijedeć/giu, (s) => (s[0] === 'S' ? 'Sljedeć' : 'sljedeć'));
      out.push({
        paragraphIndex: pi,
        kind: KIND_IJE_JE,
        excerpt: excerptAt(p, at, m[2].length),
        suggestion: `u značenju „idući” piše se „${tocno}”; „slijedeći” je glagolski prilog od „slijediti”`,
      });
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  });
}

function checkIjeJe(paragraphs: string[], out: GrammarFinding[]): void {
  const entries = IJE_JE.map(([w, c]) => [w, `refleks jata: pravilno se piše „${c}”, ne „${w}”`] as [string, string]);
  runPhraseMap(paragraphs, out, KIND_IJE_JE, entries);
  checkSljedeci(paragraphs, out);
}

// ---------------------------------------------------------------------------------------------
// 11. Zarez ispred suprotnog veznika "ali". Jedino pravilo o zarezu koje je bezuvjetno: "ali" kao
//     suprotni veznik UVIJEK trazi zarez ispred sebe. Ostali kandidati su namjerno izostavljeni jer
//     traze sintakticku analizu ("nego" u usporedbi nema zarez: "bolje nego prije"; "vec" je i prilog
//     "vec je otisao"; "no" se sudara sa stranim tekstom). Okida samo kad "ali" slijedi neposredno iza
//     SLOVA ili BROJKE (dakle bez zareza/tocke), i to malim slovom (prezime Ali ostaje netaknuto).
// ---------------------------------------------------------------------------------------------
function checkZarez(paragraphs: string[], out: GrammarFinding[]): void {
  const re = /[\p{L}\p{N}]\s+ali(?=\s+[\p{L}\p{N}])/gu;
  paragraphs.forEach((p, pi) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(p)) !== null) {
      const at = m.index + m[0].length - 3; // pocetak rijeci "ali"
      // "jedno ali u toj tezi": "ali" je imenica, ne veznik.
      if (/(?:^|[^\p{L}])(?:jedno|jedan|neko|neki|veliko|veliki)\s+$/iu.test(p.slice(Math.max(0, at - 12), at))) continue;
      out.push({
        paragraphIndex: pi,
        kind: KIND_ZAREZ,
        excerpt: excerptAt(p, at, 3),
        suggestion: 'ispred suprotnog veznika „ali” piše se zarez (npr. „rezultat je točan, ali nepotpun”)',
      });
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 11b. Zbirne imenice "djeca" i "braca" traze mnozinu: "djeca su isla", ne "djeca je isla"
//      (mnozinski predikat: https://matura.ihjj.hr/leksik.html, "Kad djeca zaspu"). Samo na pocetku
//      surecenice i uz particip na -la odmah iza "je": "Djeca je vole" (je = nju), "Broj djece je"
//      i "uloga koju imaju djeca je velika" ostaju netaknuti.
// ---------------------------------------------------------------------------------------------
function checkSrocnost(paragraphs: string[], out: GrammarFinding[]): void {
  const re = /(^\s*|[.!?,;:]\s+|(?:^|\s)(?:da|jer|dok|kad|kada|ali|a)\s+)((?:(?:sva|naša|njihova|ova|ta|moja)\s+)?(?:djeca|braća)\s+je\s+\p{L}+la)(?!\p{L})/giu;
  paragraphs.forEach((p, pi) => {
    for (const m of p.matchAll(re)) {
      const at = (m.index ?? 0) + m[1].length;
      out.push({
        paragraphIndex: pi,
        kind: KIND_SROCNOST,
        excerpt: excerptAt(p, at, m[2].length),
        suggestion: 'uz „djeca” i „braća” glagol stoji u množini: „djeca su išla”, „braća su došla”',
      });
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 12. Anglizmi i kalkovi cesti u akademskom pismu. Suzeno na sklopove koji su nedvojbeno kalk
//     ("bazirano na" < based on, "na dnevnoj bazi" < on a daily basis). Prihvacene tudjice
//     (implementirati, fokusirati) NISU ovdje: ne zelimo prescriptivno gnjaviti oko uobicajenog.
// ---------------------------------------------------------------------------------------------
const ANGLIZMI: Array<[string, string]> = [
  ['bazirano na', 'kalk prema „based on”: bolje „utemeljeno na” ili „na temelju”'],
  ['baziran na', 'kalk prema „based on”: bolje „utemeljen na” ili „zasnovan na”'],
  ['bazirana na', 'kalk prema „based on”: bolje „utemeljena na” ili „zasnovana na”'],
  ['bazirani na', 'kalk prema „based on”: bolje „utemeljeni na” ili „zasnovani na”'],
  ['bazirane na', 'kalk prema „based on”: bolje „utemeljene na” ili „zasnovane na”'],
  // klitika „se” se penje pa red rijeci varira: pokrivamo oba ("bazira se na" i "se bazira na")
  ['bazira se na', 'kalk prema „is based on”: bolje „temelji se na”'],
  ['se bazira na', 'kalk prema „is based on”: bolje „temelji se na”'],
  ['baziraju se na', 'kalk prema „are based on”: bolje „temelje se na”'],
  ['se baziraju na', 'kalk prema „are based on”: bolje „temelje se na”'],
  ['na dnevnoj bazi', 'kalk prema „on a daily basis”: dovoljno je „svakodnevno”'],
  ['na tjednoj bazi', 'kalk prema „on a weekly basis”: dovoljno je „tjedno”'],
  ['na mjesečnoj bazi', 'kalk prema „on a monthly basis”: dovoljno je „mjesečno”'],
  ['na godišnjoj bazi', 'kalk prema „on a yearly basis”: dovoljno je „godišnje”'],
  ...['impakt', 'impakta', 'impaktu', 'impaktom', 'impakti', 'impakte', 'impaktima'].map(
    (f): [string, string] => [f, 'anglizam „impakt”: razmislite o „utjecaj” ili „učinak”'],
  ),
];

function checkAnglizmi(paragraphs: string[], out: GrammarFinding[]): void {
  // "na mjesecnoj bazi podataka" je stvarna baza podataka, ne kalk. "Impakt faktor/test/krater" su
  // ustaljeni strucni nazivi.
  runPhraseMap(paragraphs, out, KIND_ANGLIZAM, ANGLIZMI, {
    skip: (before, hit, after) => {
      const izraz = hit.toLowerCase();
      if (izraz.startsWith('impakt')) {
        return /^[\s-]+(?:faktor|test|krater)/iu.test(after) || /faktor\p{L}*\s+$/iu.test(before.slice(-20));
      }
      return izraz.endsWith('bazi') && /^\s+podataka/iu.test(after);
    },
  });
}

/** Pokrece sve gramaticke/stilske provjere nad odlomcima; nalazi sortirani po indeksu odlomka. */
export function grammarLint(paragraphs: string[]): GrammarFinding[] {
  const out: GrammarFinding[] = [];
  const ps = paragraphs || [];
  checkNeSpojeno(ps, out);
  checkKondicional(ps, out);
  checkDaPrezent(ps, out);
  checkVeznik(ps, out);
  checkJeLi(ps, out);
  checkSSa(ps, out);
  checkSrbizmi(ps, out);
  checkPleonazmi(ps, out);
  checkDvostrukiSuperlativ(ps, out);
  checkAdministrativizmi(ps, out);
  checkIjeJe(ps, out);
  checkZarez(ps, out);
  checkSrocnost(ps, out);
  checkAnglizmi(ps, out);
  out.sort((a, b) => a.paragraphIndex - b.paragraphIndex);
  return out;
}

/** Sazetak: ukupan broj i raspodjela po vrsti provjere. */
export function grammarLintSummary(findings: GrammarFinding[]): { total: number; byKind: Record<string, number> } {
  const byKind: Record<string, number> = {};
  for (const f of findings) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
  return { total: findings.length, byKind };
}
