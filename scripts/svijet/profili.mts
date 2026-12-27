/**
 * "Lekta Pravilnik" za jednu zemlju: katalog i profili iz potvrde pravila.
 *
 *   npx vite-node scripts/svijet/snimke.mts ba     (jednom, mreza: snimke izvora)
 *   npx vite-node scripts/svijet/profili.mts ba    (bez mreze, ponovljiv)
 *   node scripts/regen-all.mjs --fast
 *
 * Ulaz: discovery/svijet/{ustanove,potvrda}/<zemlja>.json i registrirane snimke. Izlaz mijenja samo
 * zapise te zemlje; hrvatski profili i njihov poredak ostaju bajt po bajt isti.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mjesto, nadiCitat, pokrivaVrstu, snimka, ucitajPotvrdu, type Izvor, type Zapis } from './izvori.mts';
import { dopuniDnevnik, slozi, zamijeni, type Dokaz, type Ustanova, type Zemlja } from './profili-core.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const zemlja = (process.argv[2] ?? '').toLowerCase();
if (!/^[a-z]{2}$/.test(zemlja) || zemlja === 'hr') throw new Error('koristenje: vite-node scripts/svijet/profili.mts <zemlja, npr. ba>');

const put = (rel: string): string => join(ROOT, rel);
const citaj = <T,>(rel: string, inace?: T): T => (inace !== undefined && !existsSync(put(rel)) ? inace : JSON.parse(readFileSync(put(rel), 'utf8')) as T);
let promijenjeno = 0;
function pisi(rel: string, podaci: unknown): void {
  const tekst = `${JSON.stringify(podaci, null, 2)}\n`;
  if (existsSync(put(rel)) && readFileSync(put(rel), 'utf8').replace(/\r\n/g, '\n') === tekst) return;
  mkdirSync(dirname(put(rel)), { recursive: true });
  writeFileSync(put(rel), tekst);
  promijenjeno += 1;
  console.log(`  zapisano ${rel}`);
}

const { potvrda, zastarjeli } = ucitajPotvrdu(ROOT, zemlja);
const ustanove = citaj<{ ustanove: Ustanova[] }>(`discovery/svijet/ustanove/${zemlja}.json`).ustanove;
const opis = citaj<Zemlja[]>('discovery/svijet/zemlje.json').find((z) => z.kod === zemlja.toUpperCase());
if (!opis) throw new Error(`zemlja ${zemlja} nije u discovery/svijet/zemlje.json`);
const registar = citaj<Izvor[]>('data/sources/source-registry.json');

const dokazi = new Map<string, Dokaz>();
const kljuc = (z: Zapis, dim: string, vrsta: string): string => `${potvrda.zapisi.indexOf(z)}|${dim}|${vrsta}`;
for (const z of potvrda.zapisi) {
  for (const url of z.dokumenti) {
    const izvor = registar.find((s) => s.url === url && s.snapshotPath && s.snapshotHash);
    if (!izvor || !existsSync(put(izvor.snapshotPath))) continue;
    const s = await snimka(ROOT, izvor);
    if (s.hash !== izvor.snapshotHash) throw new Error(`snimka ${izvor.id} ne odgovara sha256 iz registra`);
    for (const vrsta of z.vrste.filter((v) => pokrivaVrstu(v, url, s.dijelovi, zemlja))) {
      for (const [dim, p] of Object.entries(z.pravila)) {
        if (dokazi.has(kljuc(z, dim, vrsta)) || !s.vrsta) continue;
        const broj = nadiCitat(s.dijelovi, p.citatPoVrsti?.[vrsta] ?? p.citat);
        if (broj) dokazi.set(kljuc(z, dim, vrsta), { izvor, mjesto: mjesto(s.vrsta, broj) });
      }
    }
  }
}

const nazivi = citaj<Record<string, string>>('discovery/svijet/sluzbeni/nazivi.json', {});
const out = slozi({ zemlja: opis, ustanove, potvrda, nazivi, dokaz: (z, dim, vrsta) => dokazi.get(kljuc(z, dim, vrsta)) ?? null });
const prefiks = `${zemlja}-`;
const nase = (x: { id: string }): boolean => x.id.startsWith(prefiks);

pisi('data/catalog/svijet-catalog.json', zamijeni(citaj<{ id: string; country: string }[]>('data/catalog/svijet-catalog.json', []), out.katalog as never[], (x) => x.country === opis.kod));
pisi('data/profiles/verified-profiles.json', zamijeni(citaj<{ id: string }[]>('data/profiles/verified-profiles.json'), out.profili as never[], nase));
pisi('data/profiles/svijet-departments.json', zamijeni(citaj<{ id: string }[]>('data/profiles/svijet-departments.json', []), out.odjeli as never[], nase));
pisi(`data/profiles/svijet-${zemlja}/drafts/svijet-${zemlja}.json`, {
  generatedAt: potvrda.provjereno,
  source: `discovery/svijet/potvrda/${zemlja}.json`,
  note: 'Generirano: scripts/svijet/profili.mts. Ne uredjuje se rucno.',
  profiles: out.nacrti,
});
pisi('data/verification/ledger.json', dopuniDnevnik(citaj('data/verification/ledger.json'), out.nacrti, prefiks, potvrda.provjereno));

// `data/manifest.json` nosi broj zapisa registara; test usporeduje oboje.
const duljine: Record<string, string> = { VERIFIED_PROFILE_REGISTRY: 'data/profiles/verified-profiles.json', SOURCE_REGISTRY: 'data/sources/source-registry.json', VERIFICATION_LEDGER: 'data/verification/ledger.json' };
const broj = (rel: string): number => citaj<unknown[]>(rel).length;
// Celija pokrivenosti ima svaki profil, katedra i odsjek; sam artefakt pece tek regen-all.
const celija = broj('data/profiles/verified-profiles.json') + broj('data/profiles/legal-departments.json') + broj('data/profiles/svijet-departments.json');
pisi('data/manifest.json', citaj<{ name: string; entries: number }[]>('data/manifest.json')
  .map((m) => (duljine[m.name] ? { ...m, entries: broj(duljine[m.name]) } : m.name === 'SCORED_COVERAGE' ? { ...m, entries: celija } : m)));

const unosi = Object.values(out.nacrti).flat();
const koliko = (s: string): number => unosi.filter((e) => e.status === s).length;
console.log(`${opis.naziv}: ${out.katalog.length} ustanova, ${out.katalog.flatMap((k) => k.units).length} jedinica, ${out.profili.length} profila, ${out.odjeli.length} predmeta/odsjeka`);
console.log(`pravila: verified ${koliko('verified')}, advisory ${koliko('advisory')}, draft ${koliko('draft')}; promijenjeno datoteka: ${promijenjeno}`);
for (const n of [...out.napomene, ...zastarjeli.map((i) => `zastario ispravak: ${i.id}/${i.pravilo}`)]) console.log(`  - ${n}`);
