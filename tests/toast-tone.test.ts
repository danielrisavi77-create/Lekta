/**
 * Kratka poruka na dnu (toast) nosi TON. Prije je svaka imala zelenu tocku, pa je "nije uspjelo"
 * stajalo uz znak uspjeha.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseSync } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { showToast, type ToastTone } from '../src/ui/toast';

const KORIJEN = path.resolve(__dirname, '..');
const citaj = (p: string) => fs.readFileSync(path.join(KORIJEN, p), 'utf8').replace(/\r/g, '');
const izvori = (dir: string): string[] => fs.readdirSync(path.join(KORIJEN, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? izvori(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

const TONOVI = ['info', 'ok', 'warn', 'error'];
/** Rijeci neuspjeha: poruka s njima ne smije izgledati ni kao uspjeh ni kao obicna obavijest. */
const NEUSPJEH = /nije uspj|grešk|ne mogu|nije moguć|nije dostupn|se nije učital|nisu učitan|nije poslan|nije konfiguriran|nije pronađen|ne podržava/i;

type Cvor = { type: string; start: number; end: number; [k: string]: unknown };
const jeCvor = (x: unknown): x is Cvor => !!x && typeof x === 'object' && typeof (x as Cvor).type === 'string';
const djeca = (n: Cvor): Cvor[] => Object.values(n).flat().filter(jeCvor);
const parsiraj = (ime: string, izvor: string): Cvor => {
  const { program, errors } = parseSync(ime, izvor);
  expect(errors, ime).toEqual([]);
  return program as unknown as Cvor;
};
function obidji(n: Cvor, posjet: (c: Cvor) => void): void {
  posjet(n);
  for (const d of djeca(n)) obidji(d, posjet);
}

/** Sav tekst koji izraz moze dati: literali, predlosci i imenovane konstante iz src. */
function tekst(n: Cvor, konstante: Map<string, string>): string {
  if (n.type === 'Literal') return typeof n.value === 'string' ? n.value : '';
  if (n.type === 'TemplateElement') return (n.value as { raw: string }).raw;
  if (n.type === 'Identifier') return konstante.get(String(n.name)) ?? '';
  return djeca(n).map((d) => tekst(d, konstante)).join(' ');
}

function skupiKonstante(datoteke: Array<[string, Cvor]>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, program] of datoteke) {
    obidji(program, (n) => {
      if (n.type !== 'VariableDeclarator' || !jeCvor(n.id) || !jeCvor(n.init)) return;
      const ime = String(n.id.name ?? '');
      if (/^[A-Z_]+$/.test(ime)) out.set(ime, tekst(n.init, out));
    });
  }
  return out;
}

/** Problemi poziva `toast(...)` i `*.toast(...)`; prazan popis je cisto. */
function problemiPoziva(datoteke: Array<[string, string]>): { pozivi: number; problemi: string[] } {
  const stabla = datoteke.map(([ime, izvor]): [string, Cvor] => [ime, parsiraj(ime, izvor)]);
  const konstante = skupiKonstante(stabla);
  const problemi: string[] = [];
  let pozivi = 0;
  stabla.forEach(([ime, program], i) => {
    obidji(program, (n) => {
      if (n.type !== 'CallExpression') return;
      const f = n.callee as Cvor;
      const naziv = f.type === 'Identifier' ? f.name : f.type === 'MemberExpression' ? (f.property as Cvor).name : '';
      if (naziv !== 'toast') return;
      pozivi += 1;
      const [poruka, ton] = n.arguments as Cvor[];
      const gdje = `${ime}:${datoteke[i][1].slice(0, n.start).split('\n').length}`;
      const vrijednost = ton?.type === 'Literal' ? String(ton.value) : '';
      if (!TONOVI.includes(vrijednost)) problemi.push(`${gdje} nema ton`);
      else if (NEUSPJEH.test(tekst(poruka, konstante)) && vrijednost !== 'error' && vrijednost !== 'warn') {
        problemi.push(`${gdje} neuspjeh s tonom ${vrijednost}`);
      }
    });
  });
  return { pozivi, problemi };
}

const SRC: Array<[string, string]> = izvori('src').filter((p) => p.endsWith('.ts')).map((p) => [p, citaj(p)]);

