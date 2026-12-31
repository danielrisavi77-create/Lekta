#!/usr/bin/env node
// scripts/rule-packages.mjs
//
// L3 (DAN-1630): paket pravila po profilu, s verzijom i SHA-256 izvora, koji Lekta objavljuje uz
// svako izdanje (asset `paketi.tar.gz` + `manifest.json` na GitHub releaseu oznake `vX.Y.Z`,
// `.github/workflows/release-tag.yml`). Institution_server ga cita iz izdanja umjesto da pakete
// vadi iz Lektina repoa (Ductura D3). Paketi se NE commitaju: u repou su samo generator i test
// zanosenja (`tests/l3-rule-packages.test.ts`), odluka vlasnika 2026-12-19.
//
// FORMAT je isti kao dosadasnji Ducturin izvadak (Institution_server `scripts/lekta-izvadak.ts`,
// `lekta-naslovnice.ts`, `lekta-izjave.ts`, izlaz `server/domain/lekta/paketi/`): na pinu
// 272ea0f90c42 generator daje istih 769 JSON-a (482 profila, 198 naslovnica, 18 izjava, 71
// citatni stil), provjereno dubokom usporedbom 2026-12-19.
//
// IZVORI ISTINE. Pravila se citaju iz `ruleEntries` draftova (`profiles` ili `profileId` +
// `entries`), nikad iz naslijedenog agregata `rules`. `verified-profiles.json` daje samo jedinicu,
// vrste rada i status profila; predlosci naslovnice i izjave samo svoj id. Sadrzaj pravila se ne
// mijenja ni ne izvodi. U paket ulaze putanje i SHA-256 izvora, nikad sadrzaj dokumenata.
//
// DETERMINIZAM. Profili i draftovi su sortirani, JSON je `JSON.stringify(x, null, 2)` + `\n`, bez
// datuma. Dva prolaza nad istim stablom daju bajt-identican izlaz.
//
// Bez mreze. Skripta zivi u scripts/ (PRIVATE-IP, zabranjeno u browser bundleu); nista ne ulazi u src/.
//
// Uporaba:
//   node scripts/rule-packages.mjs --out <dir> --commit <sha> --version <x.y.z> [--lekta <dir>]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERIFIED_PROFILES = 'data/profiles/verified-profiles.json';
const TITLE_PAGES = 'data/title-pages/templates.json';
const DECLARATIONS = 'data/declarations/declarations.json';
const TEXT = /\.(txt|html|md|json)$/;
const SOURCE_EXT = ['.pdf', '.doc', '.docx', '.rar', '.html', '.txt'];

/** Parsirana datoteka, ili `[]` kad je stablo nema. */
const readJson = (lektaDir, rel) => (existsSync(join(lektaDir, rel)) ? JSON.parse(readFileSync(join(lektaDir, rel), 'utf8')) : []);

const SHA_CACHE = new Map();

/**
 * SHA-256 kao u Lekti: tekst s normaliziranim CR, binarne datoteke kao sirovi bajtovi. Isti izvorni
 * PDF citira desetke profila, pa se hash pamti po putanji, velicini i vremenu izmjene.
 */
export function sha256Of(path) {
  const st = statSync(path);
  const key = `${path}\0${st.size}\0${st.mtimeMs}`;
  const hit = SHA_CACHE.get(key);
  if (hit) return hit;
  const value = sha256Uncached(path);
  SHA_CACHE.set(key, value);
  return value;
}

function sha256Uncached(path) {
  const bytes = readFileSync(path);
  const body = TEXT.test(path) ? Buffer.from(bytes.toString('utf8').replace(/\r/g, '')) : bytes;
  return createHash('sha256').update(body).digest('hex');
}

