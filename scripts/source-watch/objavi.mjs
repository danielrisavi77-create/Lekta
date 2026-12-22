#!/usr/bin/env node
/**
 * Objava pregleda: jedna grana i jedan nacrt PR-a koji se azurira; ako repo Actionsu ne da otvoriti PR,
 * jedan issue s poveznicom na granu. Nikad ne spaja. Radi u zasebnom poslu s pravom pisanja, bez npm
 * paketa i bez pristupa tudjim stranicama, pa rezultat prethodnog posla prvo provjerava.
 *
 *   node scripts/source-watch/objavi.mjs <mapa s rezultatom>   (GITHUB_TOKEN, GITHUB_REPOSITORY)
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { retciOpisa } from '../agents/pr-lines.mjs';
import { proposalLines, proposalProblems, registryProblems, reportProblems } from './core.mjs';
import { FILES, readUnits, ROOT } from './files.mjs';

export const BRANCH = 'bot/godisnji-pregled';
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
    `Cijeli izvještaj: https://github.com/${repo}/blob/${BRANCH}/${FILES.report}`, `Što napraviti: https://github.com/${repo}/blob/master/docs/GODISNJI_PREGLED.md`, '',
    ...lines, '',
    `Rokovi koje si potvrdio i koji ovim PR-om ulaze u aplikaciju: ${confirmed}.`, '',
    '## 1. Prijedlozi rokova predaje (čekaju tvoju potvrdu)', '', ...proposalLines(file.proposals, (id) => names[id] ?? id), '', section(2, 3),
  ].join('\n');
  return body.length > MAX_BODY ? `${body.slice(0, body.lastIndexOf('\n', MAX_BODY))}\n\nSkraćeno; ostatak je u izvještaju.` : body;
}

/** Otvara ili azurira nacrt PR-a; na odbijanje prelazi na jedan issue. Svaki drugi kvar rusi posao. */
export async function publish({ api, repo, body }) {
  const [owner] = repo.split('/');
  const open = await api('GET', `/repos/${repo}/pulls?state=open&head=${owner}:${encodeURIComponent(BRANCH)}`);
  if (open.status !== 200) throw new Error(`popis PR-ova: HTTP ${open.status}`);
  if (open.data.length) {
    const { status } = await api('PATCH', `/repos/${repo}/pulls/${open.data[0].number}`, { body });
    if (status !== 200) throw new Error(`ažuriranje PR-a: HTTP ${status}`);
    return { kind: 'pr', number: open.data[0].number };
  }
  const created = await api('POST', `/repos/${repo}/pulls`, { title: TITLE, head: BRANCH, base: 'master', body, draft: true });
  if (created.status === 201) return { kind: 'pr', number: created.data.number };
  if (created.status !== 403 && created.status !== 422) throw new Error(`otvaranje PR-a: HTTP ${created.status}`);
  const issueBody = `GitHub Actions u ovom repou ne smije otvoriti PR. Otvori ga jednim klikom: https://github.com/${repo}/compare/master...${BRANCH}?expand=1\n\n${body}`;
  const issues = await api('GET', `/repos/${repo}/issues?state=open&creator=${encodeURIComponent('github-actions[bot]')}&per_page=100`);
  if (issues.status !== 200) throw new Error(`popis issuea: HTTP ${issues.status}`);
  const mine = issues.data.find((i) => i.title === TITLE && !i.pull_request);
  const saved = mine ? await api('PATCH', `/repos/${repo}/issues/${mine.number}`, { body: issueBody }) : await api('POST', `/repos/${repo}/issues`, { title: TITLE, body: issueBody });
  if (saved.status !== 200 && saved.status !== 201) throw new Error(`issue: HTTP ${saved.status}`);
  return { kind: 'issue', number: saved.data.number };
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

function githubApi(token) {
  return async (method, path, payload) => {
    const response = await fetch(`https://api.github.com${path}`, {
      method, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
      body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(30_000),
    });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
}

function readResult(root) {
  const json = (path, fallback) => (existsSync(join(root, path)) ? JSON.parse(readFileSync(join(root, path), 'utf8')) : fallback);
  return {
    pages: json(FILES.pages, null), state: json(FILES.state, null), file: json(FILES.proposals, null), registry: json(FILES.registry, []),
    report: existsSync(join(root, FILES.report)) ? readFileSync(join(root, FILES.report), 'utf8') : '',
  };
}

async function main(dir) {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo } = process.env;
  if (!dir || !token || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) throw new Error('nedostaje mapa rezultata, GITHUB_TOKEN ili GITHUB_REPOSITORY');
  const master = readResult(ROOT);
  const result = readResult(dir);
  const problems = resultProblems({ ...result, masterRegistry: master.registry });
  if (problems.length) throw new Error(`rezultat nije valjan: ${problems.join('; ')}`);
  if (!hasNews(result, master)) { console.log('Nema novosti prema masteru; grana i PR se ne diraju.'); return; }
  for (const path of Object.values(FILES)) if (existsSync(join(dir, path))) copyFileSync(join(dir, path), join(ROOT, path));
  git('add', '--', ...Object.values(FILES));
  const base = git('rev-parse', 'HEAD');
  const remote = git('ls-remote', 'origin', `refs/heads/${BRANCH}`).split(/\s/)[0];
  // Novi vrh ima i stari vrh grane za roditelja, pa grana ide naprijed bez prisilnog guranja.
  if (remote) git('fetch', '--no-tags', 'origin', remote);
  const commit = git('commit-tree', git('write-tree'), ...(remote ? ['-p', remote] : []), '-p', base, '-m', 'chore: refresh yearly source watch');
  git('push', 'origin', `${commit}:refs/heads/${BRANCH}`);
  const pkg = readFileSync(join(ROOT, 'package.json'), 'utf8');
  const lines = retciOpisa({ diffShortstat: git('diff', '--shortstat', base, commit), basePkg: pkg, headPkg: pkg });
  const names = Object.fromEntries(readUnits().map((u) => [u.id, u.name]));
  const done = await publish({ api: githubApi(token), repo, body: buildBody({ ...result, names, lines, repo, confirmed: result.registry.length - master.registry.length }) });
  console.log(`${done.kind === 'pr' ? 'PR' : 'issue'} #${done.number}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