describe('toast: svaki poziv ima tocan ton', () => {
  it('svi pozivi u src imaju ton, a neuspjeh je error ili warn', () => {
    const { pozivi, problemi } = problemiPoziva(SRC);
    expect(pozivi, 'gard mora nesto mjeriti').toBeGreaterThan(50);
    expect(problemi).toEqual([]);
  });

  it('negativna kontrola: neuspjeh bez tona ili s tonom uspjeha pada', () => {
    const lose = "const PORUKA = 'Plaćanje se nije učitalo.';\n"
      + "toast('Prijava nije uspjela.', 'ok');\nd.toast(PORUKA, 'info');\ntoast(x ? 'Greška.' : 'Dobro.');";
    expect(problemiPoziva([['l.ts', lose]]).problemi).toEqual([
      'l.ts:2 neuspjeh s tonom ok', 'l.ts:3 neuspjeh s tonom info', 'l.ts:4 nema ton',
    ]);
  });
});

/** Stvarni `#toastWrap` iz stranice, da se mjeri ugnijezdenost zivih regija kakvu korisnik dobiva. */
function omotac(html: string): HTMLElement {
  const pogodak = /<div class="toast-wrap" id="toastWrap">[\s\S]*?<\/div><\/div>/.exec(citaj(html));
  expect(pogodak, `${html} nema #toastWrap ocekivanog oblika`).not.toBeNull();
  document.body.innerHTML = pogodak![0];
  return document.getElementById('toastWrap')!;
}

describe('toast: prikaz', () => {
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

  it.each(['rad/index.html', 'index.html'])('%s: greska je alert izvan ostalih zivih regija, ostalo status', (html) => {
    const wrap = omotac(html);
    for (const ton of TONOVI) showToast(wrap, document, `poruka ${ton}`, ton as ToastTone);
    for (const ton of TONOVI) {
      const n = wrap.querySelector(`.toast[data-tone="${ton}"]`)!;
      const zive = [];
      for (let e: Element | null = n; e; e = e.parentElement) {
        if (e.matches('[role="alert"],[role="status"],[aria-live]')) zive.push(e.getAttribute('role'));
      }
      expect(zive, ton).toEqual([ton === 'error' ? 'alert' : 'status']);
    }
  });

  it('greska i upozorenje nose rijec za citac zaslona, bez udvajanja', () => {
    const wrap = omotac('rad/index.html');
    const tekstovi = ([
      ['Kopiranje nije uspjelo.', 'error'], ['Greška pri plaćanju.', 'error'], ['Potvrdi profil.', 'warn'],
      ['Spremljeno.', 'ok'], ['Otvaram.', undefined],
    ] as const).map(([poruka, ton]) => showToast(wrap, document, poruka, ton));
    expect(tekstovi.map((n) => n.textContent)).toEqual([
      'Greška: Kopiranje nije uspjelo.', 'Greška pri plaćanju.', 'Upozorenje: Potvrdi profil.', 'Spremljeno.', 'Otvaram.',
    ]);
    expect(tekstovi[0].querySelector('.sr-only')?.textContent).toBe('Greška: ');
    expect(tekstovi[4].dataset.tone).toBe('info');
  });

  it('greska ostaje 8 s, ostale 3,5 s', () => {
    vi.useFakeTimers();
    const wrap = omotac('rad/index.html');
    for (const ton of TONOVI) showToast(wrap, document, ton, ton as ToastTone);
    const ostale = () => [...wrap.querySelectorAll('.toast')].map((n) => (n as HTMLElement).dataset.tone);
    vi.advanceTimersByTime(3499);
    expect(ostale()).toHaveLength(4);
    vi.advanceTimersByTime(1);
    expect(ostale()).toEqual(['error']);
    vi.advanceTimersByTime(4499);
    expect(ostale()).toEqual(['error']);
    vi.advanceTimersByTime(1);
    expect(ostale()).toEqual([]);
  });
});

/** Selektori svih CSS pravila u src, bez komentara. */
function selektori(css: string): string[] {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim());
}
const CSS = izvori('src').filter((p) => p.endsWith('.css')).map(citaj).join('\n');

describe('toast: stil', () => {
  const baza = (css: string) => selektori(css).filter((s) => s === '.toast').length;
  const zelena = (css: string) => [...css.matchAll(/(\.toast[^{},]*)::before\{[^}]*var\(--pass\)/g)].map((m) => m[1]);

  it('jedno pravilo za .toast, zelena tocka samo za ton ok, svaki ton ima svoj oblik', () => {
    expect(baza(CSS)).toBe(1);
    expect(zelena(CSS)).toEqual(['.toast[data-tone="ok"]']);
    for (const ton of TONOVI) expect(selektori(CSS)).toContain(`.toast[data-tone="${ton}"]::before`);
  });

  it('negativna kontrola: drugo pravilo i zelena na svakoj poruci se vide', () => {
    const lose = '.toast{color:red}\n.a{}\n.toast{display:flex}\n.toast::before{background:var(--pass)}';
    expect(baza(lose)).toBe(2);
    expect(zelena(lose)).toEqual(['.toast']);
  });
});
