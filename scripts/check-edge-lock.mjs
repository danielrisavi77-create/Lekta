// scripts/check-edge-lock.mjs
//
// Zakljucava i PROVJERAVA tranzitivni graf Edge funkcija.
//
// ZASTO POSTOJI. Svih 25 funkcija uvozi `https://esm.sh/@supabase/supabase-js@2.110.2`, i taj je
// ULAZNI modul bio zakljucan otiskom u `deno.lock`. Ono sto esm.sh dalje posluzuje nije bilo:
// `deno.lock` je imao TOCNO JEDAN `remote` unos i nula npm paketa, dok stvarni graf ima 11 modula
// (cijelo stablo supabase klijenta plus `iceberg-js` i `tslib`). Tih deset nitko nije provjeravao.
//
// ZASTO NIJE DOVOLJNO SAMO POPUNITI LOCK. `scripts/check-edge.mjs` svakom pozivu Dena predaje
// `--no-lock`, dakle lockfile ondje ne sudjeluje. Izmjereno je i da `deno check --frozen` NE
// provjerava otiske izvodjenja: s namjerno pokvarenim otiskom vraca 0 i uz praznu predmemoriju.
// Provjeru radi tek `deno install --entrypoint --frozen --lock`, koji na istom podmetnutom otisku
// vraca 10 uz "Integrity check failed for remote specifier".
//
// ZASEBAN LOCK, ne korijenski. Korijenski `deno.lock` nosi i `workspace.packageJson` odjeljak
// (npm ovisnosti projekta). Kad se nad njim pozove `--frozen` bez tog konteksta, Deno javi
// "lockfile is out of date" i pokaze razliku u `workspace` dijelu, dakle gard bi padao na necemu
// sto ne provjerava. Jos gore, `deno install --entrypoint` nad korijenskim lockom taj odjeljak
// OBRISE. Zato Edge graf ima vlastiti lock i dvije stvari se ne sudaraju.
//
// SELFTEST (`--selftest`) je dokaz da gard grize: nad KOPIJOM locka pokvari jedan otisak i tvrdi
// da provjera padne. Bez njega bi ovo bio gard koji nitko nije vidio kako reagira.
//
// NPM GRAF (2026-12-09). Funkcije uvoze `npm:@supabase/supabase-js@x.y.z`, ne esm.sh: esm.sh je za
// isti "immutable" URL (`/tslib@2.8.1/denonext/tslib.mjs`) s razlicitih CDN rubova posluzivao dva
// razlicita builda (otisci c38da5dd... i ebce3cd5...), pa je ovaj gard padao bez ikakve promjene u
// repou. npm tarball je nepromjenjiv i lock nosi njegov sha512 iz registryja.
//
// SVJEZA PREDMEMORIJA. Deno provjerava sha512 npm tarballa samo kad ga PREUZIMA. S toplom
// predmemorijom (u CI-ju je puni `check:edge` korak prije ovoga) podmetnut otisak u locku prolazi s
// izlazom 0; izmjereno 2026-12-09 na Deno 2.9.6. Zato svaka provjera ide u vlastiti prazni DENO_DIR.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { provjeriSPonavljanjem, ocistiPoruku, izvuciOtiske } from './edge-lock-retry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = path.join(ROOT, "supabase", "functions", "deno.lock");
const FUNCTIONS_DIR = path.join(ROOT, 'supabase', 'functions');

const probe = execFileSync('deno', ['--version'], { encoding: 'utf8', stdio: 'pipe' }).trim();
if (!probe.startsWith('deno')) {
  console.error('[edge-lock] FAIL: `deno` nije dostupan u PATH-u.');
  process.exit(1);
}

const entries = fs.readdirSync(FUNCTIONS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => path.join(FUNCTIONS_DIR, d.name, 'index.ts'))
  .filter((p) => fs.existsSync(p));

if (entries.length === 0) {
  console.error('[edge-lock] FAIL: nijedna Edge funkcija nije pronadjena (prazan skup nije prolaz).');
  process.exit(1);
}

function provjeri(lockPath, reload = false) {
  // Prazan DENO_DIR po pozivu: topla predmemorija bi preskocila provjeru npm otiska (vidi zaglavlje).
  const denoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-lock-deno-'));
  try {
    const args = ['install', '--entrypoint', '--frozen', `--lock=${lockPath}`, ...(reload ? ['--reload'] : []), ...entries];
    execFileSync('deno', args, {
      cwd: ROOT, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, DENO_DIR: denoDir },
    });
    return { ok: true, izlaz: 0, poruka: '' };
  } catch (e) {
    return { ok: false, izlaz: e.status ?? -1, poruka: String(e.stderr || e.stdout || e.message) };
  } finally {
    fs.rmSync(denoDir, { recursive: true, force: true });
  }
}

