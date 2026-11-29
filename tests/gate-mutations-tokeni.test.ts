import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, relative, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  IZVOR, ZRCALO, bezKomentara, problemiPalete, problemiTokensJson, razrijesiDanje, danjeVrijednosti, type List,
} from './helpers/theme-palette';

/**
 * PALETA TEMA: JEDAN IZVOR (D-11, D-12, D-13; 2026-11-29).
 *
 * Gard nad tri stvari koje su se vec jednom tiho razisle: svijetla paleta je stajala u cetiri
 * doslovna bloka i `--pass-soft` se razlikovao (23,102,63 naspram 30,127,79), page-chrome.css je
 * fokusni prsten bojio plavim `--scan` umjesto crvenim `--brand`, a design/tokens.json je opisivao
 * Newsreader i Inter Tight dok kod isporucuje Instrument Serif i Geist Mono. Mutacije mijenjaju
 * IZVOR (tekst lista ili JSON-a u memoriji), nikad presudu.
 */

const ROOT = resolve(__dirname, '..');
const lf = (s: string): string => s.replace(/\r\n/g, '\n');
const read = (p: string): string => lf(readFileSync(resolve(ROOT, p), 'utf8'));

function cssListovi(): List[] {
  const out: List[] = [];
  const hodaj = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) hodaj(p);
      else if (e.name.endsWith('.css')) out.push({ ime: relative(ROOT, p).replace(/\\/g, '/'), css: lf(readFileSync(p, 'utf8')) });
    }
  };
  hodaj(resolve(ROOT, 'src'));
  return out.sort((a, b) => a.ime.localeCompare(b.ime));
}

const LISTOVI = cssListovi();
const DS = LISTOVI.find((l) => l.ime === IZVOR)!.css;
const PC = LISTOVI.find((l) => l.ime === ZRCALO)!.css;
const TOKENS = JSON.parse(read('design/tokens.json')) as Record<string, any>;
const postoji = (staza: string): boolean => existsSync(resolve(ROOT, staza));
const sZamjenom = (ime: string, css: string): List[] => LISTOVI.map((l) => (l.ime === ime ? { ime, css } : l));
const zamijeni = (s: string, a: string, b: string): string => {
  expect(s.split(a).length - 1, `sidro za mutaciju se mora pojaviti tocno jednom: ${a}`).toBe(1);
  return s.replace(a, () => b);
};

