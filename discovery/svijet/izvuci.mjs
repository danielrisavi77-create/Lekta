/**
 * Vrijednosti pravila oblikovanja iz teksta dokumenta: font, velicina, prored i margine glavnog teksta.
 *
 * Bolje bez vrijednosti nego s krivom: kad dokument za glavni tekst navodi dvije razlicite vrijednosti, izlaz je
 * `sporno` s oba citata, a ne jedna od njih. Svaka vrijednost nosi doslovan citat i mjesto. Ovo je prijedlog za
 * potvrdu, nikad bodovano pravilo. `nejasno` znaci da iz recenice nije vidljivo vrijedi li za glavni tekst rada.
 */
import { citatBezOsobe } from './osobe.mjs';
import { CIRILICA } from './pojmovi.mjs';

const FONT = /\b(?:times new roman|times(?=(?: (?:ou|or|veya|lub|nebo|ili)|,| ?\/) ?arial)|(?<=arial (?:ou|or|veya|lub|nebo|ili) )times|arial narrow|arial|calibri|cambria|garamond|book antiqua|verdana|helvetica|georgia|tahoma|aptos|carlito|palatino linotype|segoe ui|liberation serif)\b|(?:ms ?p?|游|ヒラギノ)?(?:明朝|ゴシック)体?/g;
const FONTOVI = new RegExp(`(?:${FONT.source})(?:["”“'」]*(?: ?[,/] ?| ?(?:、|・|又は|または|もしくは|か|および|及び) ?(?:英数字?|欧文|英文|英字|数字)?[はに]?「?| ili | or | ali | ou | nebo | ci | lub | albo | veya | ya da )(?:font |minion,? ?|ili |ou )*["”“']*(?:${FONT.source}))*`, 'g');
const imePisma = (f) => IMENA[f] ?? (JAPANSKI.test(f) ? f.replace(/体$/, '').replace(/^ms ?(p?)/, (_, x) => `MS ${x.toUpperCase()}`) : f[0].toUpperCase() + f.slice(1));
const IMENA = { 'times new roman': 'Times New Roman', 'arial narrow': 'Arial Narrow', 'book antiqua': 'Book Antiqua', 'palatino linotype': 'Palatino Linotype', 'segoe ui': 'Segoe UI', 'liberation serif': 'Liberation Serif' };
/** Japanska slova i znakovi: nema razmaka medu rijecima, a uobicajena je velicina 10,5. */
const JAPANSKI = /[\u3040-\u30ff\u4e00-\u9fff]/;
const VELICINA_JA = /(?<![\d.])(\d{1,2}(?:\.5)?) ?(?:ポイント|ポ(?!スタ|イント)|pt|p(?![a-z]))(?! ?(?:以上|以下|以内|程度|前後|から|~|〜|-))/g;
const PRORED_JA = /行間隔?[^.\d]{0,12}?(1\.\d{1,2}|[12](?![\d.]| ?(?:mm|cm|pt|ミリ|ポ))|ダブル|シングル)|(ダブル|シングル)スペース/g;
/** Sto u japanskom tekstu nije glavni tekst: naslovi, biljeske, slike i tablice, naslovnica, sazetak, literatura, zaglavlje. */
const DRUGDJE_JA = /見出し|章題|節題|題目|表題|副題|タイトル|脚注|後注|注記|図表|図の|表の|キャプション|表紙|背表紙|要旨|抄録|参考文献|引用|ヘッダ|フッタ|ページ番号|頁番号|氏名|数式|ルビ|投稿|レジュメ/;
const VELICINA = /(?:(?:velicin|madhesi\w* e (?:shkronj|germ|font)|velikost|golemin|\bslov|\bpism|\bpisav|\bcrk|\bbukv|tamanho|\bcorpo|velikosti? pism|rozmiar|wielkosc|\bpunto|yazi (?:boyut|buyuklu)|harf buyuklu)(?:(?!\bclan)[^.;,\d]){0,45}?|(?:font|times new roman|arial|calibri|cambria|garamond|size|czcionk|pismo)[^.;\d]{0,45}?)\b(\d{1,2})(?![\d,.]?\d| ?(?:cm|mm|str|kartic|red|x\b|%))|\b(\d{1,2}) ?(?:pts?\b|tipografsk|tock|tacak|punkt|punto|pkt|pontos|bodu|bodov|dpi)/g;
const PRORED = /(?:prored\w*|hapesir\w* (?:nder)?(?:mjet )?(?:rresht\w*|midis rresht\w*)|hapesir\w*(?= 1[.,]5)|line spa\w+|razmik\w* med vrstic\w*|vrsticn\w* razmik\w*|razmik\w*|razmak\w* izmed[ju]*u? red\w*|radkovani\w*|interlini\w*|odstep\w* (?:po)?miedzy (?:wiersz|lini)\w*|espacamento\w*|espaco|entrelinha\w*|satir ara\w*)(?:(?!wciec|odsazen|recuo|indent|uvlac|uvlak|zamik|akapit|girinti)[^.;\d]){0,40}?(1[.,]\d{1,2}|\b[12]\b(?![.,]?\d| ?(?:cm|mm|pt))|jednostruk|dvostruk|single|double|enojn|dvojn|jednoduch|dvojit|pojedyncz|podwojn|simples|duplo)|(1[.,]\d{1,2}|jednostruk\w*|dvostruk\w*|pojedyncz\w*|podwojn\w*|jednoduch\w*|dvojit\w*|\btek|bir bucuk|\bcift)[ -]?(?:line |vrsticn\w* )?(?:prored|spac|razmik|satir ara|radk|wiersz|interlini|entre ?linha)/g;
const MARGINE = /余白|マージン|margin|\bmarge[mn]|\brobov|\brubov|\bokraj(?!s)|\bkenar\w* (?:bosluk|payi)|\bmarj|\bmargjin/g;
const STRANA = /上下左右|四方|上下|左右|天地|(?<!以)上(?!記|書)|(?<!以)下(?!記|線)|左|右|gornj?\w*|donj\w*|doln\w*|zgoraj|spodaj|lijev\w*|lev[aeiou]\w*|desn\w*|zgornj\w*|spodnj\w*|\b(?:siper|lart)\w*|\bposht\w*|\bmajt\w*|\bdjatht\w*|\btop\b|\bbottom\b|\bleft\b|\bright\b|\bostal\w*|\bsve\b|\bsvih\b|\bsvakoj\b|\bsvim\b|\bvse\b|\ball\b|\bhorni\w*|\bnahore|\bdole\b|\blevy\w*|\bvlevo|\bvpravo|\bprav(?:y|ym|em|eho|ou)\b|\bostatni\w*|\bvsech\w*|\blew(?:y|ego|ym|a|ej)\b|\bpraw(?:y|ego|ym|a|ej)\b|\bpozostal\w*|\bwszystk\w*|\bsuperior\w*|\binferior\w*|\besquerd\w*|\bdireit\w*|\bdemais|\btodas\b|\bust(?:ten|ten|u)?\b|\balt(?:tan)?\b|\bsol(?:dan)?\b|\bsag(?:dan)?\b|\bdiger\w*|\btum\b|\bher (?:dort|iki)\b/;
const STRANE = new RegExp(`${STRANA.source}|(\\d{1,2}(?:[.,]\\d{1,2})?) ?(cm|mm|inch(?:es)?|["”]|′′|'')(?![a-z])|(\\d+[.,]\\d+)`, 'g');
const U_CM = { mm: 0.1, cm: 1 };
/** Mjesto koje govori o necemu drugom, ne o glavnom tekstu rada. */
const DRUGDJE = /naslov|\bv kazal|podnaslov|opomb|preglednic|poglavj|glav[aeiu]\b|poglavlj|koric|fusnot|napomen|broj\w* stran|numerac|tablic|tabel|slik|grafikon|ime i prezime|sveucilist|univerzitet|fakultet|zaglavlj|podnozj|header|footer|citat|sazet|heading|title|literatur|bibliograf|nadpis|kapitol|poznam|carou|\btabul|\btables?\b|\bfigures?\b|abstract|abstrakt|wykres|odstep\w* w\b|alfabetic|palavras|\bpreced|\bsuced|anteced|em branco|menor que|maiuscul|cabecalho|espacamento de\b(?! 1)|equation|rovnic|equac|rownan|denklem|\bspace of|\bseznam|\bwykaz|\bspis |obraz(?:e?k|c)|popisk|strankov|zahlavi|zapati|titul|\btytul|przypis|rozdzial|rysun|podpis|streszcz|naglow|stopk|numer\w* stron|\bnotas?\b|rodape|citac|\bcapa\b|resumo|referencia|figura|ilustrac|paginac|paragraf|recuo|alinea|baslik|basligi|dip ?not|ara not|cizelge|harita|tirnak|ozgecmis|tablo|\bsekil|kapak|\bozet|kaynak|alinti|sayfa numara|legend|izvor\b|sadrzaj|biografij|mjesto|mesto|godina|mentor|razmak|\b(?:velik(?:a|e|i|o|im|ih|imi)?|golemi) (?:slov|crk|bukv)|uppercase|\bbold\b|enacb|cambria math|formul|jednadz|komisij|motivacion|power ?point|__|xxx|tock\w* pis|podtoc|\d\.\d\.\d/;
// Upute #635: primjer potpisa izvora, kljucne rijeci i iznimke za biljeske cesto ponavljaju font tijela rada.
const PRIMJER = /\b(?:primjer|primer|example|sample)\b|\b(?:source states|author,? year|footnotes?|endnotes?|keywords?|references?)\b|\bkljucne (?:rijeci|reci|besede)\b/;
const drugdje = (t) => PRIMJER.test(t) || DRUGDJE.test(t) || DRUGDJE_JA.test(t);
const GLAVNI = /本文|tekst|\btext|\bmetin|\bmetn|\bprac\w* (?:powinn|nalezy|musi|je psan|ma byt)|corpo do (?:trabalho|texto)|rad (?:se |mora |treba )|pise se|pisan|otkucan|kucati|disertacij\w* (?:se|mora|treba)|body|main text|besedil|(?:nalog|delo|dela) (?:se |mora |naj )|trudot/;

