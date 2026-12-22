#!/usr/bin/env node
// scripts/release-inputs.mjs
//
// Prvi korak objave jednim gumbom (.github/workflows/release.yml): su li ulazi workflowa valjani
// PRIJE nego ista ode van.
//
// Ulazi dolaze iz `workflow_dispatch` forme i iz GitHub environmenta, dakle od covjeka koji tipka.
// Popis funkcija ide u ljusku nerazdvojen (`supabase functions deploy $RELEASE_FUNCTIONS`), pa ime
// mora biti postojeci direktorij u supabase/functions, ne proizvoljan tekst. Commit mora biti
// upravo ono sto je checkoutano i mora biti na masteru: objava grane ili tudjeg commita nije
// "malo drukcija objava", nego objava koda koji nitko nije pregledao.
//
// Izlaz: 0 = ulazi valjani; 1 = barem jedan problem (svi se ispisuju odjednom).

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { changedFunctions, declaredVerifyJwt } from './release-functions.mjs';

/**
 * Migracije bez kojih funkcija u objavi ne radi. Ulaz `migrations` ih smije prosiriti, ali ne i
 * izostaviti (Codex na #339): bez 0209 `repair-docx` vraca 503 na svaki popravak, a bez 0207
 * `create-checkout` cita stupce i proizvode koji ne postoje.
 */
export const REQUIRED_MIGRATIONS = {
  'repair-docx': ['0209_repair_limit_po_korisniku'],
  'create-checkout': ['0207_monetizacija_v1'],
};

/**
 * Funkcije koje s klijentom dijele ugovor o privoli (`termsVersion`): svaka objava ih nosi obje,
 * inace novi klijent ode van uz stare funkcije i smoke prolazi na njihovom 401 (Codex na #339).
 */
export const CONTRACT_FUNCTIONS = ['repair-docx', 'create-checkout'];

/**
 * `profile-rules` nosi peceni skup pravila, a klijent odbija bodovati po skupu druge verzije
 * (src/report/profile-rules-client.ts). Objava klijenta bez nje spustila bi sve na opcu provjeru.
 */
export const RULES_FUNCTION = 'profile-rules';

/**
 * Kanonski ciljevi objave. Environment varijable moraju se poklopiti s njima, pa kopiran ili
 * pogresno uredjen environment ne moze objaviti na krivi projekt ili site (Codex na #339).
 * Produkcijski ref se uz to cita iz src/config/deployment.ts, jer ga klijent odande uzima.
 */
export const TARGETS = {
  staging: {
    projectRef: 'bnyemcnsphlitjradrst',
    netlifySiteId: 'f432ae00-c4f6-4ded-8c22-d4b71c7b8687',
    siteOrigin: 'https://lekta-staging.netlify.app',
  },
  production: {
    projectRef: 'zrrjttizjyfcxmcpgzml',
    netlifySiteId: '1e7526f5-7f0a-480e-8589-d79ee91ff7b0',
    siteOrigin: 'https://lekta.hr',
  },
};

/** Tvrdnje `ref` i `role` iz Supabase anon JWT-a; null ako kljuc nije citljiv JWT. */
export function anonKeyClaims(key) {
  const part = String(key ?? '').split('.')[1];
  if (!part) return null;
  try {
    const c = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return { ref: String(c?.ref ?? ''), role: String(c?.role ?? '') };
  } catch {
    return null;
  }
}

/**
 * Presuda nad odgovorom `GET /auth/v1/settings` s anon kljucem: tvrdnje u JWT-u su samo nepotpisan
 * tekst, a potpis provjerava tek projekt (Codex na #339). 200 je valjan kljuc, sve drugo pad.
 */
export function anonKeyLiveProblem(status, keyName, ref) {
  if (status === 200) return null;
  if (status === null) return `${keyName}: projekt ${ref} nije odgovorio (NE ZNAM)`;
  return `${keyName}: projekt ${ref} odbija kljuc (HTTP ${status})`;
}

/** Produkcijski anon kljuc iz izvora klijenta (src/config/deployment.ts). */
export function canonicalProductionAnonKey(deploymentTs) {
  const m = /PRODUCTION_SUPABASE_ANON_KEY =\s*'([A-Za-z0-9._-]+)'/.exec(deploymentTs);
  return m ? m[1] : null;
}

/** Kanonski produkcijski Supabase ref iz izvora klijenta (src/config/deployment.ts). */
export function canonicalProductionRef(deploymentTs) {
  const m = /PRODUCTION_SUPABASE_URL = 'https:\/\/([a-z0-9]{20})\.supabase\.co'/.exec(deploymentTs);
  return m ? m[1] : null;
}

