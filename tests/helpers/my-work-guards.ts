/**
 * GARDOVI RUTE `/moji-radovi/` (A-01, A-18, revizija 2026-11-29).
 *
 * Mjeri se IZVRSENO, ne tekst izvora: stranica se parsira u DOM (happy-dom), a model prikaza se
 * prevodi (esbuild) i izvrsava, pa se presuda donosi nad onim sto bi korisnik dobio. Funkcija vraca
 * POPIS PROBLEMA; prazan popis je cisto. Poziva je `tests/my-work-route.test.ts` nad stvarnim
 * datotekama, a `tests/gate-mutations-moji-radovi.test.ts` nad mutiranim izvorom u memoriji.
 */
import { transformSync } from 'esbuild';
import { Window } from 'happy-dom';

export interface MyWorkSources {
  /** `moji-radovi/index.html` */
  page: string;
  /** `src/routes/my-work/view-model.ts` */
  viewModel: string;
}

interface SignInPrompt { text: string; href: string; label: string }
export interface MyWorkViewModel {
  localRetentionText(ttlMs: number): string;
  signInPrompt(kind: 'signed-out' | 'expired'): SignInPrompt;
}

const SAT_MS = 3_600_000;
export const IZNIMKA_SLANJA = 'osim kad izričito pokreneš uslugu koja to traži, poput automatskog popravka';

/** Prevodi i izvrsava model prikaza; vrijednosni uvoz bi znacio ovisnost koju gard ne vidi, pa baca. */
export function izvrsiViewModel(source: string): MyWorkViewModel {
  const js = transformSync(source, { loader: 'ts', format: 'cjs' }).code;
  const modul = { exports: {} as Record<string, unknown> };
  const zahtjev = (ime: string): never => { throw new Error(`view-model ne smije imati vrijednosni uvoz (${ime})`); };
  new Function('module', 'exports', 'require', js)(modul, modul.exports, zahtjev);
  return modul.exports as unknown as MyWorkViewModel;
}

export function myWorkProblems(src: MyWorkSources, ttlMs: number): string[] {
  const out: string[] = [];
  const vm = izvrsiViewModel(src.viewModel);

  // A-01: odjavljen i istekao moraju voditi tamo gdje prijava postoji.
  for (const kind of ['signed-out', 'expired'] as const) {
    const href = vm.signInPrompt(kind).href;
    if (href !== '/rad/') out.push(`view-model: prijava (${kind}) vodi na ${href}, ne na /rad/`);
  }
  // Analizator istekloj sesiji pokazuje "Odjava"; obecan gumb "Prijava" bio bi neistina.
  if (vm.signInPrompt('expired').text.includes('gumb Prijava')) out.push('view-model: istekla prijava obecaje gumb Prijava');

  // A-18: rok se izvodi iz konstante; drugi rok mora dati drugi tekst.
  const sati = ttlMs / SAT_MS;
  const stvarni = vm.localRetentionText(ttlMs);
  if (!stvarni.includes(`najdulje ${sati} `) || !vm.localRetentionText(12 * SAT_MS).includes('najdulje 12 sati')) {
    out.push('view-model: rok pohrane nije izveden iz LOCAL_DOCUMENT_TTL_MS');
  }
  if (!stvarni.includes(IZNIMKA_SLANJA)) out.push('view-model: "ne šalju se nikamo" bez iznimke za automatski popravak');

  const win = new Window();
  win.document.write(src.page);
  const doc = win.document;
  // Gumb s `data-auth-entry` veze samo analizator, kojeg ruta ne uvozi: na ovoj stranici je mrtav.
  if (doc.querySelectorAll('[data-auth-entry]').length > 0) out.push('stranica: [data-auth-entry] bez ozicenja (ruta ne uvozi analizator)');
  const opis = doc.getElementById('localRetention');
  if (!opis) out.push('stranica: nema #localRetention');
  else if (opis.textContent !== stvarni) out.push('stranica: staticni opis pohrane razlikuje se od izvedenog iz LOCAL_DOCUMENT_TTL_MS');
  win.close();
  return out;
}
