import { programSelection } from './program-selection';
import { detectUnitFromCatalog, normalizeForMatch } from '../src/corpus/detect-unit';
import { VERIFIED_PROFILE_REGISTRY } from '../src/profiles/profile-registry';

// Batch analysis has no user to confirm a guessed institution or programme.
const labels = [
  ['graduate', /^diplomski (?:strucni |sveucilisni )?rad(?: br\.\s*\d{1,8}\.?)?$/],
  ['final', /^zavrsni (?:strucni |sveucilisni )?rad(?: br\.\s*\d{1,8}\.?)?$/],
  ['doctoral', /^(?:doktorski rad|doktorska disertacija|disertacija)$/],
  ['specialist', /^(?:sveucilisni )?specijalisticki (?:zavrsni )?rad$/],
  ['seminar', /^seminarski rad$/],
] as const;

export function academicProfile(text: string) {
  const lines = text.slice(0, 1500).split(/\r?\n/).map(normalizeForMatch).filter(Boolean).slice(0, 25)
    .map(line => line.replace(/^z a v r s n i r a d$/, 'zavrsni rad').replace(/^d i p l o m s k i r a d$/, 'diplomski rad'));
  const front = lines.join(' ');
  // These two catalog labels include a parenthetical suffix omitted on covers.
  const institutionText = front
    .replace('veleuciliste s pravom javnosti baltazar zapresic','veleuciliste baltazar zapresic')
    .replace(/sveuciliste u splitu fakultet elektrotehnike, strojarstva i brodogradnje(?! \(fesb\))/, '$& (fesb)')
    .replace(/sveuciliste u splitu sveucilisni odjel za strucne studije(?! \(split\))/, '$& (split)');
  // Historical name, only together with the Osijek university and a final-work marker.
  const legacyOsijek = /josipa jurja strossmayera u osijeku elektrotehnicki fakultet/.test(front);
  if (/\b(?:upute|smjernice|predlozak|obrazac|pravilnik|prijava teme)\b/.test(front)
      || lines.some(line => /\bime i prezime\b/.test(line) && !(lines.some(prev => /^zavrsni rad(?: br\. \d+)?$/.test(prev)) && /^ime i prezime:\s*\p{L}{2,}(?:[ -]\p{L}{2,})+$/u.test(line))))
    return { skip: 'administrative-or-template' };
  const types = labels.filter(([, pattern]) => lines.some(line => pattern.test(line)));
  if (types.length !== 1) {
    const detected = detectUnitFromCatalog(institutionText);
    return { skip: 'unclear-work-type',
      ...(detected && detected.resolvedBy !== 'zagreb-default' && { unitId: detected.unitId, program: programSelection(detected.unitId, lines, []).program }) };
  }
  const workType = types[0][0];
  const unit = legacyOsijek && workType === 'final'
    ? { unitId: 'ferit', resolvedBy: 'university' } : detectUnitFromCatalog(institutionText);
  if (!unit || unit.resolvedBy === 'zagreb-default') return { skip: 'unclear-institution', workType };
  const unitId = unit.unitId;
  const candidates = VERIFIED_PROFILE_REGISTRY.filter(p =>
    p.unitId === unitId && p.workTypes.some(t => t === workType));
  if (unitId === 'bak' && workType === 'seminar' && !candidates.length)
    return { profileId:'bak-seminarski', unitId, workType, diagnosticOnly:true };
  // Include partial profiles when testing ambiguity. A verified sibling cannot stand in for one.
  const { program, ambiguous } = programSelection(unitId, lines, candidates.flatMap(p => p.programs));
  if (ambiguous) return { skip: 'ambiguous-program', unitId, workType };
  const matches = candidates.filter(p => program && p.programs.includes(program));
  // One programme-specific, partial profile is usable for diagnostic analysis only.
  const only = candidates.length === 1 ? candidates[0] : undefined;
  if (program && only?.status === 'partial' && ['fer','foi','ferit','fesb','oss'].includes(unitId)) {
    return { profileId: only.id, unitId, workType, program, diagnosticOnly: true };
  }
  if (matches.length !== 1 || matches[0].status !== 'verified') {
    // A review hint must never populate profileId, which authorizes automatic analysis.
    const options = matches.length ? matches : candidates;
    const review = options.length === 1 ? options[0] : undefined;
    return {
      skip: 'no-unique-verified-program', unitId, workType, ...(program && {program}),
      ...(review && { reviewProfileId: review.id, reviewProfileStatus: review.status }),
    };
  }
  return { profileId: matches[0].id, unitId, workType, program };
}
