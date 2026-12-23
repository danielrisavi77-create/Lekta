/** Primjena odluke na jedan skup datoteka pregleda; koriste je lokalna naredba i posao na GitHubu. */
import { decide, reportAfterDecision } from './core.mjs';

const listOf = (value) => (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export function applyDecision(view, { confirm, reject, program }, units) {
  const confirmIds = listOf(confirm);
  const rejectIds = listOf(reject);
  const programId = program?.trim() || null;
  const bad = [...confirmIds, ...rejectIds].filter((id) => !/^[a-z0-9-]{2,80}$/.test(id));
  if (bad.length) throw new Error(`oznaka nije ispravna: ${JSON.stringify(bad)}`);
  const decided = decide({ file: view.file, registry: view.registry, confirmIds, rejectIds, programId });
  if (programId) {
    // Program vrijedi za jedan fakultet i mora biti doslovno iz kataloga, inace ga aplikacija nikad ne bi nasla.
    const faculties = new Set(decided.registry.slice(view.registry.length).map((e) => e.facultyId));
    const unit = faculties.size === 1 ? units.find((u) => faculties.has(u.id)) : null;
    if (!unit?.programs?.includes(programId)) throw new Error(`program nije u katalogu tog fakulteta: ${JSON.stringify(programId)}`);
  }
  const names = Object.fromEntries(units.map((u) => [u.id, u.name]));
  const report = reportAfterDecision(view.report, decided.file.proposals, (id) => names[id] ?? id);
  const rejected = decided.file.rejectedIds.length - view.file.rejectedIds.length;
  return {
    result: { ...view, ...decided, report },
    summary: `potvrđeno ${view.file.proposals.length - decided.file.proposals.length - rejected}, odbijeno ${rejected}, čeka ${decided.file.proposals.length}`,
  };
}