/** `{ profileId: entries[] }` jednog drafta, u bilo kojem od dva Lektina oblika. */
export function draftEntries(draft) {
  if (draft.profiles && typeof draft.profiles === 'object') return { ...draft.profiles };
  if (typeof draft.profileId === 'string' && Array.isArray(draft.entries)) return { [draft.profileId]: draft.entries };
  throw new Error('nepoznat oblik drafta');
}

/** Id stavke za jedinicu i vrste rada profila; stavka za cijelu jedinicu (level null) je zamjena. */
export function linkedId(list, unitId, workTypes) {
  for (const level of [...workTypes, null]) {
    const hits = list.filter((x) => x.unitId === unitId && (x.level ?? null) === level);
    if (hits.length === 1) return hits[0].id;
  }
  return null;
}

/** Draftovi stabla: `[{ draftPath, profiles: { id: entries } }]`, sortirano po ustanovi i datoteci. */
export function listDrafts(lektaDir) {
  const base = join(lektaDir, 'data', 'profiles');
  const out = [];
  const units = readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  for (const ustanova of units) {
    const dir = join(base, ustanova, 'drafts');
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
      const draftPath = `data/profiles/${ustanova}/drafts/${name}`;
      out.push({ draftPath, profiles: draftEntries(JSON.parse(readFileSync(join(lektaDir, draftPath), 'utf8'))) });
    }
  }
  return out;
}

/** Svaki id profila koji ima listu stavki u nekom draftu, sortirano. */
export function allProfileIds(lektaDir) {
  return [...new Set(listDrafts(lektaDir).flatMap((d) => Object.keys(d.profiles)))].sort();
}

const REGISTRY_CACHE = new Map();

/** `sourceId -> snapshotPath` (prvi zapis); registar ima vise MB, pa se cita jednom po izmjeni, a ne po izvoru. */
function snapshotPaths(registryFile) {
  const st = statSync(registryFile);
  const key = `${st.size}\0${st.mtimeMs}`;
  const hit = REGISTRY_CACHE.get(registryFile);
  if (hit?.key === key) return hit.paths;
  const paths = new Map();
  for (const r of JSON.parse(readFileSync(registryFile, 'utf8'))) if (!paths.has(r.id)) paths.set(r.id, r.snapshotPath);
  REGISTRY_CACHE.set(registryFile, { key, paths });
  return paths;
}

/** Putanja (od korijena Lekte) izvornog dokumenta `sourceId`: snapshot iz registra, inace ime datoteke. */
export function findSource(lektaDir, sourceId) {
  const registryFile = join(lektaDir, 'data', 'sources', 'source-registry.json');
  if (existsSync(registryFile)) {
    const snapshot = snapshotPaths(registryFile).get(sourceId);
    if (typeof snapshot === 'string' && existsSync(join(lektaDir, snapshot))) return snapshot;
  }
  const root = join(lektaDir, 'data', 'sources');
  const hits = [];
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    for (const ext of SOURCE_EXT) if (existsSync(join(root, dir.name, sourceId + ext))) hits.push(`data/sources/${dir.name}/${sourceId}${ext}`);
  }
  if (hits.length !== 1) throw new Error(`izvor ${sourceId}: ${hits.length} pogodaka`);
  return hits[0];
}

export const status = (s) => (s === 'verified' ? 'potvrdeno' : 'nepotvrdeno');

