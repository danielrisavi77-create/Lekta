/**
 * Prijepis skeniranih dokumenata jedne zemlje, bez covjeka (nalog vlasnika 27. 12. 2026.).
 *
 *   npx vite-node scripts/svijet/prijepis.mts ba        (poslije snimke.mts, prije profili.mts; bez mreze)
 *
 * Dva neovisna citanja moraju se sloziti: citat koji je agent procitao sa slike i strojni OCR iste
 * stranice, s istim brojkama. Tek tada registar dobiva `ocrTranscript` i citat se boduje. Kad se ne
 * sloze, dokument ostaje bez prijepisa i ispise se, pa pravilo ostaje nacrt.
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { nadiCitat, putPrijepisa, sha256, snimka, stranicePrijepisa, ucitajPotvrdu, uskladi, type Izvor } from './izvori.mts';

const pokreni = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const zemlja = (process.argv[2] ?? '').toLowerCase();
/** Jezici OCR-a po pismu i jeziku dokumenata zemlje; prvi je najcesci. */
const JEZICI: Record<string, string[]> = { ba: ['bos+hrv+srp_latn', 'srp+eng'], rs: ['srp+eng', 'srp_latn'], me: ['srp_latn', 'srp+eng'], si: ['slv'], mk: ['mkd+eng'], in: ['eng'], jp: ['jpn+eng'], pt: ['por+eng'], de: ['deu+eng'], at: ['deu+eng'], ch: ['deu+fra+eng', 'ita+eng'], fr: ['fra+eng'], es: ['spa+eng'], it: ['ita+eng'] };
if (!JEZICI[zemlja]) throw new Error(`koristenje: vite-node scripts/svijet/prijepis.mts <${Object.keys(JEZICI).join('|')}>`);

const { potvrda } = ucitajPotvrdu(ROOT, zemlja);
const registarPut = join(ROOT, 'data/sources/source-registry.json');
const registar = JSON.parse(readFileSync(registarPut, 'utf8')) as Izvor[];
const ocr = new Map<string, Promise<string>>();

/** OCR cijelog dokumenta; isti dokument i jezik citaju se jednom. */
function procitaj(izvor: Izvor, jezik: string, dpi: number): Promise<string> {
  const kljuc = `${izvor.id}|${jezik}|${dpi}`;
  if (!ocr.has(kljuc)) ocr.set(kljuc, (async () => {
    const mapa = mkdtempSync(join(tmpdir(), 'prijepis-'));
    try {
      const izlaz = join(mapa, 'ocr.txt');
      await pokreni(process.env.PYTHON ?? 'python3', [join(ROOT, 'scripts/ocr_pdf.py'), join(ROOT, izvor.snapshotPath), izlaz, '--lang', jezik, '--dpi', String(dpi)], { env: { ...process.env, OMP_THREAD_LIMIT: '1' }, maxBuffer: 1 << 26 });
      return readFileSync(izlaz, 'utf8').replace(/\r\n/g, '\n');
    } finally { rmSync(mapa, { recursive: true, force: true }); }
  })());
  return ocr.get(kljuc)!;
}

// Cita se samo dokument kojem fali dokaz, pa drugi prolaz ne radi nista. Takav se uskladjuje sa svim svojim
// citatima, i vec potvrdenima: prijepis se pise ispocetka i inace bi ih izgubio.
const zapisi = await Promise.all(potvrda.zapisi.map(async (z) => ({
  citati: Object.values(z.pravila).flatMap((p) => [p.citat, ...Object.values(p.citatPoVrsti ?? {})]),
  izvori: await Promise.all(registar.filter((s) => z.dokumenti.includes(s.url)).map(async (s) => ({ s, tekst: (await snimka(ROOT, s)).dijelovi }))),
})));
const trazi = new Map<Izvor, Set<string>>();
for (const z of zapisi) if (z.citati.some((c) => !z.izvori.some((i) => nadiCitat(i.tekst, c)))) {
  for (const { s } of z.izvori) if (/\.pdf$/i.test(s.snapshotPath)) trazi.set(s, new Set());
}
for (const z of zapisi) for (const { s } of z.izvori) for (const c of z.citati) {
  if (trazi.has(s) && !z.izvori.some((i) => i.s !== s && nadiCitat(i.tekst, c))) trazi.get(s)!.add(c);
}
const poslovi = [...trazi].map(([izvor, citati]) => ({ izvor, citati: [...citati] }));

