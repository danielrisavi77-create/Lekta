#!/usr/bin/env node
/**
 * Godisnji pregled sluzbenih izvora: sto se promijenilo, koji su dokumenti nove akademske godine i koje
 * rokove predaje predlozi. Nista ne upisuje u aplikaciju; upute za vlasnika: docs/GODISNJI_PREGLED.md.
 *
 *   npm run source-watch                          svi fakulteti, zapis u data/source-watch
 *   npm run source-watch -- --fakultet fsb,fpzg   samo neki
 *   npm run source-watch -- --istrazi             ponovno trazi stranice i ondje gdje je jedna vec poznata
 *   npm run source-watch -- --polaz <mapa>        polazi od spojenog stanja mastera i otvorene grane (grana.mjs)
 */
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { scoredRulesBySource } from '../verify-source-hashes.mjs';
import {
  belongsTo, compareSource, coverage, crawlScore, decoded, downloadUrl, isShareable, mergeProposals, newDocuments, pageKey,
  proposalProblems, PROPOSALS_VERSION, renderReport, ruleImpact, siteOf, sortDocuments,
} from './core.mjs';
import { mentionedYears, quoteForm, sha256, targetYears, yearLabel } from './extract.mjs';
import { createFetcher, resolveUrl } from './fetcher.mjs';
import { readResult, readUnits, ROOT, writeResult } from './files.mjs';
import { createOcr } from './ocr.mjs';
import { documentUrl, findGuides, judgeGuides } from './otkrij.mjs';
import { documentFormat, zipMember } from './read.mjs';
import { createReader } from './reader.mjs';

const EXPLORE_PAGES = 10;
const DOCUMENTS_PER_FACULTY = 10;
const PAGES_PER_KIND = 2;

const readJson = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const EMPTY = { schemaVersion: PROPOSALS_VERSION, proposals: [], manual: [], rejectedIds: [] };

/** Otisak dokumenta kakav je na webu; snimka moze biti samo njegov tekst. */
const originalHash = (source) => source.original?.hash ?? source.snapshotHash;

/** Snimka s diska istim citacem kao i svjezi dokument, inace bi usporedba mjerila citac. */
async function readSnapshot(source, ctx) {
  const path = join(ROOT, source.snapshotPath);
  if (!existsSync(path)) return null;
  // Tekst umjesto datoteke: vrstu dokumenta pamti registar, inace bi mrezna stranica izgledala kao nov oblik.
  if (source.original) return { format: source.original.type, text: readFileSync(path, 'utf8').replace(/\f/g, '\n') };
  const html = /^\.html?$/.test(extname(path));
  return (await ctx.read({ input: { url: source.url, contentType: html ? 'text/html' : '', bytes: new Uint8Array(readFileSync(path)) } })).value;
}

const remember = (result, extra) => ({ etag: result.etag ?? null, lastModified: result.lastModified ?? null, ...extra });