/** Jedan paket iz stavki `profil`, s SHA-256 datoteka pod `lektaDir`. */
export function buildPackage({ lektaDir, commit, version, profil, draftPath, entries, shared }) {
  const sha = (rel) => sha256Of(join(lektaDir, rel));
  const verifiedEntry = shared.verified.find((v) => v.id === profil);
  const izvori = [{ datoteka: draftPath, sha256: sha(draftPath) }];
  if (verifiedEntry) izvori.push({ datoteka: VERIFIED_PROFILES, sha256: sha(VERIFIED_PROFILES) });
  const bySource = new Map();
  const pravila = entries.map((e) => {
    let izvor = { datoteka: draftPath, lokator: e.checkId };
    if (e.sourceId) {
      if (!bySource.has(e.sourceId)) {
        const datoteka = findSource(lektaDir, e.sourceId);
        bySource.set(e.sourceId, datoteka);
        izvori.push({ datoteka, sha256: sha(datoteka), sourceId: e.sourceId });
      }
      izvor = { datoteka: bySource.get(e.sourceId), lokator: e.sourcePage ?? e.checkId };
    }
    const rule = {
      id: e.ruleId,
      podrucje: e.category,
      opis: e.label,
      vrijednost: e.value,
      status: status(e.status),
      izvor,
      ruleId: e.ruleId,
      checkId: e.checkId,
      label: e.label,
      category: e.category,
      modality: e.modality,
      quote: e.quote ?? undefined,
      sourceId: e.sourceId ?? undefined,
      sourcePage: e.sourceId ? (e.sourcePage ?? null) : undefined,
      scored: typeof e.scored === 'boolean' ? e.scored : undefined,
    };
    return JSON.parse(JSON.stringify(rule)); // ispusta undefined, cuva null
  });
  const types = verifiedEntry?.workTypes ?? [];
  return {
    packageVersion: version,
    lektaCommit: commit.slice(0, 12),
    jezik: 'hr',
    fakultet: draftPath.split('/')[2],
    profil,
    ...(verifiedEntry
      ? {
          statusProfila: verifiedEntry.status === 'verified' ? 'potvrdeno' : 'nepotvrdeno',
          naslovnicaId: linkedId(shared.templates, verifiedEntry.unitId, types),
          izjavaId: linkedId(shared.declarations, verifiedEntry.unitId, types),
        }
      : {}),
    izvori,
    pravila,
  };
}

const LEVEL = { final: 'zavrsni', graduate: 'diplomski', doctoral: 'doktorski' };
const TEMPLATE_ELEMENT_KEYS = ['role', 'required', 'elementProvenance', 'group', 'align', 'font', 'sizePt', 'bold', 'uppercase', 'label', 'fixedText', 'confidence'];
export const CITATION_DIR = 'data/tools/citation-specs/verified';
const clean = (value) => JSON.parse(JSON.stringify(value)); // ispusta undefined, cuva null

/** `provenance` sa svih razina izbacen: citati iz pravilnika ne idu u paket. */
const withoutProvenance = (value) =>
  Array.isArray(value)
    ? value.map(withoutProvenance)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'provenance').map(([key, v]) => [key, withoutProvenance(v)]))
      : value;

/** Samo navedena polja koja izvor ima, bez `provenance`; `undefined` kad izvora nema. */
const pick = (source, keys) =>
  source ? withoutProvenance(Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key]]))) : undefined;

/** Opis naslovnice jednog predloska: uloge, tipografija i redoslijed polja; nikad tekst dokumenta ni biljeske. */
export function buildNaslovnica(lektaDir, commit, version, t) {
  const izvori = [{ datoteka: TITLE_PAGES, sha256: sha256Of(join(lektaDir, TITLE_PAGES)) }];
  const unresolved = [];
  const ids = Array.isArray(t.provenance?.sourceIds) ? t.provenance.sourceIds : [];
  for (const sourceId of ids) {
    try {
      const datoteka = findSource(lektaDir, sourceId);
      izvori.push({ datoteka, sha256: sha256Of(join(lektaDir, datoteka)), sourceId });
    } catch {
      unresolved.push(sourceId);
    }
  }
  const polja = t.elements.map((e) => {
    const out = {};
    for (const key of TEMPLATE_ELEMENT_KEYS) if (e[key] !== undefined) out[key] = e[key];
    return out;
  });
  const level = typeof t.level === 'string' ? t.level : undefined;
  return clean({
    packageVersion: version,
    lektaCommit: commit.slice(0, 12),
    jezik: 'hr',
    vrsta: 'naslovnica',
    id: t.id,
    fakultet: t.unitId,
    razina: level,
    vrstaRada: level ? LEVEL[level] : undefined,
    naziv: t.name,
    status: t.status === 'verified' ? 'potvrdeno' : 'nepotvrdeno',
    porijeklo: t.provenance.status,
    sourceUrl: t.provenance.sourceUrl,
    sourcePage: t.provenance.sourcePage ?? undefined,
    margineCm: t.marginsCm,
    zadaniFont: t.defaultFont,
    polja,
    izvori,
    nedostajuciIzvori: unresolved.length ? unresolved : undefined,
    lokator: t.id,
  });
}