const danas = new Date().toISOString().slice(0, 10);
const slozeno = new Set<string>();
const nesloga: { id: string; citat: string }[] = [];
let potvrdeno = 0;
async function obradi({ izvor, citati }: (typeof poslovi)[number]): Promise<void> {
  const bytes = new Uint8Array(readFileSync(join(ROOT, izvor.snapshotPath)));
  const fale = citati;
  const citanja: { stranice: string[]; slozeni: string[] }[] = [];
  for (const [jezik, dpi] of JEZICI[zemlja].flatMap((j) => [[j, 300], [j, 400]] as const)) {
    let stranice = stranicePrijepisa(await procitaj(izvor, jezik, dpi));
    const slozeni: string[] = [];
    // Dulji citat prvi: kraci je cesto njegov dio, pa ga zatekne vec uskladenog.
    for (const c of [...fale].sort((a, b) => b.length - a.length)) {
      if (nadiCitat(stranice, c)) { slozeni.push(c); continue; }
      const i = stranice.findIndex((s) => uskladi(s, c));
      if (i < 0) continue;
      stranice = stranice.map((s, k) => (k === i ? uskladi(s, c)! : s));
      slozeni.push(c);
    }
    citanja.push({ stranice, slozeni });
    if (slozeni.length === fale.length) break;
  }
  const najbolji = citanja.reduce((a, b) => (b.slozeni.length > a.slozeni.length ? b : a));
  // Citat koji je procitalo tek neko drugo citanje donosi svoju stranicu, ako time ne obara nijedan vec slozen citat.
  for (const c of fale) if (!najbolji.slozeni.includes(c)) for (const drugo of citanja) {
    const i = drugo.slozeni.includes(c) ? nadiCitat(drugo.stranice, c) - 1 : -1;
    if (i < 0) continue;
    const spojeno = najbolji.stranice.map((s, k) => (k === i ? drugo.stranice[i] : s));
    if (![...najbolji.slozeni, c].every((x) => nadiCitat(spojeno, x))) continue;
    najbolji.stranice = spojeno;
    najbolji.slozeni.push(c);
    break;
  }
  for (const c of fale) if (!najbolji.slozeni.includes(c)) nesloga.push({ id: izvor.id, citat: c });
  for (const c of najbolji.slozeni) slozeno.add(c);
  if (!najbolji.slozeni.length) return;
  const tijelo = najbolji.stranice.map((s, i) => `===== PAGE ${i + 1}/${najbolji.stranice.length} =====\n${s}`).join('');
  const textHash = sha256(tijelo);
  writeFileSync(join(ROOT, putPrijepisa(izvor.snapshotPath)), `# snapshotHash: ${sha256(bytes)}\n# ocrTextHash: ${textHash}\n${tijelo}`);
  izvor.ocrTranscript = { textHash, verifiedBy: 'OCR i agent, dva neovisna citanja (nalog vlasnika 2026-12-27)', verifiedAt: danas };
  potvrdeno += 1;
}

const red = [...poslovi];
await Promise.all(Array.from({ length: Math.max(1, cpus().length - 1) }, async () => { for (let p = red.shift(); p; p = red.shift()) await obradi(p); }));
if (potvrdeno) {
  // OCR traje, pa se registar cita ponovno: drugi posao ga je u medjuvremenu mogao dopuniti.
  const svjez = JSON.parse(readFileSync(registarPut, 'utf8')) as Izvor[];
  for (const s of svjez) { const p = poslovi.find((x) => x.izvor.id === s.id)?.izvor.ocrTranscript; if (p) s.ocrTranscript = p; }
  writeFileSync(registarPut, `${JSON.stringify(svjez, null, 2)}\n`);
}
const ostaje = nesloga.filter((n) => !slozeno.has(n.citat));
console.log(`prijepis ${zemlja}: potvrdeno dokumenata ${potvrdeno}, nesloga ${ostaje.length}`);
for (const n of ostaje) console.log(`  - ${n.id}: OCR i citanje slike se ne slazu: ${n.citat.slice(0, 140)}`);
