// scripts/regen-all-core.mjs
//
// Ciste funkcije iza `npm run regen:all`. Odvojene da budu testirljive: sam skript barata
// datotekama, privremenom kopijom stabla i pokretanjem generatora.
//
// ZASTO POSTOJI: pecene projekcije su ulancane (matrica cita closed-loop i real-corpus, ledger cita
// matricu, profile-claims cita ledger, site-stats cita sve to). Kad se dirne jedan izvor, treba
// pokrenuti desetak generatora PRAVIM REDOSLIJEDOM, a pogreska u redoslijedu se vidi tek kao crveni
// vitest nakon punog CI kruga. Jedna naredba s poznatim redoslijedom i dokazom konvergencije
// (drugi prolaz je no-op) brise taj razred krugova.
//
// ODNOS PREMA OSTALIM ALATIMA:
//   projection-freshness  screening po redoslijedu commita (sekunde, lazno pozitivan)
//   projection-verify     sadrzajna presuda po projekciji, jedna po jedna, u worktreeu
//   regen:all             pece SVE redom do fiksne tocke; `--check` samo kaze sto bi se promijenilo
//
// REDOSLIJED I POPIS nisu izmisljeni: projekcije dolaze iz `PROJECTIONS` (isti popis koji cuva
// `projection-registry-coverage`), a generatori koje ta tablica ne pokriva (profilne mape,
// scored-coverage, profile-rules-server, verified-split, katedra pack, python mjerila) dodani su ovdje
// s izlazima izmjerenim citanjem generatora. Nista ne mijenja ono sto generatori proizvode.
import fs from 'node:fs';
import path from 'node:path';
import { PROJECTIONS } from './projection-freshness-core.mjs';
import { classifyArtifact } from './projection-verify-core.mjs';

/**
 * Razina: `fast` ide u rani CI posao (sekunde do par minuta), `heavy` samo u punom `regen:all`
 * i `regen:all --check` bez `--fast`. Razina je izmjerena (vidi docs/agents/REGEN_ALL.md), ne procijenjena.
 */
const FAST = 'fast';
const HEAVY = 'heavy';

/**
 * Poredak je topoloski po stvarnim ulazima generatora. Svaki korak: `id`, `cmd`, `outputs`
 * (datoteke ili direktoriji), `tier`. Ako je `projection` zadan, naredba i izlazi se uzimaju iz
 * `PROJECTIONS`, pa se dva popisa ne mogu razici (cuva ih tests/regen-all.test.ts).
 */
const ORDER = [
  { id: 'verified-split', cmd: 'node scripts/gen-verified-split.mjs', outputs: ['data/profiles/verified-profiles-index.json', 'data/profiles/verified-profiles-heavy.json', 'data/catalog/program-selection.json'], tier: FAST },
  { id: 'profile-runtime-maps', cmd: 'npm run gen-profile-runtime-maps', outputs: ['data/profiles/advisory-map.json', 'data/profiles/repair-map.json'], tier: FAST },
  { id: 'scored-coverage', cmd: 'node scripts/recompute-coverage.mjs', outputs: ['data/coverage/scored-coverage.json'], tier: FAST },
  { id: 'profile-rules-server', cmd: 'npm run gen-profile-rules-server', outputs: ['data/generated/profile-rules-server.json'], tier: FAST },
  { id: 'repair-recipe', projection: 'repair-recipe', extraOutputs: ['docs/generated/repair-recipe.json', 'data/generated/profile-rules-server.json'], tier: FAST },
  { id: 'closed-loop', projection: 'closed-loop', tier: HEAVY },
  { id: 'real-corpus', projection: 'real-corpus', tier: FAST },
  // Matrica PRIJE backloga: backlog cita matricu (CLAUDE.md i projection-freshness-core).
  { id: 'faculty-matrix', projection: 'faculty-matrix', tier: FAST },
  { id: 'real-corpus-backlog', projection: 'real-corpus-backlog', tier: FAST },
  { id: 'repair-coverage', cmd: 'npm run repair-coverage', outputs: ['docs/generated/repair-coverage.json'], tier: FAST },
  { id: 'completion-ledger', projection: 'completion-ledger', tier: FAST },
  { id: 'profile-claims', projection: 'profile-claims', tier: FAST },
  { id: 'site-stats', projection: 'site-stats', extraOutputs: ['data/coverage/unit-kratice.json'], tier: FAST },
  // STANJE cita site-stats, pa ide iza njega.
  { id: 'stanje', projection: 'stanje', tier: FAST },
  { id: 'reconcile-programs', projection: 'reconcile-programs', tier: FAST },
  { id: 'repair-gap', projection: 'repair-gap', tier: FAST },
  { id: 'scored-value-drift', projection: 'scored-value-drift', tier: FAST },
  { id: 'worklist', projection: 'worklist', tier: FAST },
  { id: 'citation-dossiers', projection: 'citation-dossiers', tier: FAST },
  { id: 'synthetic-corpus-manifest', projection: 'synthetic-corpus-manifest', tier: FAST },
  { id: 'repair-net', projection: 'repair-net', tier: FAST },
  { id: 'katedra-pack', cmd: 'npm run pack:katedra', outputs: ['dist-packs/katedra-pack.json', 'dist-packs/katedra-pack.min.json'], tier: FAST },
  // Python mjerila. Deterministicka su, ali CLAUDE.md biljezi da je slijepa regeneracija
  // `scored-quote-audit.json` jednom obrisala cetiri stvarna nalaza: diff ovih datoteka se CITA prije commita.
  { id: 'scored-quote-audit', cmd: 'python scripts/audit_scored_quotes.py', outputs: ['docs/generated/scored-quote-audit.json'], tier: HEAVY },
  { id: 'claim-modality', cmd: 'python scripts/propose_claim_modality.py', outputs: ['docs/generated/claim-modality-proposals.json'], tier: HEAVY },
  { id: 'drift-adjudicate', cmd: 'python scripts/adjudicate_drift.py', outputs: ['docs/generated/drift-adjudication.json'], tier: HEAVY },
];