const base = (lektaDir, commit, version, rel) => ({
  packageVersion: version,
  lektaCommit: commit.slice(0, 12),
  jezik: 'hr',
  izvori: [{ datoteka: rel, sha256: sha256Of(join(lektaDir, rel)) }],
});

/** Izjava: tekst koji student potpisuje (mapa je PUBLIC), nikad biljeske izvlacenja. */
export function buildIzjava(lektaDir, commit, version, d) {
  const prov = d.provenance ?? {};
  const level = typeof d.level === 'string' ? d.level : undefined;
  const wording = typeof d.wording === 'string' && d.wording.trim() !== '' ? d.wording : undefined;
  return clean({
    ...base(lektaDir, commit, version, DECLARATIONS),
    vrsta: 'izjava',
    id: d.id,
    fakultet: d.unitId,
    razina: level,
    vrstaRada: level ? LEVEL[level] : undefined,
    status: d.status === 'verified' ? 'potvrdeno' : 'nepotvrdeno',
    porijeklo: prov.status,
    izvoriId: prov.sourceIds,
    sourcePage: prov.sourcePage ?? undefined,
    tekst: wording,
    lokator: d.id,
  });
}

/** Citatni stil jedne verificirane specifikacije: predlosci vrsta izvora i format autora, bez citata izvora. */
export function buildCitati(lektaDir, commit, version, file, s) {
  const rel = `${CITATION_DIR}/${file}`;
  const types = Array.isArray(s.sourceTypes) ? s.sourceTypes : [];
  const inText = s.inText ?? {};
  return clean({
    ...base(lektaDir, commit, version, rel),
    vrsta: 'citati',
    id: file.replace(/\.json$/, ''),
    fakultet: s.facultyId,
    stil: s.styleToken,
    status: s.status === 'verified' ? 'potvrdeno' : 'nepotvrdeno',
    ishod: s.outcome,
    naziv: s.label,
    sourceId: s.sourceId,
    potvrdeno: s.verifiedAt,
    datumPristupa: s.accessDate,
    autori: s.authorFormat,
    uTekstu: inText.mode === undefined ? undefined : {
      nacin: inText.mode,
      predlozak: inText.template,
      predlozakSaStranicom: inText.withPagesTemplate,
      kratkiAutori: pick(inText.authorsShort, ['twoJoiner', 'etAlAfter', 'etAlText']),
    },
    bezAutora: pick(s.noAuthor, ['text', 'inText', 'titleEnd', 'types', 'forms']),
    numeriranje: s.numbering,
    literatura: s.bibliography,
    vrsteIzvora: types.map((t) => ({ vrsta: t.type, predlozak: t.template, obaveznaPolja: t.requiredFields })),
    lokator: rel,
  });
}

/** Tekst JSON datoteke kakav se zapisuje (i hashira u manifestu). */
export const serialize = (value) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * Svi paketi stabla u memoriji: `{ files: Map<ime, tekst>, skipped: [{ profil, razlog }] }`.
 * Profil ciji citirani izvor nema datoteku u Lekti ne dobiva paket (nikad pogodeni), nego zapis u
 * `skipped`, isto kao dosadasnji izvadak s `--svi`.
 */
