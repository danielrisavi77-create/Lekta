/**
 * Vrijednosti pravila oblikovanja iz teksta dokumenta: font, velicina, prored i margine glavnog teksta.
 *
 * Bolje bez vrijednosti nego s krivom: kad dokument za glavni tekst navodi dvije razlicite vrijednosti, izlaz je
 * `sporno` s oba citata, a ne jedna od njih. Svaka vrijednost nosi doslovan citat i mjesto. Ovo je prijedlog za
 * potvrdu, nikad bodovano pravilo. `nejasno` znaci da iz recenice nije vidljivo vrijedi li za glavni tekst rada.
 */
import { CIRILICA } from './pojmovi.mjs';

const FONT = /times new roman|arial narrow|arial|calibri|cambria|garamond|book antiqua|verdana|helvetica|georgia|tahoma/g;
const FONTOVI = new RegExp(`(?:${FONT.source})(?:["”“']*(?: ?[,/] ?| ili | or | ali )(?:font |minion,? ?|ili )*["”“']*(?:${FONT.source}))*`, 'g');
const IMENA = { 'times new roman': 'Times New Roman', 'arial narrow': 'Arial Narrow', 'book antiqua': 'Book Antiqua' };
const VELICINA = /(?:(?:velicin|velikost|golemin|\bslov|\bpism|\bpisav|\bcrk|\bbukv)(?:(?!\bclan)[^.;,\d]){0,45}?|(?:font|times new roman|arial|calibri|cambria|garamond|size)[^.;\d]{0,45}?)\b(\d{1,2})(?![\d,.]?\d| ?(?:cm|mm|str|kartic|red|x\b|%))|\b(\d{1,2}) ?(?:pts?\b|tipografsk|tock|tacak|punkt|dpi)/g;
const PRORED = /(?:prored\w*|line spa\w+|razmik\w* med vrstic\w*|vrsticn\w* razmik\w*|razmik\w*|razmak\w* izmed[ju]*u? red\w*)[^.;\d]{0,40}?(1[.,]\d{1,2}|\b[12]\b(?![.,]?\d| ?(?:cm|mm|pt))|jednostruk|dvostruk|single|double|enojn|dvojn)|(1[.,]\d{1,2}|jednostruk\w*|dvostruk\w*)[ -]?(?:line |vrsticn\w* )?(?:prored|spac|razmik)/g;
const MARGINE = /margin|\brobov|\brubov/g;
const STRANE = /gornj?\w*|donj\w*|doln\w*|zgoraj|spodaj|lijev\w*|lev[aeiou]\w*|desn\w*|zgornj\w*|spodnj\w*|\btop\b|\bbottom\b|\bleft\b|\bright\b|\bostal\w*|\bsve\b|\bsvih\b|\bsvakoj\b|\bsvim\b|\bvse\b|\ball\b|(\d{1,2}(?:[.,]\d{1,2})?) ?(cm|mm)\b|(\d+[.,]\d+)/g;
/** Mjesto koje govori o necemu drugom, ne o glavnom tekstu rada. */
const DRUGDJE = /naslov|\bv kazal|podnaslov|opomb|preglednic|poglavj|glav[aeiu]\b|poglavlj|koric|fusnot|napomen|broj\w* stran|numerac|tablic|tabel|slik|grafikon|ime i prezime|sveucilist|univerzitet|fakultet|zaglavlj|podnozj|header|footer|citat|sazet|heading|title|literatur|bibliograf|legend|izvor\b|sadrzaj|biografij|mjesto|mesto|godina|mentor|razmak|\b(?:velik(?:a|e|i|o|im|ih|imi)?|golemi) (?:slov|crk|bukv)|uppercase|\bbold\b|enacb|cambria math|formul|jednadz|komisij|motivacion|power ?point|__|xxx|tock\w* pis|podtoc|\d\.\d\.\d/;
const GLAVNI = /tekst|rad (?:se |mora |treba )|pise se|pisan|otkucan|kucati|disertacij\w* (?:se|mora|treba)|body|main text|besedil|(?:nalog|delo|dela) (?:se |mora |naj )|trudot/;

/** Granica ili opis zatecenog teksta ("ne vise od 1,5", "do ovdje je pisano bez proreda") nije propisana vrijednost. */
const GRANICA = /(?:vise|vis|povek\w*|povec\w*|vec\w*|manj\w*|pomal\w*|vecj\w*) (?:od|kot|kao)\b|\bnajvise|\bnajmanje|\bnajmanj|\bnajvec|\bnajmalku|\bnajmnogu|\bminim|\bmaks|\bat (?:least|most)/;
const DOSAD = /\bdo ov(?:de|dje)\b/;
/** Sto stoji odmah iza vrijednosti: "12 za tekst" je glavni tekst, a "10 za fusnote" nije. */
const IZA = /^ ?(?:pts?\b|tock\w*|tacak\w*)?,? ?(?:za|vo|u|v|kod|kaj|for|in) (.{0,30})/;