/** Razrjesava `projection` u naredbu i izlaze iz `PROJECTIONS`. Nepoznata projekcija baca. */
export function buildSteps(projections = PROJECTIONS, order = ORDER) {
  const byId = new Map(projections.map((p) => [p.id, p]));
  return order.map((s) => {
    if (!s.projection) return { id: s.id, cmd: s.cmd, outputs: [...s.outputs], tier: s.tier };
    const p = byId.get(s.projection);
    if (!p) throw new Error(`regen-all: projekcija ${s.projection} ne postoji u PROJECTIONS`);
    return {
      id: s.id,
      cmd: p.regenerate,
      outputs: [...new Set([...p.artifacts, ...(s.extraOutputs ?? [])])],
      tier: s.tier,
    };
  });
}

export const STEPS = buildSteps();

/**
 * Projekcije iz `PROJECTIONS` koje nijedan korak ne pokriva istom naredbom. Prazan popis = cisto.
 * Nova projekcija koja se registrira a ovdje zaboravi bila bi upravo rupa zbog koje alat postoji.
 */
export function uncoveredProjections(projections, steps) {
  return projections
    .filter((p) => !steps.some((s) => s.cmd === p.regenerate && p.artifacts.every((a) => s.outputs.includes(a))))
    .map((p) => p.id);
}

/** Koraci za zadani rezim: `fast` samo brza razina; `only` (popis id-ova) suzava dalje. */
export function selectSteps(steps, { fast = false, only = null } = {}) {
  let out = steps;
  if (fast) out = out.filter((s) => s.tier === FAST);
  if (only) {
    const want = new Set(only);
    const known = new Set(steps.map((s) => s.id));
    const unknown = [...want].filter((id) => !known.has(id));
    if (unknown.length) throw new Error(`regen-all: nepoznat korak: ${unknown.join(', ')}`);
    out = out.filter((s) => want.has(s.id));
  }
  return out;
}

/** Svi izlazi odabranih koraka, bez duplikata (isti izlaz smiju pisati dva koraka). */
export function outputsOf(steps) {
  return [...new Set(steps.flatMap((s) => s.outputs))];
}

/**
 * Sadrzaj izlaza kao Map putanja -> tekst (ili `null` kad ne postoji). Direktorij se razvija u
 * datoteke ispod njega, pa dodana ili uklonjena datoteka izlazi kao razlika.
 */
