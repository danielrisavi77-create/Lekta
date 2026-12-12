import profileIds from './choice-index.generated.json';

const explicitChoiceProfiles = new Set<string>(profileIds);

/** Smjernica vlasnika 12. 12. 2026. Predložen stil bez potvrđene tvrdnje čeka odabir za ovaj rad. */
export function requiresCitationChoice(profileId: string | null | undefined): boolean {
  return typeof profileId === 'string' && explicitChoiceProfiles.has(profileId);
}
