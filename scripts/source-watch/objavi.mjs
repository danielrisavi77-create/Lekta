#!/usr/bin/env node
/**
 * Objava pregleda: jedna grana i jedan nacrt PR-a koji se azurira; ako repo Actionsu ne da otvoriti PR,
 * jedan issue s poveznicom na granu. Nikad ne spaja. Radi u zasebnom poslu s pravom pisanja, bez npm
 * paketa i bez pristupa tudjim stranicama, pa rezultat prethodnog posla prvo provjerava.
 *
 *   node scripts/source-watch/objavi.mjs <mapa s polaz/ i novo/>   objavi tjedni krug
 *   node scripts/source-watch/objavi.mjs --odluka                  provedi odluku iz POTVRDI, ODBIJ i PROGRAM
 *   (GITHUB_TOKEN, GITHUB_REPOSITORY)
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { retciOpisa } from '../agents/pr-lines.mjs';
import { mergeResults, proposalLines, proposalProblems, registryProblems, reportAfterDecision, reportProblems, SECTION_1 } from './core.mjs';
import { FILES, readResult, readUnits, ROOT, writeResult } from './files.mjs';
import { gitIn, readBranch, REF } from './grana.mjs';
import { applyDecision } from './odluka.mjs';

const BRANCH = REF.replace('refs/heads/', '');
const TITLE = 'Godišnji pregled službenih izvora';
const MAX_BODY = 60_000;

/** Sto se u rezultatu ne smije objaviti; prazan popis = u redu. */
export function resultProblems({ file, registry, masterRegistry, report }) {
  return [...proposalProblems(file), ...registryProblems(masterRegistry, registry), ...reportProblems(report)];
}

function facts({ pages, state, file, registry }) {
  return new Set([
    ...Object.entries(state?.sources ?? {}).filter(([, x]) => x.status !== 'isto').map(([id, x]) => ['izvor', id, x.status, x.sha ?? null]),
    ...Object.values(state?.pages ?? {}).flatMap((p) => p.documents.map((d) => ['dokument', d.url])),
    ...Object.keys(state?.documents ?? {}).map((url) => ['dokument', url]),
    ...Object.entries(state?.guides ?? {}).filter(([, x]) => x.kind).map(([url]) => ['upute', url]),
    ...Object.entries(pages?.faculties ?? {}).flatMap(([id, e]) => e.pages.map((p) => ['stranica', id, p.url, p.status])),
    ...(file?.proposals ?? []).map((p) => ['prijedlog', p.id]),
    ...(file?.rejectedIds ?? []).map((id) => ['odbijeno', id]),
    ...(registry ?? []).map((e) => ['rok', e]),
  ].map((x) => JSON.stringify(x)));
}

/**
 * Ima li rezultat ista cega na masteru nema. Zaglavlja posluzitelja, datum pregleda i ono sto je samo
 * trenutacno nedostupno nisu novost, inace bi mirna godina svaki tjedan otvorila prazan PR.
 */
export function hasNews(result, master) {
  const known = facts(master);
  return [...facts(result)].some((fact) => !known.has(fact));
}

export function buildBody({ file, report, names, lines, repo, confirmed }) {
  const section = (from, to) => { const a = report.indexOf(`\n## ${from}. `); const b = report.indexOf(`\n## ${to}. `); return a < 0 || b < a ? '' : report.slice(a, b).trim(); };
  const body = [
    'Tjedni pregled službenih stranica fakulteta. Ništa od ovoga nije u aplikaciji dok ovaj PR ne spojiš.', '',
    `Cijeli izvještaj: <https://github.com/${repo}/blob/${BRANCH}/${FILES.report}>`, `Što napraviti: <https://github.com/${repo}/blob/master/docs/GODISNJI_PREGLED.md>`, '',
    ...lines, '',
    `Rokovi koje si potvrdio i koji ovim PR-om ulaze u aplikaciju: ${confirmed}.`, '',
    SECTION_1, '', ...proposalLines(file.proposals, (id) => names[id] ?? id), '', section(2, 3),
  ].join('\n');
  const problems = reportProblems(body);
  if (problems.length) throw new Error(`opis PR-a: ${problems.join('; ')}`);
  return body.length > MAX_BODY ? `${body.slice(0, body.lastIndexOf('\n', MAX_BODY))}\n\nSkraćeno; ostatak je u izvještaju.` : body;
}

/** Otvara ili azurira nacrt PR-a; na odbijanje prelazi na jedan issue. Svaki drugi kvar rusi posao. */
export async function publish({ api, repo, body, branch = BRANCH, title = TITLE }) {
  const [owner] = repo.split('/');
  const update = async () => {
    const open = await api('GET', `/repos/${repo}/pulls?state=open&head=${owner}:${encodeURIComponent(branch)}`);
    if (open.status !== 200) throw new Error(`popis PR-ova: HTTP ${open.status}`);
    if (!open.data.length) return null;
    const { status } = await api('PATCH', `/repos/${repo}/pulls/${open.data[0].number}`, { body });
    if (status !== 200) throw new Error(`ažuriranje PR-a: HTTP ${status}`);
    return { kind: 'pr', number: open.data[0].number };
  };
  const existing = await update();
  if (existing) return existing;
  const created = await api('POST', `/repos/${repo}/pulls`, { title, head: branch, base: 'master', body, draft: true });
  if (created.status === 201) return { kind: 'pr', number: created.data.number };
  if (created.status !== 403 && created.status !== 422) throw new Error(`otvaranje PR-a: HTTP ${created.status}`);
  // Odluka i tjedni krug mogu istodobno otvarati PR; drugi dobije 422 i azurira prvi.
  const raced = created.status === 422 ? await update() : null;
  if (raced) return raced;
  const issueBody = `GitHub Actions u ovom repou ne smije otvoriti PR. Otvori ga jednim klikom: <https://github.com/${repo}/compare/master...${branch}?expand=1>\n\n${body}`;
  const issues = await api('GET', `/repos/${repo}/issues?state=open&creator=${encodeURIComponent('github-actions[bot]')}&per_page=100`);
  if (issues.status !== 200) throw new Error(`popis issuea: HTTP ${issues.status}`);
  const mine = issues.data.find((i) => i.title === title && !i.pull_request);
  const saved = mine ? await api('PATCH', `/repos/${repo}/issues/${mine.number}`, { body: issueBody }) : await api('POST', `/repos/${repo}/issues`, { title, body: issueBody });
  if (saved.status !== 200 && saved.status !== 201) throw new Error(`issue: HTTP ${saved.status}`);
  return { kind: 'issue', number: saved.data.number };
}

