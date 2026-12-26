// Sjeme za crawler iz registra ROR (https://ror.org, CC0): node sjeme.mjs <po-drzavi|sve> <izlaz.jsonl> [HR,SI,...]
// Izbor je isti pri svakom pokretanju: redoslijed odredjuje sazetak ROR oznake.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const JEZIK = { HR: 'hr', SI: 'sl', DE: 'de', AT: 'de', FR: 'fr', ES: 'es', MX: 'es', PT: 'pt', BR: 'pt', IT: 'it', PL: 'pl', CZ: 'cs', TR: 'tr', UA: 'uk', ID: 'id', JP: 'ja', CN: 'zh', US: 'en', GB: 'en', IN: 'en', BA: 'bs', RS: 'sr', ME: 'cnr', HU: 'hu', MK: 'mk' };
const VISOKO = /universi|univerz|uniwersy|sveučili|veleučili|visoka|visoko|vysok|hochschule|akadem|academ|politechni|polytechni|politecnic|politekni|politécnic|institut|sekolah tinggi|fakult|facult|főiskola|egyetem|teológi|višja|business school|college|école|escuela superior|faculdade|centro universit|üniversite|університет|інститут|академі|大学|学院/i;
const [, , koliko = '25', izlaz, popis] = process.argv;
if (!izlaz) throw new Error('node sjeme.mjs <po-drzavi|sve> <izlaz.jsonl> [drzave]');

// Listanje ROR-a ponavlja i preskace zapise (HR: 54 od 61), pa se svaka drzava dijeli po pocetku oznake dok odgovor ne stane na jednu stranicu.
const ZNAKOVI = [...'0123456789abcdefghjkmnpqrstvwxyz'];

async function upit(drzava, pocetak) {
  const uvjet = encodeURIComponent(`id:https\\:\\/\\/ror.org\\/${pocetak}*`);
  const adresa = `https://api.ror.org/v2/organizations?filter=types:education,status:active,country.country_code:${drzava}&query.advanced=${uvjet}`;
  for (let pokusaj = 0; ; pokusaj += 1) {
    const r = await fetch(adresa).catch(() => null);
    if (r?.ok) return r.json();
    if (pokusaj === 9) throw new Error(`ROR ${drzava} ${pocetak}: ${r?.status ?? 'mreza'}`);
    await new Promise((ok) => setTimeout(ok, Math.min(60_000, 2000 * 2 ** pokusaj)));
  }
}

async function ustanove(drzava) {
  const nadjeno = new Map();
  const red = ['0'];
  let ukupno = 0;
  while (red.length) {
    await Promise.all(red.splice(0, 6).map(async (pocetak) => {
      const o = await upit(drzava, pocetak);
      if (pocetak === '0') ukupno = o.number_of_results;
      if (o.number_of_results > o.items.length) red.push(...ZNAKOVI.map((z) => pocetak + z));
      else for (const x of o.items) nadjeno.set(x.id, x);
    }));
  }
  if (nadjeno.size !== ukupno) throw new Error(`ROR ${drzava}: ${nadjeno.size} od ${ukupno} ustanova`);
  return [...nadjeno.values()];
}

const izMape = (put) => new URL(`../../${put}`, import.meta.url);
const host = (url) => new URL(url).hostname.replace(/^www\./, '');

/** Fakulteti kad ih popis poznaje: na njihovom webu, ne na sveucilisnom, stoje upute. */
function fakulteti(drzava) {
  if (drzava === 'HR') {
    const { faculties } = JSON.parse(readFileSync(izMape('data/source-watch/faculty-pages.json'), 'utf8'));
    return Object.entries(faculties).filter(([, f]) => f.homepage).map(([id, f]) => ({ id, jezik: 'hr', url: f.homepage }));
  }
  const put = izMape(`discovery/svijet/ustanove/${drzava.toLowerCase()}.json`);
  if (!existsSync(put)) return [];
  return JSON.parse(readFileSync(put, 'utf8')).ustanove.flatMap((u) => u.sastavnice.filter((s) => s.web).map((s) => ({ id: s.id, jezik: u.jezici.join(','), url: s.web })));
}

const redci = [];
for (const drzava of popis ? popis.split(',') : Object.keys(JEZIK)) {
  const sve = await ustanove(drzava);
  const popisani = koliko === 'sve' ? fakulteti(drzava) : [];
  const vidjeno = new Set(popisani.map((x) => host(x.url)));
  const dobre = sve
    .map((x) => ({ id: x.id.split('/').pop(), url: x.links.find((l) => l.type === 'website')?.value, ime: x.names.map((n) => n.value).join(' | ') }))
    .filter((x) => x.url && VISOKO.test(x.ime))
    .map((x) => ({ ...x, red: createHash('sha256').update(x.id).digest('hex') }))
    .sort((a, b) => (a.red < b.red ? -1 : 1))
    .filter((x) => { const h = host(x.url); return !vidjeno.has(h) && vidjeno.add(h); });
  const uzeto = koliko === 'sve' ? dobre : dobre.slice(0, Number(koliko));
  console.log(`${drzava}: ${popisani.length} fakulteta iz popisa, ${sve.length} ustanova u ROR-u, ${dobre.length} visokih ucilista s webom, uzeto ${uzeto.length}`);
  redci.push(...popisani.map((x) => JSON.stringify({ id: x.id, drzava, jezik: x.jezik, url: x.url })));
  redci.push(...uzeto.map((x) => JSON.stringify({ id: x.id, drzava, jezik: JEZIK[drzava] ?? 'en', url: x.url })));
}
writeFileSync(izlaz, `${redci.join('\n')}\n`);
