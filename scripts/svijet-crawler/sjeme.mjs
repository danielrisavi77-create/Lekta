// Sjeme za crawler iz registra ROR (https://ror.org, CC0): node sjeme.mjs <po-drzavi|sve> <izlaz.jsonl> [HR,SI,...]
// Izbor je isti pri svakom pokretanju: redoslijed odredjuje sazetak ROR oznake.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const JEZIK = { HR: 'hr', SI: 'sl', DE: 'de', AT: 'de', FR: 'fr', ES: 'es', MX: 'es', PT: 'pt', BR: 'pt', IT: 'it', PL: 'pl', CZ: 'cs', TR: 'tr', UA: 'uk', ID: 'id', JP: 'ja', CN: 'zh', US: 'en', GB: 'en', IN: 'en' };
const VISOKO = /universi|univerz|uniwersy|sveučili|veleučili|visoka|visoko|vysok|hochschule|akadem|academ|politechni|polytechni|politecnic|politekni|politécnic|institut|sekolah tinggi|college|école|escuela superior|faculdade|centro universit|üniversite|університет|інститут|академі|大学|学院/i;
const [, , koliko = '25', izlaz, popis] = process.argv;
if (!izlaz) throw new Error('node sjeme.mjs <po-drzavi|sve> <izlaz.jsonl> [drzave]');

async function stranica(drzava, broj) {
  const adresa = `https://api.ror.org/v2/organizations?filter=types:education,status:active,country.country_code:${drzava}&page=${broj}`;
  for (let pokusaj = 0; ; pokusaj += 1) {
    const r = await fetch(adresa).catch(() => null);
    if (r?.ok) return r.json();
    if (pokusaj === 4) throw new Error(`ROR ${drzava} ${broj}: ${r?.status ?? 'mreza'}`);
    await new Promise((ok) => setTimeout(ok, 2000 * 2 ** pokusaj));
  }
}

const redci = [];
for (const drzava of popis ? popis.split(',') : Object.keys(JEZIK)) {
  const prva = await stranica(drzava, 1);
  const sve = [...prva.items];
  const stranice = Array.from({ length: Math.ceil(prva.number_of_results / 20) - 1 }, (_, i) => i + 2);
  await Promise.all(Array.from({ length: 6 }, async () => { for (let b; (b = stranice.shift()); ) sve.push(...(await stranica(drzava, b)).items); }));
  const vidjeno = new Set();
  const dobre = sve
    .map((x) => ({ id: x.id.split('/').pop(), url: x.links.find((l) => l.type === 'website')?.value, ime: x.names.map((n) => n.value).join(' | ') }))
    .filter((x) => x.url && VISOKO.test(x.ime))
    .map((x) => ({ ...x, red: createHash('sha256').update(x.id).digest('hex') }))
    .sort((a, b) => (a.red < b.red ? -1 : 1))
    .filter((x) => { const h = new URL(x.url).hostname.replace(/^www\./, ''); return !vidjeno.has(h) && vidjeno.add(h); });
  const uzeto = koliko === 'sve' ? dobre : dobre.slice(0, Number(koliko));
  console.log(`${drzava}: ${sve.length} ustanova, ${dobre.length} visokih ucilista s webom, uzeto ${uzeto.length}`);
  redci.push(...uzeto.map((x) => JSON.stringify({ id: x.id, drzava, jezik: JEZIK[drzava] ?? 'en', url: x.url })));
}
writeFileSync(izlaz, `${redci.join('\n')}\n`);