export function snapshotOutputs(root, outputs) {
  const snap = new Map();
  const walk = (rel) => {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) {
      snap.set(rel, null);
      return;
    }
    if (fs.statSync(abs).isDirectory()) {
      for (const d of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        walk(`${rel}/${d.name}`);
      }
      return;
    }
    snap.set(rel, fs.readFileSync(abs, 'utf8'));
  };
  for (const o of outputs) walk(o);
  return snap;
}

/**
 * Putanje koje se SADRZAJNO razlikuju. EOL i provenijencija (`generatedAt`, `generatedFromCommit`)
 * nisu razlika: inace bi artefakt koji nosi vremensku oznaku bio trajno "zastario" i drugi prolaz
 * nikad ne bi bio no-op. Nedostajuca datoteka na jednoj strani JEST razlika.
 */
export function changedPaths(before, after) {
  const keys = [...new Set([...before.keys(), ...after.keys()])].sort();
  const changed = [];
  for (const k of keys) {
    const a = before.get(k) ?? null;
    const b = after.get(k) ?? null;
    if (a === null && b === null) continue;
    if (a === null || b === null) changed.push(k);
    else if (classifyArtifact(a, b) === 'sadrzaj') changed.push(k);
  }
  return changed;
}

/**
 * Ponavlja prolaze dok jedan nije no-op, najvise `maxPasses`.
 *
 * `runPass()` pokrece sve korake jednom (baca kad korak padne); `snapshot()` cita izlaze.
 * Rezultat: `converged` je istina samo kad je zadnji prolaz proizveo NULA sadrzajnih razlika;
 * `passes` je broj izvedenih prolaza; `unstable` su datoteke koje se mijenjaju i u zadnjem prolazu;
 * `changed` su datoteke koje se razlikuju od POCETNOG stanja (to je ono sto bi se commitalo).
 */
export function converge({ runPass, snapshot, maxPasses = 3 }) {
  const initial = snapshot();
  let prev = initial;
  let passes = 0;
  let unstable = [];
  while (passes < maxPasses) {
    runPass(passes + 1);
    passes += 1;
    const next = snapshot();
    unstable = changedPaths(prev, next);
    prev = next;
    if (unstable.length === 0) {
      return { converged: true, passes, unstable: [], changed: changedPaths(initial, prev), initial, final: prev };
    }
  }
  return { converged: false, passes, unstable, changed: changedPaths(initial, prev), initial, final: prev };
}

/**
 * Datoteke koje se razlikuju od pocetnog stanja SAMO u provenijenciji ili EOL-u vracaju se na
 * pocetni sadrzaj. Bez toga bi svaki `regen:all` ostavio desetak datoteka s novim `generatedAt` u
 * `git status`, a svaki od njih bi bio "izmjena" koja ne mijenja nista.
 * @returns {string[]} putanje koje su vracene
 */
export function restoreCosmetic(root, initial, final) {
  const restored = [];
  for (const [rel, before] of initial) {
    const after = final.get(rel) ?? null;
    if (before === null || after === null || before === after) continue;
    if (classifyArtifact(before, after) !== 'sadrzaj') {
      fs.writeFileSync(path.join(root, rel), before, 'utf8');
      restored.push(rel);
    }
  }
  return restored.sort();
}

/** Ljudski citljiv izvjestaj `--check` moda; `fixCommand` je JEDNA naredba za popravak. */
export function formatCheckReport(result, fixCommand) {
  const lines = [];
  if (result.changed.length === 0 && result.converged) {
    lines.push(`regen:all --check: svi artefakti su svjezi (prolaza: ${result.passes}).`);
    return lines.join('\n');
  }
  if (result.changed.length) {
    lines.push(`regen:all --check: ZASTARJELO ${result.changed.length} datoteka:`);
    for (const f of result.changed) lines.push(`  - ${f}`);
  }
  if (!result.converged) {
    lines.push(`regen:all --check: NIJE KONVERGIRALO u ${result.passes} prolaza; i dalje se mijenjaju:`);
    for (const f of result.unstable) lines.push(`  ~ ${f}`);
    lines.push('Generatori nisu idempotentni ili ovise jedan o drugom u krugu: to je kvar generatora, ne artefakta.');
  } else {
    lines.push('');
    lines.push(`Popravak (jedna naredba, u cistom worktreeu): ${fixCommand}`);
    lines.push('Zatim commitaj navedene datoteke zajedno s izvorom koji ih je pokvario.');
  }
  return lines.join('\n');
}
