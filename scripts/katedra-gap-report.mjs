#!/usr/bin/env node
// Karta rupa za Katedru: koja pravila za PISANJE (ne formu dokumenta) svaki profil navodi, a koja nedostaju.
// Cita data/profiles/verified-profiles.json (server-only podatak) i pise markdown izvjestaj na stdout ili u
// datoteku. Ne mijenja podatke i ne ide u bundle; izvjestaj se ne commita (nije pecena projekcija).
//   node scripts/katedra-gap-report.mjs [--out=<put.md>] [--csv=<put.csv>]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const opt = (name) => process.argv.slice(2).find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const profiles = JSON.parse(readFileSync(join(root, 'data/profiles/verified-profiles.json'), 'utf8'));
const list = Array.isArray(profiles) ? profiles : profiles.profiles;

const num = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
/** Pravila za pisanje i kako se prepoznaju u `rules`. Redoslijed je redoslijed stupaca. */
const RULES = [
  ['opseg', 'opseg (riječi ili stranice)', (r) => num(r.wordMin) || num(r.wordMax) || num(r.pageMin) || num(r.pageMax)],
  ['citat', 'citatni stil', (r) => typeof r.recommendedCitation === 'string' && r.recommendedCitation.length > 0],
  ['dijelovi', 'obvezni dijelovi rada', (r) => Array.isArray(r.requiredSections) && r.requiredSections.length > 0],
  ['izvori', 'najmanji broj izvora', (r) => num(r.minReferences)],
  ['sazetak', 'sažetak (duljina ili dvojezičnost)', (r) => num(r.abstractMaxWordsHr) || num(r.abstractMaxWords) || r.requireBilingualAbstracts === true],
  ['kljucne', 'ključne riječi (broj)', (r) => num(r.keywordMin) || num(r.keywordMax)],
  ['naslovi', 'dubina numeracije naslova', (r) => num(r.maxDecimalLevels) || num(r.headingRules?.maxLevel)],
  ['stranica', 'stranica uz citat', (r) => r.quoteLocatorRequired === true],
  ['pristup', 'datum pristupa mrežnom izvoru', (r) => r.accessDate === true],
  ['prikazi', 'izvor uz tablicu i sliku', (r) => r.requireElementSources === true],
];
const KIND = { seminar: 'seminarski', final: 'završni', graduate: 'diplomski', specialist: 'specijalistički', doctoral: 'doktorski', project: 'projekt', article: 'članak' };

const rows = list.map((p) => {
  const r = p.rules ?? {};
  const has = Object.fromEntries(RULES.map(([key, , test]) => [key, Boolean(test(r))]));
  return { id: p.id, unit: p.unitId, status: p.status, kinds: (p.workTypes ?? []).map((k) => KIND[k] ?? k), has };
});

const pct = (n, d) => (d ? `${Math.round((n / d) * 100)} %` : 'nema');
const lines = [];
lines.push('# Karta rupa: pravila za pisanje u Lektinim profilima', '');
lines.push(`Profila: ${rows.length} (potpuno potvrđenih ${rows.filter((r) => r.status === 'verified').length}, djelomično ${rows.filter((r) => r.status === 'partial').length}, ostalih ${rows.filter((r) => r.status !== 'verified' && r.status !== 'partial').length}). Jedinica: ${new Set(rows.map((r) => r.unit)).size}.`, '');
lines.push('Mjeri se samo postoji li pravilo u profilu, ne je li točno. Forma dokumenta (font, margine, prored) nije dio ove karte.', '');

lines.push('## Pokrivenost po pravilu i vrsti rada', '');
const kinds = Object.values(KIND).filter((k) => rows.some((r) => r.kinds.includes(k)));
lines.push(`| Pravilo | Svi | ${kinds.join(' | ')} |`, `|---|---|${kinds.map(() => '---').join('|')}|`);
for (const [key, label] of RULES) {
  const cells = kinds.map((k) => {
    const of = rows.filter((r) => r.kinds.includes(k));
    return `${of.filter((r) => r.has[key]).length}/${of.length}`;
  });
  lines.push(`| ${label} | ${rows.filter((r) => r.has[key]).length}/${rows.length} (${pct(rows.filter((r) => r.has[key]).length, rows.length)}) | ${cells.join(' | ')} |`);
}
lines.push('');

lines.push('## Jedinice po broju nedostajućih pravila', '');
const units = new Map();
for (const row of rows) {
  const entry = units.get(row.unit) ?? { profiles: 0, missing: Object.fromEntries(RULES.map(([k]) => [k, 0])) };
  entry.profiles += 1;
  for (const [key] of RULES) if (!row.has[key]) entry.missing[key] += 1;
  units.set(row.unit, entry);
}
const ranked = [...units.entries()].map(([unit, e]) => ({ unit, ...e, total: Object.values(e.missing).reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total || a.unit.localeCompare(b.unit));
lines.push('| Jedinica | Profila | Nedostaje (zbroj po profilima) | Najčešće nedostaje |', '|---|---|---|---|');
for (const u of ranked) {
  const top = RULES.filter(([k]) => u.missing[k] === u.profiles).map(([, label]) => label);
  lines.push(`| ${u.unit} | ${u.profiles} | ${u.total} od ${u.profiles * RULES.length} | ${top.length ? top.join(', ') : 'djelomično pokriveno'} |`);
}
lines.push('');

const md = `${lines.join('\n')}\n`;
const out = opt('out');
if (out) writeFileSync(out, md); else process.stdout.write(md);
const csv = opt('csv');
if (csv) {
  const header = ['profil', 'jedinica', 'status', 'vrste', ...RULES.map(([k]) => k)];
  const body = rows.map((r) => [r.id, r.unit, r.status, r.kinds.join('; '), ...RULES.map(([k]) => (r.has[k] ? 'da' : 'ne'))]);
  writeFileSync(csv, `${[header, ...body].map((cells) => cells.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')}\n`);
}