async function checkSource(source, ctx) {
  const known = ctx.state.sources[source.id];
  const accepted = ctx.accepted.sources[source.id];
  // Uvjetni dohvat samo dok je izvor `isto`: promijenjenom treba tekst, da se vidi stoje li citati pravila.
  const result = await ctx.get(downloadUrl(source.url), known?.status === 'isto' ? known : undefined);
  if (source.archiveMember && result.kind === 'dohvaceno') {
    let member = null;
    try { member = zipMember(result.bytes, source.archiveMember); } catch { /* ostecena arhiva je isto sto i arhiva bez clana */ }
    if (member) result.bytes = member;
    else Object.assign(result, { kind: 'nedostupno', reason: 'u arhivi nema traženog dokumenta' });
  }
  let fresh = null;
  let snapshot = null;
  let format = null;
  if (result.kind === 'dohvaceno') {
    format = documentFormat(result.url, result.contentType, result.bytes);
    if (sha256(result.bytes) !== originalHash(source)) {
      const { value, reason } = await ctx.read({ input: result });
      if (value) [fresh, snapshot] = [value, await readSnapshot(source, ctx)];
      // Datoteka koja se ne moze obraditi nije dokaz promjene; ide na rucni pregled.
      else if (format !== 'other') Object.assign(result, { kind: 'nedostupno', reason });
    }
  }
  const verdict = compareSource({
    result, snapshotHash: originalHash(source), knownSha: known?.sha, format, snapshotFormat: snapshot?.format,
    freshText: fresh?.text, snapshotText: snapshot?.text,
  });
  const status = result.kind === 'isto' && known ? known.status : verdict.status;
  // Skriveni kod stranice mijenja se pri svakom dohvatu, pa novost na njoj mjeri vidljivi tekst.
  const sha = format === 'html' && fresh ? sha256(quoteForm(fresh.text)) : verdict.sha;
  const reached = result.kind === 'dohvaceno';
  if (reached && verdict.status !== 'nedostupno') ctx.next.sources[source.id] = remember(result, { sha, status });
  else if (verdict.status === 'nestalo') ctx.next.sources[source.id] = { status };
  else if (known) ctx.next.sources[source.id] = known;
  const rules = status === 'promijenjeno' || status === 'nestalo' ? ruleImpact(ctx.rules.get(source.id) ?? [], fresh?.text, snapshot?.text, fresh?.partial) : [];
  return {
    id: source.id, facultyId: ctx.facultyOf(source), url: source.url, status, reason: verdict.reason, note: verdict.note, rules,
    fresh: accepted ? (reached || status === 'nestalo') && (accepted.status !== status || (reached && accepted.sha !== sha)) : false,
    manual: format && result.kind === 'nedostupno' ? [{ facultyId: ctx.facultyOf(source), url: source.url, reasons: [result.reason] }] : [],
  };
}

/** Obilazak od pocetne stranice, najvise EXPLORE_PAGES stranica i dva koraka u dubinu. */
async function explore(id, entry, hosts, ctx) {
  const queue = [{ url: entry.homepage, depth: 0, score: 11, from: null }];
  const seen = new Set([pageKey(entry.homepage)]);
  const found = [];
  const documents = [];
  const withheldOn = new Map();
  let partial = false;
  for (let n = 0; n < EXPLORE_PAGES && queue.length; n += 1) {
    queue.sort((a, b) => b.score - a.score || a.depth - b.depth);
    const item = queue.shift();
    const result = await ctx.get(item.url);
    if (item.depth === 0 && result.kind !== 'dohvaceno') return { found, documents, withheld: 0, problem: result.reason, partial: result.kind === 'nedostupno' };
    partial ||= result.kind === 'nedostupno';
    if (result.kind !== 'dohvaceno') continue;
    const { value: doc } = await ctx.read({ input: result, kindYears: ctx.years, today: ctx.today, docYears: [] });
    partial ||= !doc;
    if (doc?.format !== 'html') continue;
    const { documents: here, withheld } = sortDocuments(doc.links, result.url, hosts, ctx.years);
    withheldOn.set(pageKey(result.url), withheld);
    documents.push(...here);
    const dated = here.filter((d) => d.years.some((y) => ctx.years.includes(y))).map((d) => d.kind);
    const kind = item.depth === 0 ? null : doc.kind ?? ['rokovi', 'kalendar'].find((k) => dated.includes(k)) ?? null;
    if (kind && isShareable('', result.url) && !found.some((p) => pageKey(p.page.url) === pageKey(result.url))) {
      found.push({ page: { url: result.url, kind, status: 'kandidat', foundOn: item.from }, result, doc });
    }
    if (item.depth >= 2) continue;
    for (const link of doc.links) {
      const url = resolveUrl(link.href, result.url);
      if (!url || !/^https?:/.test(url) || seen.has(pageKey(url)) || !belongsTo(new URL(url).hostname, hosts) || /\.\w{2,5}$/.test(new URL(url).pathname.replace(/\.(?:html?|php|aspx?)$/, ''))) continue;
      const score = crawlScore(link.text, url);
      if (!score) continue;
      seen.add(pageKey(url));
      queue.push({ url, depth: item.depth + 1, score, from: result.url });
    }
  }
  const kept = ['rokovi', 'kalendar', 'upute'].flatMap((kind) => found.filter((p) => p.page.kind === kind).slice(0, PAGES_PER_KIND));
  // Zadrzane stranice broji checkFaculty, ovdje ostaje samo ono sto se vidjelo usput.
  for (const { page } of kept) withheldOn.delete(pageKey(page.url));
  return { found: kept, documents, withheld: [...withheldOn.values()].reduce((a, b) => a + b, 0), partial };
}

