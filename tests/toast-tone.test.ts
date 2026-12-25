/**
 * Kratka poruka na dnu (toast) nosi TON. Prije je svaka imala zelenu tocku, pa je "nije uspjelo"
 * stajalo uz znak uspjeha.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { showToast, type ToastTone } from '../src/ui/toast';

const KORIJEN = path.resolve(__dirname, '..');
const citaj = (p: string) => fs.readFileSync(path.join(KORIJEN, p), 'utf8').replace(/\r/g, '');
const izvori = (dir: string): string[] => fs.readdirSync(path.join(KORIJEN, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? izvori(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

const TONOVI = ['info', 'ok', 'warn', 'error'];
/** Rijeci neuspjeha: poruka s njima ne smije izgledati ni kao uspjeh ni kao obicna obavijest. */
const NEUSPJEH = /nije uspj|grešk|ne mogu|nije moguć|nije dostupn|se nije učital|nisu učitan|nije poslan|nije konfiguriran|nije pronađen|ne podržava/i;

/** Sav tekst koji izraz moze dati: literali, predlosci i imenovane konstante iz src. */
function tekst(n: ts.Node, konstante: Map<string, string>): string {
  if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) return n.text;
  if (ts.isIdentifier(n)) return konstante.get(n.text) ?? '';
  const djeca: string[] = [];
  n.forEachChild((d) => { djeca.push(tekst(d, konstante)); });
  return djeca.join(' ');
}

const parsiraj = (ime: string, izvor: string) => ts.createSourceFile(ime, izvor, ts.ScriptTarget.Latest, true);

function skupiKonstante(datoteke: Array<[string, string]>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [ime, izvor] of datoteke) {
    const hodaj = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && /^[A-Z_]+$/.test(n.name.text) && n.initializer) {
        out.set(n.name.text, tekst(n.initializer, out));
      }
      n.forEachChild(hodaj);
    };
    hodaj(parsiraj(ime, izvor));
  }
  return out;
}

/** Problemi poziva `toast(...)` i `*.toast(...)`; prazan popis je cisto. */
function problemiPoziva(datoteke: Array<[string, string]>): { pozivi: number; problemi: string[] } {
  const konstante = skupiKonstante(datoteke);
  const problemi: string[] = [];
  let pozivi = 0;
  for (const [ime, izvor] of datoteke) {
    const sf = parsiraj(ime, izvor);
    const hodaj = (n: ts.Node): void => {
      if (ts.isCallExpression(n)) {
        const f = n.expression;
        const naziv = ts.isIdentifier(f) ? f.text : ts.isPropertyAccessExpression(f) ? f.name.text : '';
        if (naziv === 'toast') {
          pozivi += 1;
          const [poruka, ton] = n.arguments;
          const gdje = `${ime}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
          const vrijednost = ton && ts.isStringLiteral(ton) ? ton.text : '';
          if (!TONOVI.includes(vrijednost)) problemi.push(`${gdje} nema ton`);
          else if (NEUSPJEH.test(tekst(poruka, konstante)) && vrijednost !== 'error' && vrijednost !== 'warn') {
            problemi.push(`${gdje} neuspjeh s tonom ${vrijednost}`);
          }
        }
      }
      n.forEachChild(hodaj);
    };
    hodaj(sf);
  }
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
