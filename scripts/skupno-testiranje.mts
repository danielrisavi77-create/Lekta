/**
 * Skupno testiranje stvarnih radova: analiza i zadani popravak svakog .docx i .pdf iz direktorija ili zipa.
 *
 *   npm run skupno-testiranje -- --ulaz <direktorij|rad.docx|rad.pdf|radovi.zip> --izlaz <direktorij izvan repozitorija>
 *     --profil <id profila> [--vrsta graduate] [--istek 300] [--paralelno 2]
 *
 * U izlazu nastaju `izvjestaj.json` i `izvjestaj.md` (samo oznake, identiteti provjera i brojevi) te
 * `privatno/mapa.json` (oznaka -> datoteka i puni tekst gresaka), koja se ne dijeli. Popravljeni radovi se
 * ne spremaju. Radi lokalno i bez mreze; svaki rad ide u zaseban proces s vremenskim ogranicenjem.
 *
 * Izlazni kod: 0 cisto, 1 barem jedan rad s greskom ili padom, 2 kriva uporaba, 3 nedopusten izlaz.
 * Profil katedre (Pravni fakultet) se ne primjenjuje; mjeri se profil studija.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readZip } from '../src/repair/zip-codec';
import { izvjestajMd, oznakaRada, razlogOdbijanjaIzlaza, zbirno } from './skupno-testiranje-core.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VITE_NODE = join(ROOT, 'node_modules', 'vite-node', 'dist', 'cli.mjs');
const RADNIK = join(ROOT, 'scripts', 'skupno-testiranje-radnik.mts');
const MB = 1024 * 1024;
/** Zip radova smije biti znatno veci od jednog .docx-a, za koji vrijede zadane granice `readZip`. */
const GRANICE_ZIPA = { maxEntries: 5000, maxTotalDecompressed: 1024 * MB };

function odustani(kod: number, poruka: string): never {
  console.error(poruka);
  process.exit(kod);
}

const OPCIJE = ['ulaz', 'izlaz', 'profil', 'vrsta', 'istek', 'paralelno'];
const zadano = new Map<string, string>();
const argumenti = process.argv.slice(2).filter((a) => a !== '--');
for (let i = 0; i < argumenti.length; i += 2) {
  const ime = argumenti[i].replace(/^--/, '');
  if (!argumenti[i].startsWith('--') || !OPCIJE.includes(ime) || argumenti[i + 1] === undefined) odustani(2, `Neispravan argument: ${argumenti[i]}. Dopušteno: ${OPCIJE.map((o) => `--${o} <vrijednost>`).join(' ')}`);
  zadano.set(ime, argumenti[i + 1]);
}
const trazi = (ime: string): string => zadano.get(ime) ?? odustani(2, `Nedostaje --${ime}. Obavezno: --ulaz, --izlaz, --profil.`);
const pozitivan = (ime: string, inace: number): number => {
  const n = Number(zadano.get(ime) ?? inace);
  return Number.isFinite(n) && n > 0 ? n : odustani(2, `--${ime} mora biti pozitivan broj.`);
};

const ulaz = resolve(trazi('ulaz'));
const izlaz = resolve(trazi('izlaz'));
const profil = trazi('profil');
const istekMs = pozitivan('istek', 300) * 1000;
const paralelno = Math.max(1, Math.floor(pozitivan('paralelno', 2)));
if (!existsSync(ulaz)) odustani(2, `Ulaz ne postoji: ${ulaz}`);

const odbijeno = razlogOdbijanjaIzlaza({ izlaz, ulaz, korijen: ROOT });
if (odbijeno) odustani(3, `ODBIJENO (${odbijeno}): --izlaz mora biti izvan repozitorija, svakog git stabla i ulaza.\n  ${izlaz}`);

interface ProfilIndeks { id: string; unitId: string; workTypes: string[]; profileLabel: string }
const profili = JSON.parse(readFileSync(join(ROOT, 'data', 'profiles', 'verified-profiles-index.json'), 'utf8')) as ProfilIndeks[];
const definicija = profili.find((p) => p.id === profil);
if (!definicija) {
  const slicni = profili.filter((p) => p.unitId === profil || p.id.includes(profil));
  odustani(2, `Nepoznat profil "${profil}".${slicni.length ? ` Mogući:\n${slicni.map((p) => `  ${p.id} (${p.workTypes.join(', ')})`).join('\n')}` : ' Zadaj oznaku fakulteta (npr. fpzg) za popis njegovih profila.'}`);
}
const vrsta = zadano.get('vrsta') ?? definicija.workTypes[0];
if (!definicija.workTypes.includes(vrsta)) odustani(2, `Profil ${profil} ne pokriva vrstu "${vrsta}"; dopušteno: ${definicija.workTypes.join(', ')}.`);