/** Popis problema nad vec prikupljenim cinjenicama; prazan popis znaci valjano. */
export function releaseInputProblems(f) {
  const out = [];
  if (!/^[0-9a-f]{40}$/.test(f.sha)) out.push(`sha "${f.sha}" nije 40-znamenkasti commit malim slovima`);
  else {
    if (f.head !== f.sha) out.push(`checkoutan je ${f.head}, a trazen ${f.sha}`);
    if (!f.onMaster) out.push(`commit ${f.sha} nije na origin/master`);
  }
  const fns = f.functions.split(/\s+/).filter(Boolean);
  if (fns.length === 0) out.push('popis funkcija je prazan');
  for (const fn of fns) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(fn) || fn === '_shared' || !f.functionDirs.includes(fn)) {
      out.push(`funkcija "${fn}" ne postoji u supabase/functions`);
    }
  }
  const migs = f.migrations.split(/[\s,]+/).filter(Boolean);
  if (migs.length === 0) out.push('popis migracija je prazan');
  for (const m of migs) {
    if (!f.migrationFiles.includes(`${m}.sql`)) out.push(`migracija "${m}" ne postoji u supabase/migrations`);
  }
  for (const fn of fns) {
    for (const m of REQUIRED_MIGRATIONS[fn] ?? []) {
      if (!migs.includes(m)) out.push(`funkcija "${fn}" trazi migraciju "${m}", a nije u popisu migracija`);
    }
  }
  for (const fn of CONTRACT_FUNCTIONS) {
    if (!fns.includes(fn)) out.push(`objava mora nositi funkciju "${fn}" (dijeli ugovor o privoli s klijentom)`);
  }
  if (!fns.includes(RULES_FUNCTION)) {
    out.push(`objava mora nositi funkciju "${RULES_FUNCTION}" (skup pravila mora biti iz istog commita kao klijent)`);
  }
  // Bez izricite vrijednosti CLI deployu namece `verify_jwt = true` i tiho zatvori javni endpoint.
  for (const fn of fns) {
    if (f.functionDirs.includes(fn) && !f.verifyJwt.has(fn)) out.push(`funkcija "${fn}" nema izricit verify_jwt u supabase/config.toml`);
  }
  // Popis mora pokriti svaku funkciju ciji se paket razlikuje od onoga sto cilj i produkcija sada vrte.
  // Iznimka je samo funkcija koje na produkciji NEMA (izmjereno 404): ondje nema stare verzije, a njezino
  // prvo ukljucivanje je zasebna odluka vlasnika, ne nuspojava objave.
  for (const b of f.baselines) {
    if (!b.changed) {
      out.push(`NE ZNAM: ${b.problem}`);
      continue;
    }
    for (const c of b.changed.filter((x) => !fns.includes(x.fn) && !f.notInProduction.includes(x.fn))) out.push(`funkcija "${c.fn}" promijenjena je od ${b.commit.slice(0, 12)} (${b.origin}), a nije u popisu: ${c.because}`);
  }
  const t = TARGETS[f.target];
  if (!t) {
    out.push(`nepoznat cilj objave "${f.target}"`);
    return out;
  }
  // Produkcijski klijent NE cita SUPABASE_PROJECT_REF nego kanonski ref iz src/config/deployment.ts.
  // Krivi ref bi zato objavio funkcije na drugi projekt, a klijent na produkciju (Codex na #339).
  if (f.target === 'production') {
    if (!f.canonicalProdRef) out.push('kanonski produkcijski ref nije procitan iz src/config/deployment.ts');
    else if (f.canonicalProdRef !== t.projectRef) out.push(`src/config/deployment.ts cilja ${f.canonicalProdRef}, a TARGETS.production ${t.projectRef}`);
  }
  if (f.projectRef !== t.projectRef) out.push(`vars.SUPABASE_PROJECT_REF "${f.projectRef}" nije kanonski ${f.target} ref ${t.projectRef}`);
  if (f.netlifySiteId !== t.netlifySiteId) out.push(`vars.NETLIFY_SITE_ID "${f.netlifySiteId}" nije kanonski ${f.target} site ${t.netlifySiteId}`);
  if (f.siteOrigin !== t.siteOrigin) out.push(`vars.SITE_ORIGIN "${f.siteOrigin}" nije kanonski ${f.target} origin ${t.siteOrigin}`);
  // Klijent s kljucem drugog projekta prolazi smoke (koji kljuc ne koristi), a prijava i svaki
  // upit iz preglednika padaju (Codex na #339). Staging kljuc dolazi iz vars, produkcijski iz izvora.
  const keyName = f.target === 'production' ? 'PRODUCTION_SUPABASE_ANON_KEY u src/config/deployment.ts' : 'vars.SUPABASE_ANON_KEY';
  const claims = anonKeyClaims(f.target === 'production' ? f.prodAnonKey : f.anonKey);
  if (!claims) out.push(`${keyName} nije citljiv Supabase anon JWT`);
  else if (claims.ref !== t.projectRef || claims.role !== 'anon') {
    out.push(`${keyName} pripada ${claims.ref || '?'} (${claims.role || '?'}), a ne anon kljucu ${t.projectRef}`);
  }
  return out;
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
}

