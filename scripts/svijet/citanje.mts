/**
 * Od nalaza pretrazivaca do zapisa pravila, bez modela: koji se dokumenti uopce citaju, odgovara li
 * upisana vrijednost citatu i kako zapis ulazi u potvrda/<zemlja>.json. Ciste funkcije; mrezu i datoteke
 * drzi zemlja.mts.
 */
import type { Pravilo, Zapis } from './izvori.mts';

/** Konkretan podatak o izgledu rada: rijec polja uz broj ili ime fonta, na jezicima zemalja iz zemlje.json. */
const PODACI: Record<'font' | 'velicina' | 'prored' | 'margine', RegExp> = {
  font: /times\s*new|arial|calibri|garamond|cambria|helvetica|verdana|palatino|тајмс|明朝|ゴシック/i,
  velicina: /(?:schriftgr|taille|tama[ñn]|tamanho|dimensione|corpo|corps|mida|size|veli[čc]in|велич|голем|velikost|roman|arial|calibri|garamond).{0,30}?1[0-4](?!\d)|1[0-4][- ]?(?:punkt|ポイント|pt)|(?<![\d.,])1[0-4](?:[.,]5)?\s*[-–]?\s*(?:pts?\b|points?|punt|pont)/i,
  prored: /(?:zeilenabst|inter(?:ligne|linea|lineado|lineat|li[ñn]ado)|entreli[ñn]|espa[çc]|entrelin|spac|prored|проред|razma[kc]|размак|行間).{0,40}?(?:\d|simple|double|doble|sencillo|sinxelo|singol|doppi|duplo)|\d.{0,3}zeilig|espacio y medio|doble espacio/i,
  margine: /(?:r[aä]nd|marg|marž|marz|марг|余白).{0,80}?\d|(?:links|rechts|oben|unten)\s*:?\s*\d/i,
};
export const konkretnihPodataka = (odlomci: readonly string[]): number => Object.values(PODACI).filter((re) => odlomci.some((t) => re.test(t))).length;

/**
 * Cita li se dokument. Prag je izmjeren na 1966 dokumenata DE, AT, CH, FR, ES i IT (27. 12. 2026.): `upute` s barem
 * jednim podatkom i `mozda` s barem dva zadrzavaju 531 od 539 dokumenata koji su dali pravilo.
 */
export const zaCitanje = (d: { presuda: string; odlomci: readonly string[] }): boolean => konkretnihPodataka(d.odlomci) >= (d.presuda === 'upute' ? 1 : 2);

/** Odsjecci teksta oko podataka; ostatak dokumenta citac ne dobiva. */
export function odlomci(tekst: string, najvise = 2600): string[] {
  const raspon: [number, number][] = [];
  for (const re of Object.values(PODACI)) {
    let n = 0;
    for (const m of tekst.matchAll(new RegExp(re.source, 'gi'))) {
      if (n++ >= 8) break;
      raspon.push([Math.max(0, m.index - 110), m.index + m[0].length + 130]);
    }
  }
  const spojeno: [number, number][] = [];
  for (const [a, b] of raspon.sort((x, y) => x[0] - y[0])) {
    const z = spojeno.at(-1);
    if (z && a <= z[1] + 40) z[1] = Math.max(z[1], b); else spojeno.push([a, b]);
  }
  const out: string[] = [];
  for (const [a, b] of spojeno) {
    const t = tekst.slice(a, b).replace(/\s+/g, ' ').trim();
    if (out.join('').length + t.length > najvise) break;
    out.push(t);
  }
  return out;
}

const RIJEC_PROREDA: Record<string, RegExp> = {
  1: /simple|sencill|sinxel|singol|single|einzeilig|einfach|jednostruk|enojni/i,
  1.5: /medio|mezz|et demi|one.and.a.half|anderthalb|eineinhalb|1½|1 ?1\/2|mitg|meio/i,
  2: /doble|doppi|double|doppelt|zweizeilig|dvostruk|duplo/i,
};

