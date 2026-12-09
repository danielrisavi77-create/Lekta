/**
 * PALETA TEMA: jedan izvor, nula kopija (D-11, D-12, D-13).
 *
 * Svijetla paleta je do 2026-11-29 stajala u cetiri doslovna bloka (dva u design-system.css, dva u
 * page-chrome.css) i jedan se razisao (`--pass-soft`); page-chrome.css je usput gazio fokusni
 * prsten plavim `--scan`, a design/tokens.json je opisivao fontove kojih u kodu vise nema. Ovaj
 * modul je CISTA presuda nad tekstom listova: vraca imenovane probleme, prazan popis je cisto.
 * Gard i mutacije: tests/gate-mutations-tokeni.test.ts.
 */

export interface List { ime: string; css: string }
export interface Pravilo { selektor: string; kontekst: string[]; tijelo: string }

export const IZVOR = 'src/shared/design-system.css';
/** List koji namjerno zrcali TAMNE primitive pod `html:root` (0,1,1); svaka vrijednost mora biti ista. */
export const ZRCALO = 'src/shared/page-chrome.css';
export const IZRICITA = 'html:root[data-theme="light"]';
export const IZRICITA_GOLA = '[data-theme="light"]';
export const SUSTAVNA = 'html:root:not([data-theme])';
export const SUSTAVNI_UPIT = '@media (prefers-color-scheme: light)';
/** Glasovi koje design-system.css definira i tokens.json mora opisati istim vrijednostima. */
export const FONT_TOKENI = ['display-serif', 'mono', 'ui', 'sans', 'font-hand', 'font-doc', 'ink-serif'] as const;

export function bezKomentara(css: string): string {
  return css.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, ' ');
}

/** Razmaci, razmak uz zarez i zagradu te velicina slova u hex zapisu nisu ugovor. */
export function normaliziraj(v: string): string {
  return v.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ',').replace(/\(\s*/g, '(').replace(/\s*\)/g, ')')
    .replace(/#[0-9a-f]{3,8}\b/gi, (h) => h.toUpperCase()).trim();
}

/** Pravila lista s kontekstom at-pravila (`@media ...`); komentari se prije mice. */
export function pravila(css: string): Pravilo[] {
  const c = bezKomentara(css);
  const out: Pravilo[] = [];
  const stog: string[] = [];
  let pocetak = 0;
  for (let i = 0; i < c.length; i += 1) {
    const ch = c[i];
    if (ch === ';' && c.slice(pocetak, i).trim().startsWith('@')) { pocetak = i + 1; continue; }
    if (ch === '}') { stog.pop(); pocetak = i + 1; continue; }
    if (ch !== '{') continue;
    const glava = c.slice(pocetak, i).trim().replace(/\s+/g, ' ');
    if (glava.startsWith('@')) { stog.push(glava); pocetak = i + 1; continue; }
    const kraj = c.indexOf('}', i);
    if (kraj < 0) break;
    out.push({ selektor: glava, kontekst: [...stog], tijelo: c.slice(i + 1, kraj) });
    i = kraj;
    pocetak = kraj + 1;
  }
  return out;
}