if (process.argv.includes('--selftest')) {
  const kopija = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'edge-lock-')), 'deno.lock');
  const lock = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
  const npmKljucevi = Object.keys(lock.npm ?? {});
  const kljucevi = Object.keys(lock.remote ?? {});
  if (npmKljucevi.length >= 2) {
    lock.npm[npmKljucevi[0]].integrity = 'sha512-' + Buffer.alloc(64).toString('base64');
  } else if (kljucevi.length >= 2) {
    lock.remote[kljucevi[0]] = '0'.repeat(64);
  } else {
    console.error(`[edge-lock] FAIL selftest: lock ima ${npmKljucevi.length} npm i ${kljucevi.length} remote unosa; mutacija nema sto pokvariti.`);
    process.exit(1);
  }
  fs.writeFileSync(kopija, JSON.stringify(lock, null, 2));
  const mutiran = provjeri(kopija);
  if (mutiran.ok) {
    console.error('[edge-lock] FAIL selftest: podmetnut krivi otisak NIJE prijavljen. Gard ne grize.');
    process.exit(1);
  }
  if (!/integrity check failed|checksum did not match/i.test(mutiran.poruka)) {
    console.error('[edge-lock] FAIL selftest: provjera je pala, ali ne zbog otiska:\n' + mutiran.poruka.slice(0, 400));
    process.exit(1);
  }
  console.log(`[edge-lock] selftest OK: podmetnut otisak prijavljen (izlaz ${mutiran.izlaz}).`);
}

// Selftest iznad NAMJERNO nema ponovni pokusaj: pokvaren otisak mora pasti iz prve. Stvarna provjera
// ponavlja SAMO esm.sh integrity gresku (vidi edge-lock-retry.mjs), jer esm.sh za isti URL zna
// posluziti drugu varijantu; prolaz i dalje trazi sadrzaj jednak zakljucanom.
/** Na esm.sh otisku ispisuje sto esm.sh SADA posluzuje za pogodjeni URL; samo dijagnostika, ne mijenja ishod. */
async function dijagnostika(poruka, deno) {
  const { specifier, actual, expected } = izvuciOtiske(poruka);
  if (!specifier.startsWith('https://esm.sh/')) return;
  console.error(`[edge-lock] specifier: ${specifier}\n  actual:   ${actual}\n  expected: ${expected}`);
  try {
    const ua = `Deno/${deno.match(/deno (\S+)/)?.[1] ?? '2'}`;
    const r = await fetch(specifier, { headers: { 'user-agent': ua } });
    const tijelo = Buffer.from(await r.arrayBuffer());
    const sha = createHash('sha256').update(tijelo).digest('hex');
    const zaglavlja = ['cf-ray', 'cf-cache-status', 'age', 'last-modified', 'etag', 'x-esm-id', 'x-esm-path', 'content-length']
      .map((h) => `${h}=${r.headers.get(h) ?? '-'}`).join(' ');
    console.error(`  svjez dohvat (${ua}): status ${r.status}, ${tijelo.length} B, sha256 ${sha} (${sha === expected ? 'jednak zakljucanom' : 'RAZLICIT od zakljucanog'})\n  ${zaglavlja}`);
    console.error(`  pocetak: ${JSON.stringify(tijelo.subarray(0, 200).toString('utf8'))}`);
  } catch (e) {
    console.error(`  svjez dohvat nije uspio: ${e.message}`);
  }
}

const stvarni = provjeriSPonavljanjem((reload) => provjeri(LOCK, reload), { javi: (m) => console.error(m) });
if (!stvarni.ok) {
  console.error('[edge-lock] FAIL: tranzitivni graf se ne slaze s `deno.lock`.');
  // `deno install` ispisuje `Download` redak za svaki modul PRIJE greske, pa je rez na 800 znakova
  // (CI #415, #416) odrezao bas redak sa Specifierom. Downloadi se izbacuju, greska ostaje.
  console.error(ocistiPoruku(stvarni.poruka).slice(0, 1600));
  await dijagnostika(stvarni.poruka, probe);
  console.error('  Ako je promjena namjerna: `deno install --entrypoint supabase/functions/*/index.ts --lock=deno.lock` pa commitaj lock.');
  process.exit(1);
}

const konacni = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
const broj = Object.keys(konacni.remote ?? {}).length + Object.keys(konacni.npm ?? {}).length;
console.log(`[edge-lock] OK: ${entries.length} ulaznih tocaka, ${broj} zakljucanih modula i paketa, otisci se slazu.`);