/** Broj ispisan rijecju ("drei cm", "doce puntos") na jezicima na kojima se to u uputama javlja. */
const RIJEC_BROJA: [RegExp, number][] = [[/\b(?:zwei|dos|due|deux|two|dva|два)\b/, 2], [/\b(?:drei|tres|tre|trois|three|tri|три)\b/, 3], [/\b(?:zwölf|doce|dodici|douze|twelve|dvanaest|дванаест)\b/, 12]];
/** Isti font drugim zapisom: skracen ili s tipfelerom iz izvornika. */
const FONT_DRUKCIJE: Record<string, RegExp> = { times: /\btime new|\btms\b|\btnr\b|тајмс|тимес/, courier: /courrier/ };

/** Ime fonta u cirilicnom tekstu cesto ima koje cirilicno slovo istog izgleda ("Тimes"). */
const latinicom = (t: string): string => t.replace(/[а-я]+(?=[a-z])|(?<=[a-z])[а-я]+/g, (d) => [...d].map((s) => ({ т: 't', а: 'a', е: 'e', о: 'o', с: 'c', р: 'p', і: 'i' })[s] ?? s).join(''));

/** Zasto vrijednost ne slijedi iz svog citata; prazno kad slijedi. Citat je dokaz samo ako je vrijednost u njemu. */
export function neskladCitata(polje: string, { vrijednost: v, citat }: Pravilo): string[] {
  const c = latinicom(citat.normalize('NFKC').toLowerCase()).replace(/1 (?:(?:e|y|i|et|und|and) )?1\u20442|11\u20442/g, '1.5').replace(/(\d)[,’'´](\d)/g, '$1.$2').replace(/(?<![\d.])1, 5(?!\d)/g, '1.5');
  const brojevi = [...(c.match(/\d+(?:\.\d+)?/g) ?? []).map(Number), ...RIJEC_BROJA.filter(([re]) => re.test(c)).map(([, n]) => n)];
  const ima = (x: number): boolean => brojevi.some((b) => b === x || Math.abs(b / 10 - x) < 0.001 || Math.abs(b * 2.54 - x) < 0.03);
  if (polje === 'font') return [v].flat().map(String).filter((f) => { const ime = f.toLowerCase().split(/\s/)[0]!; return !c.includes(ime) && !FONT_DRUKCIJE[ime]?.test(c); }).map((f) => `font ${f}`);
  if (polje === 'velicina') return [v].flat().filter((x) => !brojevi.includes(x as number)).map((x) => `velicina ${x}`);
  if (polje === 'prored') {
    if (/\b1\.5 ?cm/.test(c)) return ['prored je u centimetrima'];
    return brojevi.includes(v as number) || RIJEC_PROREDA[String(v)]?.test(c) ? [] : [`prored ${v}`];
  }
  return Object.entries(v as Record<string, number>).filter(([, x]) => !ima(x)).map(([k, x]) => `${k} ${x}`);
}

/** Jedan redak koji vrati citac dokumenata. */
export interface Procitano {
  id: string; url: string; vrste: string[]; samo?: string | null; napomena?: string; sken?: boolean;
  pravila: Record<string, { v: unknown; c: string; p?: boolean }>;
}
interface Popis { ustanove: { naziv: string; sastavnice: { id: string; naziv: string }[] }[] }

const PREPORUKA = /empfohlen|empfehl|\bca\.|circa|etwa |mindestens|in der regel|üblich|vorzugsweise|at least|minimum|recommend|approximately|preferabl|environ|conseill|au moins|recomend|aconsej|aproximad|al menos|consigli|raccomand|almeno|suggerit|prepor|препор/i;
const VRSTE = ['završni', 'magistarski', 'doktorski', 'seminarski'];

/** Dodaje procitane zapise postojecima; dokument koji vec ima zapis se ne ponavlja, a odbijeni nosi razlog. */
export function dodaj(postojeci: readonly Zapis[], novi: readonly Procitano[], popis: Popis): { zapisi: Zapis[]; odbijeno: string[] } {
  const jedinice = new Map(popis.ustanove.flatMap((u) => u.sastavnice.map((s) => [s.id, { u, s }] as const)));
  const zapisi = [...postojeci];
  const poznato = new Set(postojeci.flatMap((z) => z.dokumenti));
  const broj = new Map<string, number>();
  for (const z of postojeci) broj.set(z.id, Math.max(broj.get(z.id) ?? 0, Number(/-(\d+)$/.exec(z.unos ?? '')?.[1] ?? 0)));
  const odbijeno: string[] = [];
  for (const n of novi) {
    if (poznato.has(n.url)) continue;
    const j = jedinice.get(n.id);
    const pravila = Object.fromEntries(Object.entries(n.pravila).map(([k, { v, c, p }]) => {
      const citat = c.replace(/\s*\[(?:odlomak|stranica) \d+\]\s*/g, ' ').trim();
      const vrijednost = Array.isArray(v) && k === 'velicina' && v.length === 1 ? v[0] : v;
      return [k, { vrijednost, citat, ...((p || PREPORUKA.test(citat)) && { preporuka: true }) }];
    })) as Record<string, Pravilo>;
    const nesklad = Object.entries(pravila).flatMap(([k, p]) => neskladCitata(k, p));
    const razlog = !j ? 'jedinica nije u popisu' : /KRIVA JEDINICA/.test(n.napomena ?? '') ? n.napomena!
      : !Object.keys(pravila).length ? 'nema pravila' : nesklad.length ? `ne slijedi iz citata: ${nesklad.join(', ')}` : null;
    if (razlog || !j) { odbijeno.push(`${n.id} ${n.url}: ${razlog}`); continue; }
    broj.set(n.id, (broj.get(n.id) ?? 0) + 1);
    const vrste = n.vrste.map((x) => (x === 'diplomski' ? 'magistarski' : x));
    zapisi.push({
      id: n.id, unos: `${n.id}-${broj.get(n.id)}`, ustanova: j.u.naziv, jedinica: n.id.endsWith('-sve') ? 'Cijela ustanova' : j.s.naziv,
      vrste: VRSTE.filter((x) => vrste.includes(x)), ...(n.samo?.trim() && { opseg: { odsjek: n.samo.trim() } }), pravila,
      ...(n.napomena && { napomena: n.napomena }), dokumenti: [n.url], ...(n.sken && { sken: true }),
    });
    poznato.add(n.url);
  }
  return { zapisi, odbijeno };
}

export interface UzorakDokumenta { url: string; sha?: string | null }

/** Upit moze birati dokument. Samo dug naziv stvarne datoteke bez upita smije promijeniti mapu na istom webu. */
function kljucevi({ url, sha }: UzorakDokumenta): string[] {
  const u = new URL(url);
  const host = u.host.replace(/^www\./, '');
  const put = u.pathname.replace(/\/+$/, '').split('/').map((dio) => {
    try { return decodeURIComponent(dio).normalize('NFC'); } catch { return dio; }
  });
  const izlaz = [JSON.stringify([host, put, u.search])];
  const ime = put.at(-1) ?? '';
  if (!u.search && ime.length >= 20 && /\.(pdf|docx?|odt|zip)$/i.test(ime)) {
    izlaz.push(`ime:${host}/${ime.toLowerCase()}`);
  }
  // Crawler sprema prvih 12 bajtova SHA-256. Isti otisak vrijedi i nakon selidbe domene.
  if (sha && /^[a-f0-9]{24}$/i.test(sha)) izlaz.push(`sha:${sha.toLowerCase()}`);
  return izlaz;
}

export function odziv(ogledni: readonly UzorakDokumenta[], nadeno: readonly (string | UzorakDokumenta)[]): { nadeno: number; propusteno: string[] } {
  const poznati = new Set(nadeno.flatMap((d) => kljucevi(typeof d === 'string' ? { url: d } : d)));
  const propusteno = ogledni.filter((d) => !kljucevi(d).some((k) => poznati.has(k))).map((d) => d.url);
  return { nadeno: ogledni.length - propusteno.length, propusteno };
}
