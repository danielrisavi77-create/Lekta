/**
 * Gard oznake izdanja (.github/workflows/release-tag.yml, L4 DAN-1627). Presuda nad PARSIRANIM YAML-om:
 *   1. okidaci su samo `workflow_run` na zavrsen `check` na masteru i `workflow_dispatch`;
 *   2. workflow ima samo `contents: read`, a `contents: write` ima jedino job `tag`;
 *   3. job se vrti samo na USPJESAN `check` iz pusha u master ili na vlasnikov dispatch;
 *   4. prije plana: commit na origin/master, zeleni `check` run iz pusha na tom SHA-u, i commit je
 *      potomak zadnjeg taga; plan racuna scripts/release-tag.mjs, a tag ide samo kad plan da tag;
 *   5. checkout bez spremljenih vjerodajnica;
 *   6. paketi pravila (L3, scripts/rule-packages.mjs nad OZNACENIM commitom) i njihov upload kao
 *      asset releasea dolaze NAKON stvaranja releasea i samo kad plan da tag.
 * Baseline je u tests/release-tag.test.ts, mutacije u tests/gate-mutations-release-tag.test.ts.
 */
import { join } from 'node:path';
import { parse } from 'yaml';

export const RELEASE_TAG_WORKFLOW_PATH = join(import.meta.dirname, '..', '..', '.github', 'workflows', 'release-tag.yml');

interface Step { name?: string; id?: string; if?: string; run?: string; uses?: string; with?: Record<string, unknown> }
interface Job { if?: string; permissions?: Record<string, string> | string; steps?: Step[] }
interface Workflow { on?: unknown; permissions?: Record<string, string> | string; jobs?: Record<string, Job> }

const OWNER = "github.actor == 'danielrisavi77-create'";
const TRIGGERING_OWNER = "github.triggering_actor == 'danielrisavi77-create'";

/** Faze redom kojim moraju doci; prepoznaju se po naredbi, ne po imenu koraka. */
const PHASES: { id: string; test: (run: string) => boolean }[] = [
  { id: 'master', test: (r) => /\bgit merge-base --is-ancestor "\$sha" origin\/master\b/.test(r) },
  { id: 'check', test: (r) => /actions\/workflows\/check\.yml\/runs\?head_sha=\$SHA&event=push&status=success/.test(r) && /-gt 0 \]/.test(r) },
  { id: 'potomak', test: (r) => /\bgit merge-base --is-ancestor "\$last" "\$SHA"/.test(r) },
  { id: 'plan', test: (r) => /\bnode scripts\/release-tag\.mjs plan --sha "\$SHA"/.test(r) },
  { id: 'tag', test: (r) => /\bgh api -X POST "repos\/\$REPO\/git\/refs"/.test(r) },
  { id: 'release', test: (r) => /\bgh api -X POST "repos\/\$REPO\/releases"/.test(r) },
  { id: 'paketi', test: (r) => /\bgit worktree add --detach "\$RUNNER_TEMP\/izvor" "\$SHA"/.test(r) && /\bnode scripts\/rule-packages\.mjs --lekta "\$RUNNER_TEMP\/izvor"/.test(r) && /--commit "\$SHA"/.test(r) },
  { id: 'upload', test: (r) => /\bgh release upload "\$TAG"[^\n]*paketi\.tar\.gz[^\n]*manifest\.json/.test(r) },
];

function flat(s: string | undefined): string {
  return (s ?? '').replace(/\s+/g, ' ').trim();
}

export function releaseTagWorkflowProblems(text: string): string[] {
  const out: string[] = [];
  const wf = parse(text) as Workflow;
  const on = wf.on && typeof wf.on === 'object' ? (wf.on as Record<string, unknown>) : {};
  const keys = Object.keys(on).sort();
  if (keys.join(',') !== 'workflow_dispatch,workflow_run') out.push(`okidaci nisu samo workflow_run i workflow_dispatch: ${keys.join(',')}`);
  const run = on.workflow_run as { workflows?: unknown; types?: unknown; branches?: unknown } | undefined;
  if (!run || JSON.stringify(run.workflows) !== '["check"]' || JSON.stringify(run.types) !== '["completed"]'
    || JSON.stringify(run.branches) !== '["master"]') {
    out.push('workflow_run nije zavrsen check na masteru');
  }

  if (JSON.stringify(wf.permissions) !== '{"contents":"read"}') out.push('workflow nema samo contents: read');
  const jobs = wf.jobs ?? {};
  for (const [name, job] of Object.entries(jobs)) {
    if (name !== 'tag' && job.permissions !== undefined) out.push(`job ${name} trazi vlastita prava`);
  }
  const job = jobs.tag;
  if (!job) return [...out, 'job tag ne postoji'];
  if (JSON.stringify(job.permissions) !== '{"contents":"write"}') out.push('job tag nema tocno contents: write');

  const cond = flat(job.if);
  const runBranch = ["github.event_name == 'workflow_run'", "github.event.workflow_run.conclusion == 'success'",
    "github.event.workflow_run.event == 'push'", "github.event.workflow_run.head_branch == 'master'"];
  const dispatchBranch = ["github.event_name == 'workflow_dispatch'", OWNER, TRIGGERING_OWNER];
  const parts = cond.split(' || ');
  if (parts.length !== 2 || !runBranch.every((c) => parts[0].includes(c)) || !dispatchBranch.every((c) => parts[1].includes(c))) {
    out.push('job tag se ne vrti samo na zeleni check iz pusha u master ili vlasnikov dispatch');
  }

  const steps = job.steps ?? [];
  const checkout = steps.find((s) => (s.uses ?? '').startsWith('actions/checkout@'));
  if (!checkout || checkout.with?.['persist-credentials'] !== false) out.push('checkout sprema vjerodajnice');

  const runs = steps.map((s) => s.run ?? '');
  let last = -1;
  for (const phase of PHASES) {
    // Faza je KORAK; release i tag dijele korak, pa "prije prethodne" znaci raniji korak.
    const at = runs.findIndex((r) => phase.test(r));
    if (at < 0) { out.push(`nema faze ${phase.id}`); continue; }
    if (at < last) out.push(`faza ${phase.id} dolazi prije prethodne`);
    last = Math.max(last, at);
  }
  const tagStep = steps.find((s) => PHASES[4].test(s.run ?? ''));
  if (tagStep && flat(tagStep.if) !== "steps.plan.outputs.tag != ''") out.push('tag se stavlja i kad plan ne da tag');
  const packStep = steps.find((s) => PHASES[6].test(s.run ?? ''));
  if (packStep && flat(packStep.if) !== "steps.plan.outputs.tag != ''") out.push('paketi pravila se objavljuju i kad plan ne da tag');
  return out;
}