type Red = Record<string, unknown> & { id: string; izvor: string; greska?: string };
interface Rad { ime: string; bajtovi: () => Uint8Array | Promise<Uint8Array>; vrstaDatoteke: 'docx' | 'pdf' | 'zip'; greska?: string }

// Wordove zakljucane i skrivene datoteke; `./` i `../` u imenu iz zipa nisu skrivena datoteka.
const PRESKOCI = /(?:^|[\\/])(?:~\$|\.(?!\.?[\\/])|__MACOSX(?:[\\/]|$))/;
const vrstaDatoteke = (ime: string): Rad['vrstaDatoteke'] | null => (/\.(docx|pdf|zip)$/i.exec(ime)?.[1].toLowerCase() as Rad['vrstaDatoteke'] | undefined) ?? null;

const privremeno = mkdtempSync(join(tmpdir(), 'lekta-skupno-'));
process.on('exit', () => rmSync(privremeno, { recursive: true, force: true }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(130));

/** Popis radova; zip se raspakira u privremeni direktorij pod rednim brojem, pa ime iz zipa ne odreduje putanju. */
async function popisi(): Promise<Rad[]> {
  const datoteke = statSync(ulaz).isDirectory()
    ? (readdirSync(ulaz, { recursive: true }) as string[]).filter((f) => !PRESKOCI.test(f) && vrstaDatoteke(f) && statSync(join(ulaz, f)).isFile()).sort().map((f) => join(ulaz, f))
    : [ulaz];
  const out: Rad[] = [];
  let redni = 0;
  for (const putanja of datoteke) {
    const ime = relative(dirname(ulaz), putanja);
    const vrstaD = vrstaDatoteke(putanja);
    if (!vrstaD) odustani(2, 'Ulaz mora biti direktorij, .docx, .pdf ili .zip.');
    if (vrstaD !== 'zip') { out.push({ ime, bajtovi: () => readFileSync(putanja), vrstaDatoteke: vrstaD }); continue; }
    try {
      for (const clan of await readZip(new Uint8Array(readFileSync(putanja)), GRANICE_ZIPA)) {
        const vrstaC = vrstaDatoteke(clan.name);
        if (PRESKOCI.test(clan.name) || !vrstaC || vrstaC === 'zip') continue;
        const kopija = join(privremeno, `zip-${redni++}`);
        writeFileSync(kopija, clan.data, { mode: 0o600 });
        out.push({ ime: `${ime}!${clan.name}`, bajtovi: () => readFileSync(kopija), vrstaDatoteke: vrstaC });
      }
    } catch (e) {
      out.push({ ime, bajtovi: () => readFileSync(putanja), vrstaDatoteke: 'zip', greska: String((e as Error).message) });
    }
  }
  return out;
}

/** Jedan rad u vlastitom procesu. Ishod je red izvjestaja i, za gresku, opis koji ostaje u privatnoj mapi. */
function pokreni(id: string, rad: Rad, bajtovi: Uint8Array): Promise<{ red?: Record<string, unknown>; greska?: string; detalj?: string }> {
  const dir = mkdtempSync(join(privremeno, 'rad-'));
  const putanja = join(dir, 'ulaz');
  const ishod = join(dir, 'ishod.json');
  const zadatak = join(dir, 'zadatak.json');
  writeFileSync(putanja, bajtovi, { mode: 0o600 });
  writeFileSync(zadatak, JSON.stringify({ putanja, vrstaDatoteke: rad.vrstaDatoteke, id, profil, vrsta, izlaz: ishod }));
  return new Promise((gotovo) => {
    const proces = spawn(process.execPath, ['--max-old-space-size=4096', VITE_NODE, RADNIK, zadatak], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] });
    let istekao = false;
    let stderr = '';
    proces.stderr.on('data', (d: Buffer) => { stderr = (stderr + d.toString()).slice(-4000); });
    const sat = setTimeout(() => { istekao = true; proces.kill('SIGKILL'); }, istekMs);
    const zavrsi = (rezultat: { red?: Record<string, unknown>; greska?: string; detalj?: string }) => {
      clearTimeout(sat);
      rmSync(dir, { recursive: true, force: true });
      gotovo(rezultat);
    };
    proces.on('error', (e) => zavrsi({ greska: 'pad-procesa', detalj: e.message }));
    proces.on('close', (kod, signal) => {
      if (istekao) return zavrsi({ greska: 'istek-vremena', detalj: `prekinuto nakon ${istekMs / 1000} s` });
      try {
        zavrsi(JSON.parse(readFileSync(ishod, 'utf8')));
      } catch {
        zavrsi({ greska: 'pad-procesa', detalj: `izlazni kod ${kod}, signal ${signal}\n${stderr}` });
      }
    });
  });
}

