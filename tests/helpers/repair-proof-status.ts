/** Dokaz je prijelaz iste provjere, uz primjenu upravo trazenog pravila. */
export interface ProofScore {
  id: string;
  status: string;
  earned: number;
  max: number;
}

export function repairProofStatus(
  before: ProofScore | null,
  after: ProofScore | null,
  changedByRule: boolean,
) {
  if (!before?.id || !Number.isFinite(before.max) || !Number.isFinite(before.earned)) return 'missing-before';
  if (before.max <= 0) return 'unscored';
  if (before.earned >= before.max || !['fail', 'warn'].includes(before.status)) return 'not-violated';
  if (!changedByRule) return 'not-applied';
  if (!after || after.id !== before.id || after.max !== before.max) return 'different-check';
  return after.status === 'pass' && after.earned === after.max ? 'resolved' : 'unresolved';
}