/** Mala slova, latinica i bez dijakritike, uz mjesto svakog znaka u izvornom tekstu. */
function svediSMjestom(izvor) {
  let t = ''; const mjesto = []; let razmak = true;
  for (let i = 0; i < izvor.length; i += 1) {
    let z = izvor[i].toLowerCase();
    z = CIRILICA[z] ?? (z === 'đ' ? 'd' : z.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
    if (/\s/.test(z)) { if (razmak) continue; z = ' '; }
    razmak = z === ' ';
    for (const s of z) { t += s; mjesto.push(i); }
  }
  return { t, mjesto };
}

/** Prvi cijeli pocetak rijeci od zadanog mjesta, da citat ne pocne usred rijeci. */
const praviPocetak = (t, i) => (i <= 0 ? 0 : t.indexOf(' ', i - 1) + 1);

const broj = (s) => Number(s.replace(',', '.'));
const PROREDI = { jednostruk: 1, single: 1, enojn: 1, dvostruk: 2, double: 2, dvojn: 2 };
const prored = (s) => { const r = Object.keys(PROREDI).find((k) => s.startsWith(k)); return r ? PROREDI[r] : broj(s); };

function strana(s) {
  if (/^(?:gorn|zgorn|zgoraj|top)/.test(s)) return ['gore'];
  if (/^(?:donj|doln|spodnj|spodaj|bottom)/.test(s)) return ['dolje'];
  if (/^(?:lijev|lev|left)/.test(s)) return ['lijevo'];
  if (/^(?:desn|right)/.test(s)) return ['desno'];
  return s.startsWith('ostal') ? ['ostalo'] : ['gore', 'dolje', 'lijevo', 'desno'];
}

/** "gornja i lijeva 3,5 cm, donja 3 cm" i "3,5 cm lijeva, a po 2,5 cm ostale": strana dolazi prije ili poslije broja. */
function margine(ulaz) {
  // "2,5 cm sa svih strana. Broj stranice dolje desno": kad broj stoji prvi, strane iza kraja recenice nisu margine.
  const prvaStrana = ulaz.search(new RegExp(STRANE.source.split('|(')[0])); const prviBroj = ulaz.search(/\d ?(?:cm|mm)\b/);
  const dio = prviBroj >= 0 && prviBroj < (prvaStrana < 0 ? Infinity : prvaStrana) ? ulaz.split(/\. |•/)[0] : ulaz;
  const znakovi = [...dio.matchAll(STRANE)].map((m) => (m[1] || m[3] ? { cm: m[3] ? NaN : broj(m[1]) / (m[2] === 'mm' ? 10 : 1), kraj: m.index + m[0].length } : { strane: strana(m[0]), kraj: m.index + m[0].length }));
  const prvi = znakovi.findIndex((z) => z.cm > 0);
  if (prvi < 0) return null;
  // "od 20 - 30 mm" ostavlja izbor autoru; jedna vrijednost iz raspona bila bi izmisljena.
  if (/\d ?(?:[-–]|do) ?\d+(?:[.,]\d+)? ?(?:cm|mm)/.test(dio.slice(0, znakovi.at(-1).kraj))) return null;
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
      const pocetak = Math.max(t.lastIndexOf('. ', od) + 1, t.lastIndexOf(';', od) + 1, t.lastIndexOf('•', od) + 1, 0, praviPocetak(t, od - 90));
      const prije = t.slice(pocetak, doKraja); const blizu = prije + t.slice(doKraja, doKraja + 25).split(/[.;•]/)[0];
      const iza = /velicina|prored/.test(polje) ? t.slice(doKraja, doKraja + 45).match(IZA)?.[1].split(/[.;,•\d]/)[0] ?? '' : '';
      if (DRUGDJE.test(iza) && !GLAVNI.test(iza)) return;
      const glavni = (GLAVNI.test(prije) || GLAVNI.test(iza)) && !DRUGDJE.test(prije);
      if (/velicina|prored/.test(polje) && (DOSAD.test(prije) || GRANICA.test(t.slice(Math.max(pocetak, od - 45), doKraja).replace(/[\d.,]+\D*$/, '').split(/\d/).at(-1)))) return;
      // "od 1,0 do 1,14" je raspon, a ne vrijednost; velicina 14 bez spomena teksta gotovo je uvijek naslov.
      if (/velicina|prored/.test(polje) && /^ ?(?:do|[-–]) ?\d/.test(t.slice(doKraja, doKraja + 6))) return;
      if (polje === 'velicina' && !glavni && (vrijednost < 11 || vrijednost > 12)) return;
      if (!glavni && polje !== 'margine' && DRUGDJE.test(blizu)) return;
      const citat = text.slice(mjesto[pocetak], (mjesto[doKraja - 1] ?? text.length - 1) + 1).replace(/\s+/g, ' ').trim();
      nadeno[polje].push({ vrijednost, citat, mjesto: locator ?? null, glavni });
    };
    // Pismo je uvijek popis: "Times New Roman, Arial ili Calibri" nudi izbor, a nije spor izmedu tri vrijednosti.
    for (const m of t.matchAll(FONTOVI)) dodaj('font', [...new Set(m[0].match(FONT).map((f) => IMENA[f] ?? f[0].toUpperCase() + f.slice(1)))].sort(), m.index, m.index + m[0].length);
    for (const m of t.matchAll(VELICINA)) { const n = Number(m[1] ?? m[2]); if (n >= 10 && n <= 14) dodaj('velicina', n, m.index, m.index + m[0].length); }
    for (const m of t.matchAll(PRORED)) { const n = prored(m[1] ?? m[2]); if (n >= 1 && n <= 2) dodaj('prored', n, m.index, m.index + m[0].length); }
    for (const m of t.matchAll(MARGINE)) { // "Lijeva margina 3 cm, a ostale 2,5 cm": strana stoji ispred rijeci "margina", pa bi bez nje 3 cm preslo na ostale.
      const ispred = t.slice(Math.max(0, m.index - 40), m.index).match(/(?:(?:gorn|donj|doln|lijev|lev|desn|zgornj|spodnj)\w*(?:,| i| in| te)? )+$/);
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