async function checkFaculty(id, entry, ctx) {
  const out = { pages: [...entry.pages], proposals: [], documents: [], manual: [] };
  const flag = (url, ...reasons) => out.manual.push({ facultyId: id, url, reasons });
  const carryProposals = (url) => out.proposals.push(...ctx.previous.proposals.filter((p) => p.sourceUrl === url && p.facultyId === id));
  const carry = (url) => {
    carryProposals(url);
    out.manual.push(...ctx.previous.manual.filter((m) => m.url === url && m.facultyId === id));
  };
  // Sto ceka rucni pregled cita se svaki put cijelo: 304 bi zadrzao staru ocjenu i kad citac u medjuvremenu nauci vise.
  const waiting = new Set(ctx.previous.manual.filter((m) => m.facultyId === id).map((m) => m.url));
  const getAgain = (url, known) => ctx.get(url, waiting.has(url) ? undefined : known);
  // Izvori koji su ovaj put stvarno procitani ili uklonjeni; prijedlozi ostalih prezive kvar mreze.
  const settled = new Set();
  let partial = false;
  let withheld = 0;
  const read = (url, doc, sourceSha256) => {
    settled.add(url);
    const { proposals, reasons, past } = doc.found;
    out.proposals.push(...proposals.map((p) => ({ ...p, facultyId: id, sourceUrl: url, sourceSha256, fetchedAt: ctx.today })));
    return { reasons, empty: !proposals.length && !past };
  };
  const candidates = [];
  // Novost se mjeri prema prihvacenom stanju mastera, a ne prema grani: nespojeni nalaz ostaje na popisu.
  const propose = (documents, pageUrl) => candidates.push(...newDocuments(documents, ctx.accepted.pages[pageUrl]?.documents.map((d) => d.url) ?? null, ctx.years, Object.keys(ctx.accepted.documents)));
  const usePage = (page, result, doc) => {
    const sorted = sortDocuments(doc.links, result.url, ctx.hostsOf(id), ctx.years);
    const { documents } = sorted;
    withheld += sorted.withheld;
    ctx.next.pages[page.url] = remember(result, { documents, ...(sorted.withheld ? { withheld: sorted.withheld } : {}) });
    propose(documents, page.url);
    if (page.kind === 'upute') return;
    // Naslov stranice cesto nosi staru godinu, pa se ovdje ne uzima kao ogranicenje; datum je potpun.
    const { reasons, empty } = read(page.url, doc, sha256(result.bytes));
    if (reasons.length) flag(page.url, ...reasons);
    else if (empty && page.kind === 'rokovi') flag(page.url, 'stranica o rokovima bez jednoznačnog datuma predaje rada');
  };
  // Kandidat prosle godine (godina je u adresi) ustupa mjesto novom trazenju; vlasnikova potvrda ostaje.
  out.pages = out.pages.filter((p) => {
    const years = mentionedYears(decoded(p.url));
    return p.status !== 'kandidat' || !years.length || years.some((y) => ctx.years.includes(y));
  });

  for (const page of out.pages.filter((p) => p.status !== 'odbaceno')) {
    const known = ctx.state.pages[page.url];
    const result = await getAgain(page.url, known);
    if (result.kind === 'isto' && known) {
      ctx.next.pages[page.url] = known;
      propose(known.documents, page.url);
      withheld += known.withheld ?? 0;
      settled.add(page.url);
      carry(page.url);
      continue;
    }
    if (result.kind !== 'dohvaceno') {
      if (known) { ctx.next.pages[page.url] = known; propose(known.documents, page.url); withheld += known.withheld ?? 0; }
      // Kvar mreze ne brise prijedlog koji ceka odluku; uklonjena stranica ga brise.
      if (result.kind === 'nedostupno') partial = true;
      else settled.add(page.url);
      flag(page.url, `stranica ${result.kind === 'nestalo' ? 'više ne postoji' : 'je nedostupna'} (${result.reason ?? 'bez razloga'})`);
      continue;
    }
    const { value: doc, reason } = await ctx.read({ input: result, today: ctx.today, docYears: [] });
    if (!doc) { partial = true; flag(page.url, reason); continue; }
    usePage(page, result, doc);
  }

  const active = out.pages.filter((p) => p.status !== 'odbaceno');
  if (entry.homepage && (ctx.explore || !active.some((p) => p.kind === 'rokovi'))) {
    const { found, documents, withheld: aside, problem, partial: cut } = await explore(id, entry, ctx.hostsOf(id), ctx);
    partial ||= cut;
    withheld += aside;
    if (problem) flag(entry.homepage, `početna stranica nije dostupna (${problem})`);
    for (const { page, result, doc } of found) {
      if (out.pages.some((p) => pageKey(p.url) === pageKey(page.url)) || out.pages.filter((p) => p.kind === page.kind).length >= PAGES_PER_KIND) continue;
      out.pages.push(page);
      usePage(page, result, doc);
    }
    propose(documents, null);
  }

  const unique = [...new Map(candidates.map((d) => [d.url, d])).values()].filter((d) => d.kind !== 'upute' || !ctx.sourceUrls.has(d.url));
  out.documents.push(...unique.map((d) => ({ facultyId: id, url: d.url, kind: d.kind, why: d.why })));
  const toRead = unique.filter((d) => d.kind !== 'upute');
  for (const d of toRead.slice(DOCUMENTS_PER_FACULTY)) { partial = true; flag(d.url, 'previše dokumenata u jednom krugu'); }
  for (const d of toRead.slice(0, DOCUMENTS_PER_FACULTY)) {
    const known = ctx.state.documents[d.url];
    const result = await getAgain(d.url, known);
    if (result.kind === 'isto' && known) { ctx.next.documents[d.url] = known; settled.add(d.url); carry(d.url); continue; }
    if (result.kind !== 'dohvaceno') {
      if (known) ctx.next.documents[d.url] = known;
      if (result.kind === 'nedostupno') partial = true;
      else settled.add(d.url);
      flag(d.url, `dokument nije dohvaćen (${result.reason ?? result.kind})`);
      continue;
    }
    ctx.next.documents[d.url] = remember(result, {});
    const job = { today: ctx.today, docYears: d.years.length ? d.years : null };
    let { value: doc, reason } = await ctx.read({ input: result, ...job });
    const scan = doc?.scanned ? await ctx.ocr?.(result.bytes) : null;
    // Slika bez iscitanog teksta ostaje "skenirani dokument bez teksta".
    if (scan && scan.pages.join('').replace(/\s/g, '').length > 200) ({ value: doc, reason } = await ctx.read({ input: { url: d.url, pages: scan.pages }, ...job }));
    if (!doc) { partial = true; flag(d.url, reason); }
    else if (doc.scanned) { settled.add(d.url); flag(d.url, 'skenirani dokument bez teksta'); }
    else if (doc.ocr) {
      const { reasons, empty } = read(d.url, doc, sha256(result.bytes));
      if (scan.cut) reasons.push('skenirani dokument je predug, pročitan je samo početak');
      if (empty && !reasons.length && (doc.found.mentioned || d.kind === 'rokovi')) reasons.push('skenirani dokument bez jednoznačno očitanog datuma predaje rada');
      if (reasons.length) flag(d.url, ...reasons);
    }
    else {
      const { reasons, empty } = read(d.url, doc, sha256(result.bytes));
      if (reasons.length) flag(d.url, ...reasons);
      else if (empty && d.kind === 'rokovi') flag(d.url, 'dokument o rokovima bez jednoznačnog datuma predaje rada');
    }
  }
  // Javno ide samo broj: ni naziv ni adresa takvog dokumenta ne smiju u izvjestaj.
  if (withheld) flag(null, `izostavljeno poveznica na dokumente čiji naziv možda sadrži ime osobe: ${withheld}; pogledaj stranicu fakulteta`);
  // Nepotpun krug: prijedlog ciji izvor ovaj put nije procitan ceka dalje, s istom oznakom.
  if (partial) for (const url of new Set(ctx.previous.proposals.filter((p) => p.facultyId === id).map((p) => p.sourceUrl))) if (!settled.has(url)) carryProposals(url);
  return out;
}