/** Granica ili opis zatecenog teksta ("ne vise od 1,5", "do ovdje je pisano bez proreda") nije propisana vrijednost. */
const GRANICA = /(?:vise|vis|povek\w*|povec\w*|vec\w*|manj\w*|pomal\w*|vecj\w*) (?:od|kot|kao)\b|\bnajvise|\bnajmanje|\bnajmanj|\bnajvec|\bnajmalku|\bnajmnogu|\bminim|\bmaks|\bmaxim|\bnejmene|\bnejvice|\bnajmniej|\bnajwyzej|\ben (?:az|fazla)\b|\bat (?:least|most)/;
const DOSAD = /\bdo ov(?:de|dje)\b/;
/** Sto stoji odmah iza vrijednosti: "12 za tekst" je glavni tekst, a "10 za fusnote" nije. */
const IZA = /^ ?(?:pts?\b|tock\w*|tacak\w*)?,? ?(?:za|vo|u|v|kod|kaj|for|in|pro|para|em|nas?|no|dla|w) (.{0,30})/;

/** Mala slova, latinica i bez dijakritike, uz mjesto svakog znaka u izvornom tekstu. */
function svediSMjestom(izvor) {
  let t = ''; const mjesto = []; let razmak = true;
  for (let i = 0; i < izvor.length; i += 1) {
    if (izvor[i] === '½') { if (/\d $/.test(t)) { t = t.slice(0, -1); mjesto.pop(); } for (const s of /\d$/.test(t) ? '.5' : '0.5') { t += s; mjesto.push(i); } razmak = false; continue; }
    let z = izvor[i].normalize('NFKC').toLowerCase();
    z = CIRILICA[z] ?? (z === 'đ' ? 'd' : z === 'ł' ? 'l' : z === 'ı' ? 'i' : z === '。' ? '. ' : z >= '\u2e80' ? z : z.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
    if (/\s/.test(z)) { if (razmak) continue; z = ' '; }
    razmak = z.endsWith(' ');
    for (const s of z) { t += s; mjesto.push(i); }
  }
  return { t, mjesto };
}

/** Prvi cijeli pocetak rijeci od zadanog mjesta, da citat ne pocne usred rijeci. */
const praviPocetak = (t, i) => (i <= 0 ? 0 : JAPANSKI.test(t[i]) ? i : t.indexOf(' ', i - 1) + 1);

const broj = (s) => Number(s.replace(',', '.'));
const PROREDI = { jednostruk: 1, single: 1, enojn: 1, dvostruk: 2, double: 2, dvojn: 2, jednoduch: 1, dvojit: 2, pojedyncz: 1, podwojn: 2, simples: 1, duplo: 2, ダブル: 2, シングル: 1, tek: 1, 'bir bucuk': 1.5, cift: 2 };
const prored = (s) => { const r = Object.keys(PROREDI).find((k) => s.startsWith(k)); return r ? PROREDI[r] : broj(s); };

function strana(s) {
  if (/^(?:上下|天地)$/.test(s)) return ['gore', 'dolje'];
  if (s === '左右') return ['lijevo', 'desno'];
  if (/^[上下左右]$/.test(s)) return [{ 上: 'gore', 下: 'dolje', 左: 'lijevo', 右: 'desno' }[s]];
  if (/^(?:gorn|zgorn|zgoraj|top|horni|nahore|superior|ust|siper|lart)/.test(s)) return ['gore'];
  if (/^(?:donj|doln|dole|spodnj|spodaj|bottom|inferior|alt|posht)/.test(s)) return ['dolje'];
  if (/^(?:lijev|lev|left|vlevo|lew|esquerd|sol|majt)/.test(s)) return ['lijevo'];
  if (/^(?:desn|right|prav|vprav|praw|direit|sag|djatht)/.test(s)) return ['desno'];
  return /^(?:ostal|ostatni|pozostal|demais|diger)/.test(s) ? ['ostalo'] : ['gore', 'dolje', 'lijevo', 'desno'];
}

/** "gornja i lijeva 3,5 cm, donja 3 cm" i "3,5 cm lijeva, a po 2,5 cm ostale": strana dolazi prije ili poslije broja. */
function margine(izvor) {
  // "4 cm (1.6 inches)": ista mjera u drugoj jedinici nije nova vrijednost.
  const ulaz = izvor.replace(/(?<=\d ?(?:cm|mm|inch(?:es)?|["”]|′′) ?)(?:\( ?[\d.,]+ ?(?:cm|mm|inch(?:es)?|["”]|′′)\.? ?\)|(?:or|ili|ali|ou|veya|=|\/) ?[\d.,]+ ?(?:inch(?:es)?|["”]|′′))/g, (x) => ' '.repeat(x.length));
  // "2,5 cm sa svih strana. Broj stranice dolje desno": kad broj stoji prvi, strane iza kraja recenice nisu margine.
  const prvaStrana = ulaz.search(STRANA); const prviBroj = ulaz.search(/\d ?(?:(?:cm|mm|inch(?:es)?)\b|["”]|′′)/);
  const dio = prviBroj >= 0 && prviBroj < (prvaStrana < 0 ? Infinity : prvaStrana) ? ulaz.split(/\. |•/)[0] : ulaz;
  const znakovi = [...dio.matchAll(STRANE)].map((m) => (m[1] || m[3] ? { cm: m[3] ? NaN : Math.round(broj(m[1]) * (U_CM[m[2]] ?? 2.54) * 100) / 100, kraj: m.index + m[0].length } : { strane: strana(m[0]), kraj: m.index + m[0].length }));
  const prvi = znakovi.findIndex((z) => z.cm > 0);
  if (prvi < 0) return null;
  // "od 20 - 30 mm" ostavlja izbor autoru; jedna vrijednost iz raspona bila bi izmisljena.
  if (/\d ?(?:[-–]|do|az|a|ila) ?\d+(?:[.,]\d+)? ?(?:cm|mm|inch)/.test(dio.slice(0, znakovi.at(-1).kraj))) return null;
  // Strana uz broj bez jedinice ("desna 1,5 UM" iz skena) ne smije preuzeti sljedeci broj.
  const v = {}; let kraj = 0; let cekaju = []; let zadnji = null;
  const upisi = (strane, cm, k) => { for (const s of strane) if (v[s] === undefined) { v[s] = cm; kraj = k; } };
  for (const z of znakovi) {
    if (Number.isNaN(z.cm)) { if (prvi > 0 && cekaju.length) return null; continue; }
    if (z.cm !== undefined) {
      if (prvi > 0) { if (!cekaju.length) break; upisi(cekaju, z.cm, z.kraj); cekaju = []; } else zadnji = z.cm;
    } else if (prvi > 0) cekaju.push(...z.strane); else if (zadnji !== null) upisi(z.strane, zadnji, z.kraj);
  }
  if (v.ostalo !== undefined) for (const s of ['gore', 'dolje', 'lijevo', 'desno']) v[s] ??= v.ostalo;
  delete v.ostalo;
  const sve = ['gore', 'dolje', 'lijevo', 'desno'].map((s) => v[s]);
  // Margina manja od 1 cm ili veca od 6 cm gotovo je sigurno pogreska u dokumentu ili u citanju.
  return sve.every((x) => x >= 1 && x <= 6) ? { v: { gore: v.gore, dolje: v.dolje, lijevo: v.lijevo, desno: v.desno }, kraj } : null;
}

export function izvuciPravila(blokovi) {
  const nadeno = { font: [], velicina: [], prored: [], margine: [] };
  for (const { text, locator } of blokovi) {
    const { t, mjesto } = svediSMjestom(text);
    const dodaj = (polje, vrijednost, od, doKraja) => {
      // Recenica (ili redak popisa) u kojoj vrijednost stoji; po njoj se vidi govori li o glavnom tekstu.
      const pocetak = Math.max(t.lastIndexOf('. ', od) + 1, t.lastIndexOf(';', od) + 1, t.lastIndexOf('•', od) + 1, t.lastIndexOf('本文', od), 0, praviPocetak(t, od - 90));
      const prije = t.slice(pocetak, doKraja); const blizu = prije + t.slice(doKraja, doKraja + 25).split(/[.;•]/)[0];
      const iza = /velicina|prored/.test(polje) ? t.slice(doKraja, doKraja + 45).match(IZA)?.[1].split(/[.;,•\d]/)[0] ?? '' : '';
      if (drugdje(iza) && !GLAVNI.test(iza)) return;
      const glavni = (GLAVNI.test(prije) || GLAVNI.test(iza)) && !drugdje(prije);
      if (/velicina|prored/.test(polje) && (DOSAD.test(prije) || GRANICA.test(t.slice(Math.max(pocetak, od - 45), doKraja).replace(/[\d.,]+\D*$/, '').split(/\d/).at(-1)))) return;
      // "od 1,0 do 1,14" je raspon, a ne vrijednost; velicina 14 bez spomena teksta gotovo je uvijek naslov.
      if (/velicina|prored/.test(polje) && /^ ?(?:do|az|a|ila|to|ili|ali|or|lub|nebo|ou|veya|[-–]) ?\d/.test(t.slice(doKraja, doKraja + 6))) return;
      if (/velicina|prored/.test(polje) && /\d ?(?:do|az|a|ila|to|ili|ali|or|lub|nebo|ou|veya|[-–]) ?\d[\d.,]*\D*$/.test(t.slice(Math.max(0, od - 10), doKraja))) return;
      if (polje === 'velicina' && !glavni && (vrijednost < (JAPANSKI.test(blizu) ? 10 : 11) || vrijednost > 12)) return;
      if (polje === 'margine' && /\bheadings?\b|\bbaslik/.test(prije.slice(0, od - pocetak))) return;
      if (!glavni && polje !== 'margine' && drugdje(blizu)) return;
      const citat = citatBezOsobe(text.slice(mjesto[pocetak], (mjesto[doKraja - 1] ?? text.length - 1) + 1).replace(/\s+/g, ' ').trim());
      nadeno[polje].push({ vrijednost, citat, mjesto: locator ?? null, glavni });
    };
    // Pismo je uvijek popis: "Times New Roman, Arial ili Calibri" nudi izbor, a nije spor izmedu tri vrijednosti.
    for (const m of t.matchAll(FONTOVI)) dodaj('font', [...new Set(m[0].match(FONT).map(imePisma))].sort(), m.index, m.index + m[0].length);
    for (const m of t.matchAll(VELICINA)) { const n = Number(m[1] ?? m[2]); if (n >= 10 && n <= 14) dodaj('velicina', n, m.index, m.index + m[0].length); }
    if (JAPANSKI.test(t)) for (const m of t.matchAll(VELICINA_JA)) { const n = Number(m[1]); if (n >= 10 && n <= 14 && !/\d ?[~〜-] ?$/.test(t.slice(Math.max(0, m.index - 4), m.index))) dodaj('velicina', n, m.index, m.index + m[1].length); }
    for (const m of t.matchAll(PRORED_JA)) dodaj('prored', prored(m[1] ?? m[2]), m.index, m.index + m[0].length);
    for (const m of t.matchAll(PRORED)) { const n = prored(m[1] ?? m[2]); if (n >= 1 && n <= 2) dodaj('prored', n, m.index, m.index + m[0].length); }
    for (const m of t.matchAll(MARGINE)) { // "Lijeva margina 3 cm, a ostale 2,5 cm": strana stoji ispred rijeci "margina", pa bi bez nje 3 cm preslo na ostale.
      const ispred = t.slice(Math.max(0, m.index - 40), m.index).match(/(?:(?:gorn|donj|doln|lijev|lev|desn|zgornj|spodnj)\w*(?:,| i| in| te)? )+$/);
      // "po 2,5 cm marginesy gorny i dolny, a lewy 3 cm": broj ispred rijeci vrijedi za strane iza nje, pa bi ih sljedeci broj pregazio.
      if (/\d ?(?:cm|mm) $/.test(t.slice(Math.max(0, m.index - 8), m.index)) && /\d ?(?:cm|mm)\b/.test(t.slice(m.index, m.index + 190).split(/\. |;/)[0])) continue;
      const od = m.index - (ispred?.[0].length ?? 0); const r = margine(t.slice(od, m.index + 190)); if (r) dodaj('margine', r.v, od, od + r.kraj);
    }
  }
  const pravila = {}; const sporno = {};
  for (const [polje, sve] of Object.entries(nadeno)) {
    const uzi = sve.some((x) => x.glavni) ? sve.filter((x) => x.glavni) : sve;
    const razlicite = [...new Map(uzi.map((x) => [JSON.stringify(x.vrijednost), x])).values()].map(({ glavni, ...x }) => ({ ...x, ...(!glavni && polje !== 'margine' && { nejasno: true }) }));
    if (razlicite.length === 1) [pravila[polje]] = razlicite; else if (razlicite.length > 1) sporno[polje] = razlicite.slice(0, 4);
  }
  return { pravila, sporno };
}
