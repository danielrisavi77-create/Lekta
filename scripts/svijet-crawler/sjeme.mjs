// Sjeme za crawler iz registra ROR (https://ror.org, CC0): node sjeme.mjs <po-drzavi|sve> <izlaz.jsonl> [HR,SI,...]
// Izbor je isti pri svakom pokretanju: redoslijed odredjuje sazetak ROR oznake.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { host, spojiIsteWebove, ustanove, VISOKO } from './registar.mjs';

const JEZIK = { HR: 'hr', SI: 'sl', DE: 'de', AT: 'de', FR: 'fr', ES: 'es', MX: 'es', PT: 'pt', BR: 'pt', IT: 'it', PL: 'pl', CZ: 'cs', TR: 'tr', UA: 'uk', ID: 'id', JP: 'ja', CN: 'zh', US: 'en', GB: 'en', IN: 'en', BA: 'bs', RS: 'sr', ME: 'cnr', HU: 'hu', MK: 'mk' };
const [, , koliko = '25', izlaz, popis] = process.argv;
if (!izlaz) throw new Error('node sjeme.mjs <po-drzavi|sve> <izlaz.jsonl> [drzave]');

const izMape = (put) => new URL(`../../${put}`, import.meta.url);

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

/** ROR oznake ustanova ciji je glavni web vec na popisu: registar im zna drzati staru ili stranu domenu. */
function rorSPopisa(drzava) {
  const put = izMape(`discovery/svijet/ustanove/${drzava.toLowerCase()}.json`);
  if (!existsSync(put)) return new Set();
  return new Set(JSON.parse(readFileSync(put, 'utf8')).ustanove.filter((u) => u.ror && u.sastavnice.some((s) => s.web && s.id.endsWith('-sve'))).map((u) => u.ror.split('/').pop()));
}

const redci = [];
for (const drzava of popis ? popis.split(',') : Object.keys(JEZIK)) {
  const sve = await ustanove(drzava);
  const popisani = koliko === 'sve' ? spojiIsteWebove(fakulteti(drzava)) : [];
  const poznate = koliko === 'sve' ? rorSPopisa(drzava) : new Set();
  const vidjeno = new Set(popisani.map((x) => host(x.url)));
  const dobre = sve
    .map((x) => ({ id: x.id.split('/').pop(), url: x.links.find((l) => l.type === 'website')?.value, ime: x.names.map((n) => n.value).join(' | ') }))
    .filter((x) => x.url && !poznate.has(x.id) && VISOKO.test(x.ime))
    .map((x) => ({ ...x, red: createHash('sha256').update(x.id).digest('hex') }))
    .sort((a, b) => (a.red < b.red ? -1 : 1))
    .filter((x) => { const h = host(x.url); return !vidjeno.has(h) && vidjeno.add(h); });
  const uzeto = koliko === 'sve' ? dobre : dobre.slice(0, Number(koliko));
  console.log(`${drzava}: ${popisani.length} fakulteta iz popisa, ${sve.length} ustanova u ROR-u, ${dobre.length} visokih ucilista s webom, uzeto ${uzeto.length}`);
  redci.push(...popisani.map((x) => JSON.stringify({ id: x.id, drzava, jezik: x.jezik, url: x.url, uz: x.uz })));
  redci.push(...uzeto.map((x) => JSON.stringify({ id: x.id, drzava, jezik: JEZIK[drzava] ?? 'en', url: x.url })));
}
writeFileSync(izlaz, `${redci.join('\n')}\n`);