/** Upute i predlosci kojih u registru nema, i zamjene za izvore kojih na staroj adresi vise nema. */
async function checkGuides(id, entry, sourceResults, ctx) {
  const hosts = ctx.hostsOf(id);
  if (!entry.homepage) return { guides: [], withheld: 0, waiting: 0 };
  const own = [...ctx.sourceById.values()].filter((s) => ctx.facultyOf(s) === id);
  const known = [...new Set([...entry.pages.filter((p) => p.status !== 'odbaceno').map((p) => p.url), ...own.map((s) => s.url).filter((url) => !documentUrl(url))])].slice(0, 8);
  const links = Object.entries(ctx.next.pages).filter(([url]) => belongsTo(new URL(url).hostname, hosts)).flatMap(([, p]) => p.documents.filter((d) => d.kind === 'upute').map((d) => d.url));
  const { candidates, withheld } = await findGuides({ homepage: entry.homepage, hosts, get: ctx.get, read: ctx.read, sitemaps: ctx.sitemaps, links, pages: known, sites: own.map((s) => s.url) });
  const lost = sourceResults.filter((r) => r.facultyId === id && r.status === 'nestalo').map((r) => ctx.sourceById.get(r.id));
  const gone = await Promise.all(lost.map(async (s) => ({ id: s.id, snapshotHash: originalHash(s), snapshot: (await readSnapshot(s, ctx))?.text, rules: ctx.rules.get(s.id) ?? [] })));
  const { state, guides, waiting } = await judgeGuides({ candidates, known: ctx.state.guides ?? {}, accepted: ctx.accepted.guides ?? {}, registered: ctx.sourceKeys, hashes: ctx.sourceHashes, gone, get: ctx.get, read: ctx.read });
  Object.assign(ctx.next.guides, state);
  return { guides: guides.map((g) => ({ facultyId: id, ...g })), withheld: withheld.size, waiting };
}