export function buildAll({ lektaDir, commit, version }) {
  if (!/^[0-9a-f]{12,40}$/.test(commit)) throw new Error('--commit <sha> (12 do 40 heksa znakova) je obavezan');
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('--version <x.y.z> je obavezan');
  const shared = {
    verified: readJson(lektaDir, VERIFIED_PROFILES),
    templates: readJson(lektaDir, TITLE_PAGES),
    declarations: readJson(lektaDir, DECLARATIONS),
  };
  const drafts = listDrafts(lektaDir);
  const files = new Map();
  const skipped = [];
  for (const profil of allProfileIds(lektaDir)) {
    // Prvi draft (po ustanovi pa datoteci) koji nosi profil, kao u dosadasnjem izvatku.
    const draft = drafts.find((d) => d.profiles[profil]);
    try {
      const pkg = buildPackage({ lektaDir, commit, version, profil, draftPath: draft.draftPath, entries: draft.profiles[profil], shared });
      files.set(`${profil}.json`, serialize(pkg));
    } catch (error) {
      skipped.push({ profil, razlog: error.message });
    }
  }
  // Predlosci naslovnice (jedinice a..z, kao dosadasnji izvadak), izjave i citatni stilovi.
  for (const t of shared.templates.filter((x) => x.unitId.charAt(0) >= 'a' && x.unitId.charAt(0) <= 'z')) {
    files.set(`naslovnice/${t.id}.json`, serialize(buildNaslovnica(lektaDir, commit, version, t)));
  }
  for (const d of shared.declarations) files.set(`izjave/${String(d.id)}.json`, serialize(buildIzjava(lektaDir, commit, version, d)));
  const citationDir = join(lektaDir, CITATION_DIR);
  const citationFiles = existsSync(citationDir) ? readdirSync(citationDir).filter((f) => f.endsWith('.json')).sort() : [];
  for (const file of citationFiles) {
    const spec = JSON.parse(readFileSync(join(citationDir, file), 'utf8'));
    files.set(`citati/${file}`, serialize(buildCitati(lektaDir, commit, version, file, spec)));
  }
  return { files, skipped };
}

/** Manifest izdanja: verzija, commit, broj datoteka po vrsti, SHA-256 svake datoteke i preskoceni profili. */
export function buildManifest({ commit, version, files, skipped }) {
  const sha = (text) => createHash('sha256').update(text).digest('hex');
  const names = [...files.keys()];
  const count = (dir) => names.filter((n) => n.startsWith(`${dir}/`)).length;
  return {
    packageVersion: version,
    lektaCommit: commit,
    datoteka: files.size,
    profila: names.filter((n) => !n.includes('/')).length,
    naslovnica: count('naslovnice'),
    izjava: count('izjave'),
    citatnihStilova: count('citati'),
    datoteke: [...files.keys()].sort().map((datoteka) => ({ datoteka, sha256: sha(files.get(datoteka)) })),
    preskoceno: skipped,
  };
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? (process.argv[i + 1] ?? '') : '';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lektaDir = resolve(arg('lekta') || '.');
  const out = arg('out');
  if (!out) throw new Error('--out <dir> je obavezan');
  const commit = arg('commit');
  const version = arg('version');
  const { files, skipped } = buildAll({ lektaDir, commit, version });
  const dir = resolve(out);
  for (const [name, text] of files) {
    mkdirSync(dirname(join(dir, 'paketi', name)), { recursive: true });
    writeFileSync(join(dir, 'paketi', name), text);
  }
  writeFileSync(join(dir, 'manifest.json'), serialize(buildManifest({ commit, version, files, skipped })));
  const m = buildManifest({ commit, version, files, skipped });
  console.log(`profila: ${m.profila}, naslovnica: ${m.naslovnica}, izjava: ${m.izjava}, citatnih stilova: ${m.citatnihStilova}, preskoceno: ${skipped.length}`);
  for (const s of skipped) console.log(`  bez paketa: ${s.profil} (${s.razlog})`);
}