const radovi = await popisi();
if (!radovi.length) odustani(2, `Nema .docx ni .pdf radova u: ${ulaz}`);

const privatno = join(izlaz, 'privatno');
const mapaPutanja = join(privatno, 'mapa.json');
mkdirSync(privatno, { recursive: true, mode: 0o700 });
// Ista sol u istom izlazu daje iste oznake, pa se dva pokretanja mogu usporediti.
let sol = randomBytes(32).toString('hex');
if (existsSync(mapaPutanja)) sol = (JSON.parse(readFileSync(mapaPutanja, 'utf8')) as { sol?: string }).sol ?? sol;

const mapa: Record<string, { datoteke: string[]; detaljGreske?: string }> = {};
const redovi: Red[] = [];
const spremiMapu = () => {
  writeFileSync(mapaPutanja, JSON.stringify({ napomena: 'PRIVATNO: povezuje oznake s datotekama. Ne dijeliti.', sol, radovi: mapa }, null, 2) + '\n', { mode: 0o600 });
  chmodSync(mapaPutanja, 0o600);
};

let sljedeci = 0;
await Promise.all(Array.from({ length: Math.min(paralelno, radovi.length) }, async () => {
  while (sljedeci < radovi.length) {
    const redni = sljedeci++;
    const rad = radovi[redni];
    let id = `rad-necitljiv-${redni + 1}`;
    let rezultat: Awaited<ReturnType<typeof pokreni>>;
    try {
      const bajtovi = await rad.bajtovi();
      id = oznakaRada(bajtovi, sol);
      if (mapa[id]) { mapa[id].datoteke.push(rad.ime); continue; } // ista datoteka pod drugim imenom
      mapa[id] = { datoteke: [rad.ime] };
      rezultat = rad.greska ? { greska: 'neispravan-zip', detalj: rad.greska } : await pokreni(id, rad, bajtovi);
    } catch (e) {
      mapa[id] ??= { datoteke: [rad.ime] };
      rezultat = { greska: 'citanje-datoteke', detalj: String((e as Error).message) };
    }
    if (rezultat.greska) mapa[id].detaljGreske = rezultat.detalj;
    redovi.push(rezultat.red ? { ...rezultat.red, id, izvor: String(rezultat.red.izvor) } : { id, izvor: rad.vrstaDatoteke, greska: rezultat.greska ?? 'pad-procesa' });
    spremiMapu();
    console.log(`[${redovi.length}/${radovi.length}] ${id}: ${rezultat.greska ? `GREŠKA ${rezultat.greska}` : 'obrađeno'}`);
  }
}));

redovi.sort((a, b) => a.id.localeCompare(b.id));
spremiMapu();
const zbroj = zbirno(redovi);
writeFileSync(join(izlaz, 'izvjestaj.json'), JSON.stringify({ shema: 1, profil, vrsta, zbroj, radovi: redovi }, null, 2) + '\n');
writeFileSync(join(izlaz, 'izvjestaj.md'), izvjestajMd({ profil, vrsta, redovi, zbroj }));

console.log(`\nRadova: ${zbroj.radova} (jedinstvenih datoteka; ulaznih: ${radovi.length}), s padom: ${zbroj.sPadom}, s greškom: ${zbroj.sGreskom}`);
console.log(`Izvještaj: ${join(izlaz, 'izvjestaj.md')}\nPrivatna mapa imena (ne dijeliti): ${join('privatno', basename(mapaPutanja))}`);
if (zbroj.sPadom || zbroj.sGreskom) process.exitCode = 1;