export function githubApi(token) {
  return async (method, path, payload) => {
    const response = await fetch(`https://api.github.com${path}`, {
      method, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
      body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(30_000),
    });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
}

/** Commit s datotekama pregleda nad masterom; stari vrh grane je roditelj, pa grana ide naprijed bez prisile. */
function commitOn(git, tip, result) {
  const dir = mkdtempSync(join(tmpdir(), 'pregled-'));
  // Vlastiti indeks: radno stablo i indeks repoa ostaju netaknuti.
  const own = { GIT_INDEX_FILE: join(dir, 'index') };
  try {
    writeResult(dir, result);
    git.run(['read-tree', 'HEAD'], [0], own);
    for (const path of Object.values(FILES)) {
      const blob = git.text('hash-object', '-w', '--no-filters', join(dir, path));
      git.run(['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`], [0], own);
    }
    const tree = git.run(['write-tree'], [0], own).out.trim();
    return git.text('commit-tree', tree, ...(tip ? ['-p', tip] : []), '-p', git.text('rev-parse', 'HEAD'), '-m', 'chore: refresh yearly source watch');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/**
 * Izracun nad svjezim stanjem grane i guranje. Ako je netko u meduvremenu pomaknuo granu, guranje je
 * odbijeno i sve se racuna ponovno, pa ni odluka ni rucna oznaka stranice ne moze nestati.
 */
export function pushResult({ git, compute, attempts = 5 }) {
  for (let attempt = 1; ; attempt += 1) {
    const { tip, master, view } = readBranch(git);
    const result = compute(view);
    const problems = resultProblems({ ...result, masterRegistry: master.registry });
    if (problems.length) throw new Error(`rezultat nije valjan: ${problems.join('; ')}`);
    if (!hasNews(result, master)) return { commit: null, result, master };
    const commit = commitOn(git, tip, result);
    const pushed = git.run(['push', '--porcelain', 'origin', `${commit}:${REF}`], [0, 1]);
    if (pushed.code === 0) return { commit, result, master };
    // Samo pomaknuta grana je razlog za novi pokusaj; zabrana ili kvar odmah ruse posao.
    if (!/rejected|failed to update ref|cannot lock ref/.test(pushed.out) || attempt >= attempts) throw new Error(`guranje grane nije uspjelo: ${pushed.out.trim()}`);
  }
}

/** Novi krug na trenutacno stanje grane. Rokovi dolaze samo s grane: krug ih ne smije donijeti. */
export function weeklyResult({ start, found, names }) {
  const extra = found.registry.filter((e) => !start.registry.some((x) => JSON.stringify(x) === JSON.stringify(e)));
  if (extra.length) throw new Error('krug donosi rok koji nije došao iz koraka odluke');
  return (view) => {
    const merged = mergeResults(start, view, { ...found, registry: [] });
    return { ...merged, report: reportAfterDecision(merged.report, merged.file.proposals, (id) => names[id] ?? id) };
  };
}

async function main(argument) {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, POTVRDI, ODBIJ, PROGRAM } = process.env;
  if (!argument || !token || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) throw new Error('nedostaje mapa rezultata, GITHUB_TOKEN ili GITHUB_REPOSITORY');
  const units = readUnits();
  const names = Object.fromEntries(units.map((u) => [u.id, u.name]));
  const git = gitIn(ROOT);
  const compute = argument === '--odluka'
    ? (view) => { const { result, summary } = applyDecision(view, { confirm: POTVRDI, reject: ODBIJ, program: PROGRAM }, units); console.log(summary); return result; }
    : weeklyResult({ start: readResult(join(argument, 'polaz')), found: readResult(join(argument, 'novo')), names });
  const { commit, result, master } = pushResult({ git, compute });
  if (!commit) { console.log('Nema novosti prema masteru; grana i PR se ne diraju.'); return; }
  const pkg = git.run(['show', 'HEAD:package.json']).out;
  const lines = retciOpisa({ diffShortstat: git.text('diff', '--shortstat', 'HEAD', commit), basePkg: pkg, headPkg: pkg });
  const body = buildBody({ ...result, names, lines, repo, confirmed: result.registry.length - master.registry.length });
  // Tko je granu pomaknuo nakon nas, opisat ce i nase promjene.
  if (git.text('ls-remote', 'origin', REF).split(/\s/)[0] !== commit) { console.log('Grana je u međuvremenu osvježena; opis piše noviji posao.'); return; }
  const done = await publish({ api: githubApi(token), repo, body });
  console.log(`${done.kind === 'pr' ? 'PR' : 'issue'} #${done.number}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