/** Cijeli krug nad zadanim ulazom; `get` je ubaciv radi testa bez mreze. */
export async function runWatch({ get, today, pages, state, accepted = state, previous, registry, sources, rules, only = null, explore: forced = false, log = () => {}, reader = createReader(), ocr = null, sitemaps, guides: wantGuides = false }) {
  const ids = Object.keys(pages).filter((id) => !only || only.includes(id));
  const bySite = new Map(Object.entries(pages).flatMap(([id, e]) => (e.homepage ? [[siteOf(new URL(e.homepage).hostname), id]] : [])));
  const facultyOf = (s) => {
    const dir = s.snapshotPath.split('/')[2];
    return pages[dir] ? dir : bySite.get(siteOf(new URL(s.url).hostname)) ?? dir;
  };
  const wanted = sources.filter((s) => !only || only.includes(facultyOf(s)));
  const hosts = new Map(Object.entries(pages).map(([id, e]) => [id, new Set(e.homepage ? [siteOf(new URL(e.homepage).hostname)] : [])]));
  for (const s of sources) if (/\.hr$/.test(new URL(s.url).hostname)) hosts.get(facultyOf(s))?.add(siteOf(new URL(s.url).hostname));
  const next = { sources: {}, pages: {}, documents: {}, guides: {} };
  if (only) Object.assign(next, structuredClone({ guides: {}, ...state }));
  const ctx = {
    get, read: reader.read, ocr, today, state, accepted, next, previous, rules, facultyOf, explore: forced, years: targetYears(today),
    hostsOf: (id) => [...hosts.get(id)], sourceUrls: new Set(sources.map((s) => s.url)),
    sitemaps, sourceById: new Map(sources.map((s) => [s.id, s])), sourceKeys: new Set(sources.map((s) => pageKey(s.url))), sourceHashes: new Set(sources.map(originalHash)),
  };
  let done = 0;
  const [sourceResults, facultyResults] = await Promise.all([
    Promise.all(wanted.map((s) => checkSource(s, ctx))),
    Promise.all(ids.map(async (id) => { const r = await checkFaculty(id, pages[id], ctx); done += 1; log(`${done}/${ids.length} ${id}`); return [id, r]; })),
  ]);
  // Fakultet kojem je pregled pao zadrzava ono sto se o njegovim uputama vec znalo.
  if (!only) next.guides = { ...state.guides };
  let searched = 0;
  const guideResults = wantGuides ? await Promise.all(ids.map(async (id) => { const r = await checkGuides(id, pages[id], sourceResults, ctx); searched += 1; log(`upute ${searched}/${ids.length} ${id}`); return r; })) : [];
  await reader.close();
  const results = facultyResults.map(([, r]) => r);
  const nextPages = { ...pages };
  for (const [id, r] of facultyResults) nextPages[id] = { ...pages[id], pages: r.pages };
  const kept = (rows, key) => (only ? rows.filter((x) => !only.includes(x[key])) : []);
  const file = {
    schemaVersion: PROPOSALS_VERSION, checkedAt: today,
    proposals: mergeProposals([...kept(previous.proposals, 'facultyId'), ...results.flatMap((r) => r.proposals)].filter((p) => p.deadlineDate >= today), { registry, rejectedIds: previous.rejectedIds, previous: previous.proposals }),
    manual: [...kept(previous.manual, 'facultyId'), ...results.flatMap((r) => r.manual), ...sourceResults.flatMap((s) => s.manual)],
    rejectedIds: previous.rejectedIds,
  };
  const count = (status) => sourceResults.filter((s) => s.status === status).length;
  return {
    pages: nextPages, state: { checkedAt: today, ...next }, file, sources: sourceResults,
    documents: results.flatMap((r) => r.documents), guides: guideResults.flatMap((r) => r.guides),
    guidesWithheld: Object.fromEntries(guideResults.flatMap((r, i) => (r.withheld ? [[ids[i], r.withheld]] : []))), guidesWaiting: guideResults.reduce((n, r) => n + r.waiting, 0),
    coverageGroups: coverage(nextPages, new Set(sources.map(facultyOf))),
    summary: { checkedAt: today, years: ctx.years.map(yearLabel), sources: Object.fromEntries(['isto', 'promijenjeno', 'nestalo', 'nedostupno'].map((s) => [s, count(s)])) },
  };
}