/** Selektori liste razdvojeni zarezom IZVAN zagrada (`:is(a,b)` je jedan). */
export function selektoriListe(selektor: string): string[] {
  const out: string[] = [];
  let dubina = 0; let buf = '';
  for (const ch of selektor) {
    if (ch === '(') dubina += 1;
    if (ch === ')') dubina -= 1;
    if (ch === ',' && dubina === 0) { out.push(buf.trim()); buf = ''; } else buf += ch;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

export function deklaracije(tijelo: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const [, ime, v] of tijelo.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) m.set(ime, normaliziraj(v));
  return m;
}

/** Svi `--day-*` iz izvora: ime bez prefiksa -> vrijednost, i popis dvostrukih deklaracija. */
export function danjeVrijednosti(css: string): { vrijednosti: Map<string, string>; dvostruke: string[] } {
  const vrijednosti = new Map<string, string>();
  const dvostruke: string[] = [];
  for (const p of pravila(css)) {
    for (const [ime, v] of deklaracije(p.tijelo)) {
      if (!ime.startsWith('--day-')) continue;
      const kljuc = ime.slice('--day-'.length);
      if (vrijednosti.has(kljuc)) dvostruke.push(ime);
      vrijednosti.set(kljuc, v);
    }
  }
  return { vrijednosti, dvostruke };
}

/**
 * Tekst lista u kojem je svako `var(--day-x)` zamijenjeno svojom vrijednoscu, tocno kao sto bi
 * preglednik razrijesio izravan alias. Postoji da gardovi kontrasta i dalje racunaju nad stvarnom
 * bojom svijetle teme; nepoznat alias BACA, jer bi tihi ostatak mjerio prazan niz.
 */
export function razrijesiDanje(css: string): string {
  const { vrijednosti } = danjeVrijednosti(css);
  // Komentari ostaju netaknuti (smiju spominjati `var(--day-x)`); zamjenjuje se samo kod.
  return css.replace(/\r\n/g, '\n').split(/(\/\*[\s\S]*?\*\/)/).map((dio) => (dio.startsWith('/*') ? dio
    : dio.replace(/var\(\s*--day-([\w-]+)\s*\)/g, (_m, ime: string) => {
      const v = vrijednosti.get(ime);
      if (v === undefined) throw new Error(`var(--day-${ime}) nema vrijednost u listu`);
      return v;
    }))).join('');
}

const svijetliSelektor = (s: string): boolean =>
  /\[data-theme=["']?light["']?\]/.test(s) || /:not\(\[data-theme\]\)/.test(s);

function provjeriGranu(naziv: string, tijelo: string | null, dan: Map<string, string>): string[] {
  if (tijelo === null) return [`design-system.css: nema grane ${naziv}`];
  const problemi: string[] = [];
  const d = deklaracije(tijelo);
  for (const [ime, v] of d) {
    const kljuc = ime.slice(2);
    if (v !== `var(--day-${kljuc})`) problemi.push(`design-system.css, ${naziv}: ${ime} nije preusmjeravanje na --day-${kljuc}`);
    else if (!dan.has(kljuc)) problemi.push(`design-system.css, ${naziv}: --day-${kljuc} nema vrijednost`);
  }
  for (const kljuc of dan.keys()) if (!d.has(`--${kljuc}`)) problemi.push(`design-system.css, ${naziv}: nedostaje --${kljuc}`);
  return problemi;
}

/** Tamni primitivi izvora: sva `:root` pravila bez at-konteksta, bez `--day-*`. */
export function tamniKorijen(css: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of pravila(css)) {
    if (p.selektor !== ':root' || p.kontekst.length) continue;
    for (const [ime, v] of deklaracije(p.tijelo)) if (!ime.startsWith('--day-')) m.set(ime, v);
  }
  return m;
}

export function problemiPalete(listovi: readonly List[]): string[] {
  const problemi: string[] = [];
  const izvor = listovi.find((l) => l.ime === IZVOR);
  if (!izvor) return [`nema izvora ${IZVOR}`];
  const sva = pravila(izvor.css);
  const { vrijednosti: dan, dvostruke } = danjeVrijednosti(izvor.css);
  if (dan.size === 0) problemi.push('design-system.css: nema --day-* vrijednosti svijetle teme');
  for (const ime of dvostruke) problemi.push(`design-system.css: ${ime} deklariran vise puta`);

  const izricita = sva.find((p) => !p.kontekst.length && selektoriListe(p.selektor).includes(IZRICITA));
  if (izricita && !selektoriListe(izricita.selektor).includes(IZRICITA_GOLA)) {
    problemi.push(`design-system.css: izricita grana nema selektora ${IZRICITA_GOLA} (lampin overlay)`);
  }
  problemi.push(...provjeriGranu('izricita grana', izricita?.tijelo ?? null, dan));
  const sustavna = sva.find((p) => p.kontekst.join(' ') === SUSTAVNI_UPIT && p.selektor === SUSTAVNA);
  problemi.push(...provjeriGranu('grana "kao sustav"', sustavna?.tijelo ?? null, dan));

  const focus = tamniKorijen(izvor.css).get('--focus');
  if (!focus || !focus.includes('var(--brand)')) problemi.push('design-system.css: --focus ne crta --brand');

  const korijen = tamniKorijen(izvor.css);
  for (const l of listovi) {
    if (l.ime === IZVOR) continue;
    for (const p of pravila(l.css)) {
      if (p.kontekst.some((k) => k.startsWith('@keyframes'))) continue;
      const d = deklaracije(p.tijelo);
      for (const ime of d.keys()) {
        if (ime === '--focus') problemi.push(`${l.ime}: deklarira --focus (${p.selektor})`);
        if (ime.startsWith('--day-')) problemi.push(`${l.ime}: deklarira ${ime} (${p.selektor})`);
        else if (dan.has(ime.slice(2)) && selektoriListe(p.selektor).some(svijetliSelektor)) {
          problemi.push(`${l.ime}: svijetla paleta izvan design-system.css (${p.selektor}: ${ime})`);
        }
      }
      if (l.ime === ZRCALO && p.selektor === 'html:root' && !p.kontekst.length) {
        for (const [ime, v] of d) {
          if (ime === '--focus') continue;
          const ocekivano = korijen.get(ime);
          if (ocekivano === undefined) problemi.push(`${l.ime}: zrcalo nosi ${ime} kojeg design-system.css nema`);
          else if (ocekivano !== v) problemi.push(`${l.ime}: zrcalo ${ime} se razlikuje od design-system.css`);
        }
      }
    }
  }
  return problemi;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
/** `NOTE` i `RULE` su obrazlozenja uz tokene, ne tokeni. */
const unosi = (v: unknown): [string, unknown][] => Object.entries(obj(v)).filter(([k]) => !/^[A-Z]+$/.test(k));

/**
 * design/tokens.json naspram design-system.css, u OBA smjera: svaka vrijednost iz JSON-a postoji u
 * listu i jednaka je, i svaki primitiv svijetle palete, font i radius iz lista postoji u JSON-u.
 * `postoji` odgovara postoji li staza iz `meta.source` (izvor koji ne postoji je izmisljen izvor).
 */
export function problemiTokensJson(dsCss: string, tokens: unknown, postoji: (staza: string) => boolean): string[] {
  const problemi: string[] = [];
  const t = obj(tokens);
  const prim = obj(t.primitive);
  const boje = obj(prim.color);
  const sjene = obj(prim.shadow);
  const korijen = tamniKorijen(dsCss);
  const { vrijednosti: dan } = danjeVrijednosti(dsCss);
  const usporedi = (put: string, json: unknown, css: string | undefined): void => {
    if (css === undefined) { problemi.push(`tokens.json ${put}: nema u design-system.css`); return; }
    if (typeof json !== 'string') { problemi.push(`tokens.json ${put}: nedostaje`); return; }
    if (normaliziraj(json) !== css) problemi.push(`tokens.json ${put}: ${json} umjesto ${css}`);
  };
  for (const tema of ['dark', 'light'] as const) {
    const skup = obj(boje[tema]);
    for (const [k, v] of unosi(skup)) {
      usporedi(`${tema}.${k}`, v, tema === 'light' ? (dan.get(k) ?? korijen.get(`--${k}`)) : korijen.get(`--${k}`));
    }
    for (const [k, v] of unosi(sjene)) {
      usporedi(`shadow.${k}.${tema}`, obj(v)[tema], tema === 'light' ? dan.get(k) : korijen.get(`--${k}`));
    }
    for (const k of dan.keys()) {
      if (!(k in skup) && !(k in sjene)) problemi.push(`tokens.json: nema ${tema}.${k}`);
    }
  }
  const fontovi = obj(prim.font);
  for (const [k, v] of unosi(fontovi)) usporedi(`font.${k}`, v, korijen.get(`--${k}`));
  for (const k of FONT_TOKENI) if (!(k in fontovi)) problemi.push(`tokens.json: nema font.${k}`);
  for (const grupa of ['radius', 'ease'] as const) {
    for (const [k, v] of unosi(prim[grupa])) usporedi(`${grupa}.${k}`, v, korijen.get(`--${k}`));
  }
  usporedi('semantic.focus.ring', obj(obj(t.semantic).focus).ring, korijen.get('--focus'));
  const izvor = obj(t.meta).source;
  if (typeof izvor !== 'string') problemi.push('tokens.json: meta.source nedostaje');
  else {
    for (const [staza] of izvor.matchAll(/(?:src|design)\/[\w./-]+\.(?:css|ts|html)/g)) {
      if (!postoji(staza)) problemi.push(`tokens.json meta.source: ${staza} ne postoji`);
    }
  }
  return problemi;
}