describe('paleta tema: baseline', () => {
  it('listovi su doista procitani (gard nije vakuumski)', () => {
    expect(LISTOVI.length).toBeGreaterThan(10);
    expect(danjeVrijednosti(DS).vrijednosti.size).toBe(23);
  });

  it('svijetla paleta zivi samo u design-system.css, zrcalo je jednako izvoru, fokus je --brand', () => {
    expect(problemiPalete(LISTOVI)).toEqual([]);
  });

  it('design/tokens.json opisuje isti kod: boje, sjene, fontovi, radius, ease, fokus, izvori', () => {
    expect(problemiTokensJson(DS, TOKENS, postoji)).toEqual([]);
  });

  it('razrijeseni list nosi stvarne svijetle vrijednosti (za gardove kontrasta)', () => {
    const r = razrijesiDanje(DS);
    expect(bezKomentara(r)).not.toMatch(/var\(--day-/);
    expect(r).toContain('--pass-soft: rgba(23,102,63,.12);');
  });
});

describe('paleta tema: mutacije', () => {
  it('MUTACIJA: vracena doslovna svijetla kopija u page-chrome.css', () => {
    const mut = `${PC}\nhtml:root[data-theme="light"]{--paper:#FDFBF3;--pass-soft:rgba(30,127,79,.12)}\n`;
    expect(problemiPalete(sZamjenom(ZRCALO, mut))).toEqual([
      'src/shared/page-chrome.css: svijetla paleta izvan design-system.css (html:root[data-theme="light"]: --paper)',
      'src/shared/page-chrome.css: svijetla paleta izvan design-system.css (html:root[data-theme="light"]: --pass-soft)',
    ]);
  });

  it('MUTACIJA: vracena sustavna kopija pod prefers-color-scheme u page-chrome.css', () => {
    const mut = `${PC}\n@media (prefers-color-scheme:light){html:root:not([data-theme]){--desk:#DFD8C6}}\n`;
    expect(problemiPalete(sZamjenom(ZRCALO, mut))).toEqual([
      'src/shared/page-chrome.css: svijetla paleta izvan design-system.css (html:root:not([data-theme]): --desk)',
    ]);
  });

  it('MUTACIJA: vracen plavi --scan fokusni prsten u zrcalo', () => {
    const mut = zamijeni(PC, 'html:root{', 'html:root{--focus:0 0 0 2px var(--paper),0 0 0 4px var(--scan);');
    expect(problemiPalete(sZamjenom(ZRCALO, mut))).toEqual([
      'src/shared/page-chrome.css: deklarira --focus (html:root)',
    ]);
  });

  it('MUTACIJA: fokusni prsten izvora vise ne crta --brand', () => {
    const mut = zamijeni(DS, '0 0 0 4px var(--brand);', '0 0 0 4px var(--scan);');
    expect(problemiPalete(sZamjenom(IZVOR, mut))).toEqual(['design-system.css: --focus ne crta --brand']);
  });

  it('MUTACIJA: tamno zrcalo se razislo od izvora', () => {
    const m = /html:root\{[^}]*?--desk:\s*([^;]+);/.exec(PC);
    expect(m, 'zrcalo mora nositi --desk').not.toBeNull();
    const mut = PC.replace(m![0], () => m![0].replace(m![1], '#000000'));
    expect(problemiPalete(sZamjenom(ZRCALO, mut))).toEqual([
      'src/shared/page-chrome.css: zrcalo --desk se razlikuje od design-system.css',
    ]);
  });

  it('MUTACIJA: doslovna vrijednost umjesto preusmjeravanja u izricitoj grani', () => {
    const mut = zamijeni(DS, '\n  --pass-soft: var(--day-pass-soft);', '\n  --pass-soft: rgba(30, 127, 79, .12);');
    expect(problemiPalete(sZamjenom(IZVOR, mut))).toEqual([
      'design-system.css, izricita grana: --pass-soft nije preusmjeravanje na --day-pass-soft',
    ]);
  });

  it('MUTACIJA: sustavnoj grani nedostaje token', () => {
    const mut = zamijeni(DS, '    --red-on-desk: var(--day-red-on-desk);\n', '');
    expect(problemiPalete(sZamjenom(IZVOR, mut))).toEqual([
      'design-system.css, grana "kao sustav": nedostaje --red-on-desk',
    ]);
  });

  it('MUTACIJA: druga deklaracija iste danje vrijednosti', () => {
    const mut = `${DS}\n:root { --day-paper: #FFFFFF; }\n`;
    expect(problemiPalete(sZamjenom(IZVOR, mut))).toEqual(['design-system.css: --day-paper deklariran vise puta']);
  });

  it('MUTACIJA: tokens.json s krivom svijetlom vrijednoscu i starim fontom', () => {
    const mut = structuredClone(TOKENS);
    mut.primitive.color.light['pass-soft'] = 'rgba(30, 127, 79, .12)';
    mut.primitive.font['display-serif'] = '"Newsreader", Georgia, serif';
    expect(problemiTokensJson(DS, mut, postoji)).toEqual([
      'tokens.json light.pass-soft: rgba(30, 127, 79, .12) umjesto rgba(23,102,63,.12)',
      'tokens.json font.display-serif: "Newsreader", Georgia, serif umjesto ' + normal(TOKENS.primitive.font['display-serif']),
    ]);
  });

  it('MUTACIJA: tokens.json bez svijetlog tokena, sa starim prstenom i nepostojecim izvorom', () => {
    const mut = structuredClone(TOKENS);
    delete mut.primitive.color.light['red-on-desk'];
    mut.semantic.focus.ring = '0 0 0 2px var(--paper), 0 0 0 4px var(--scan)';
    mut.meta.source = 'src/shared/route-shell.css';
    expect(problemiTokensJson(DS, mut, postoji)).toEqual([
      'tokens.json: nema light.red-on-desk',
      'tokens.json semantic.focus.ring: 0 0 0 2px var(--paper), 0 0 0 4px var(--scan) umjesto 0 0 0 2px var(--panel),0 0 0 4px var(--brand)',
      'tokens.json meta.source: src/shared/route-shell.css ne postoji',
    ]);
  });
});

function normal(v: string): string {
  return v.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ',').replace(/\(\s*/g, '(').replace(/\s*\)/g, ')').trim();
}