async function main(argv) {
  const option = (name) => { const i = argv.indexOf(name); return i < 0 ? null : argv[i + 1] ?? null; };
  const only = option('--fakultet')?.split(',') ?? null;
  // `polaz` je spojeno stanje mastera i otvorene grane; bez njega se polazi od datoteka u stablu.
  const start = readResult(option('--polaz') ?? ROOT);
  const accepted = readResult(ROOT).state ?? { sources: {}, pages: {}, documents: {} };
  const pagesFile = start.pages;
  const faculties = pagesFile.faculties;
  if (only?.some((id) => !faculties[id])) throw new Error(`nepoznat fakultet: ${only.filter((id) => !faculties[id]).join(', ')}`);
  const fetcher = createFetcher();
  const started = Date.now();
  const result = await runWatch({
    get: fetcher.get, sitemaps: fetcher.sitemaps, guides: true, ocr: createOcr(), today: new Date().toISOString().slice(0, 10), pages: faculties,
    state: start.state ?? accepted, accepted, previous: start.file ?? EMPTY, registry: start.registry,
    sources: readJson('data/sources/source-registry.json'), rules: scoredRulesBySource(), only,
    explore: argv.includes('--istrazi'), log: (line) => console.error(line),
  });
  const problems = proposalProblems(result.file);
  if (problems.length) throw new Error(`prijedlozi nisu valjani: ${problems.join('; ')}`);
  const names = Object.fromEntries(readUnits().map((u) => [u.id, u.name]));
  const report = renderReport({ ...result, proposals: result.file.proposals, manual: result.file.manual, faculties: result.pages, names });
  // Registar rokova pregled samo cita; u njega pise iskljucivo korak odluke.
  writeResult(ROOT, { pages: { ...pagesFile, faculties: result.pages }, state: result.state, file: result.file, report });
  const groups = Object.entries(result.coverageGroups).map(([k, v]) => `${k} ${v.length}`).join(', ');
  console.log(`izvori: ${JSON.stringify(result.summary.sources)}; prijedlozi ${result.file.proposals.length}; dokumenti ${result.documents.length}; rucno ${result.file.manual.length}; upute ${result.guides.length}; pokrivenost: ${groups}; zahtjeva ${fetcher.requestCount()}; ${Math.round((Date.now() - started) / 1000)} s`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // process.exit: otvorene mrezne veze inace drze proces ziv nakon zadnjeg zapisa.
  main(process.argv.slice(2)).then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
}