function isOnMaster(sha) {
  if (!/^[0-9a-f]{40}$/.test(sha)) return false;
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', sha, 'origin/master'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Sto se promijenilo od commita koji `origin` sada posluzuje. Neprocitan commit je NE ZNAM, dakle pad:
 * bez njega se ne zna koje funkcije zaostaju. Provjerava se i produkcija dok se objavljuje na staging,
 * da popis koji ne valja padne prije ijednog deploya, a ne tek nakon odobrenja.
 */
async function baselineOf(origin, root, sha, toml) {
  let commit = null;
  try {
    const res = await fetch(`${origin}/build-info.json?objava=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) commit = String((await res.json())?.commit ?? '');
  } catch {
    commit = null;
  }
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) return { origin, problem: `commit koji posluzuje ${origin} nije procitan (build-info.json)` };
  try {
    const changedFiles = git(['-c', 'core.quotepath=off', 'diff', '--name-only', '--no-renames', commit, sha]).split('\n').filter(Boolean);
    const baselineToml = git(['show', `${commit}:supabase/config.toml`]);
    return { origin, commit, changed: changedFunctions({ root, changedFiles, baselineToml, toml }) };
  } catch {
    return { origin, problem: `usporedba s ${commit.slice(0, 12)} (${origin}) nije uspjela; commita nema u povijesti ovog klona` };
  }
}

/** Funkcije koje produkcijski projekt nema: gateway na `OPTIONS` vraca 404. Bez odgovora = smatra se da postoji. */
async function absentInProduction(names) {
  const absent = await Promise.all(names.map(async (fn) => {
    try {
      return (await fetch(`https://${TARGETS.production.projectRef}.supabase.co/functions/v1/${fn}`, { method: 'OPTIONS' })).status === 404;
    } catch {
      return false;
    }
  }));
  return names.filter((_, i) => absent[i]);
}

async function main() {
  const root = process.cwd();
  const fnDir = join(root, 'supabase', 'functions');
  const deploymentTs = readFileSync(join(root, 'src', 'config', 'deployment.ts'), 'utf8');
  // Bez normalizacije: isti RELEASE_SHA ide kasnije u `--expect-commit`, koji usporedjuje doslovno.
  const sha = process.env.RELEASE_SHA ?? '';
  const toml = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8');
  const target = (process.env.RELEASE_TARGET ?? '').trim();
  const origins = [...new Set([TARGETS[target]?.siteOrigin, TARGETS.production.siteOrigin].filter(Boolean))];
  const baselines = await Promise.all(origins.map((o) => baselineOf(o, root, sha, toml)));
  const listed = (process.env.RELEASE_FUNCTIONS ?? '').split(/\s+/);
  const unlisted = [...new Set(baselines.flatMap((b) => (b.changed ?? []).map((c) => c.fn)))].filter((fn) => !listed.includes(fn));
  const notInProduction = await absentInProduction(unlisted);
  if (notInProduction.length > 0) console.log(`[release-inputs] Promijenjene, ali ih produkcija nema i ne idu uz objavu: ${notInProduction.join(', ')}`);
  const facts = {
    sha,
    head: git(['rev-parse', 'HEAD']),
    onMaster: isOnMaster(sha),
    functions: process.env.RELEASE_FUNCTIONS ?? '',
    migrations: process.env.RELEASE_MIGRATIONS ?? '',
    functionDirs: readdirSync(fnDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(fnDir, d.name, 'index.ts')))
      .map((d) => d.name),
    migrationFiles: readdirSync(join(root, 'supabase', 'migrations')),
    projectRef: (process.env.PROJECT_REF ?? '').trim(),
    siteOrigin: (process.env.SITE_ORIGIN ?? '').trim(),
    netlifySiteId: (process.env.NETLIFY_SITE_ID ?? '').trim(),
    target,
    verifyJwt: declaredVerifyJwt(toml),
    baselines,
    notInProduction,
    canonicalProdRef: canonicalProductionRef(deploymentTs),
    anonKey: (process.env.SUPABASE_ANON_KEY ?? '').trim(),
    prodAnonKey: canonicalProductionAnonKey(deploymentTs),
  };
  const problems = releaseInputProblems(facts);
  if (problems.length > 0) {
    for (const p of problems) console.error(`[release-inputs] ${p}`);
    process.exit(1);
  }
  const keyName = facts.target === 'production' ? 'PRODUCTION_SUPABASE_ANON_KEY' : 'vars.SUPABASE_ANON_KEY';
  const key = facts.target === 'production' ? facts.prodAnonKey : facts.anonKey;
  let status = null;
  try {
    const res = await fetch(`https://${facts.projectRef}.supabase.co/auth/v1/settings`, { headers: { apikey: key } });
    status = res.status;
  } catch {
    status = null;
  }
  const live = anonKeyLiveProblem(status, keyName, facts.projectRef);
  if (live) {
    console.error(`[release-inputs] ${live}`);
    process.exit(1);
  }
  console.log(`[release-inputs] OK: ${sha} na masteru; funkcije: ${facts.functions.trim()}; cilj ${facts.projectRef}, ${facts.siteOrigin}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
