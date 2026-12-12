import profileIds from './choice-index.generated.json';

const explicitChoiceProfiles = new Set<string>(profileIds);

/** Smjernica vlasnika 12. 12. 2026. Predložen stil bez potvrđene tvrdnje čeka odabir za ovaj rad. */
export function requiresCitationChoice(profileId: string | null | undefined): boolean {
  return typeof profileId === 'string' && explicitChoiceProfiles.has(profileId);
}

// Ovdje naslijeđeni accessDate nije samostalna obveza. FSB ima uputu jedne
// katedre, GEOF opći rad navodi povučeni naputak iz 2000. (odluka 22),
// a uputa AGR-a za doktorate upućuje na literaturu struke. Nakon izbora
// vrijedi postavka odabranog stila, uključujući stilove koji ne traže datum.
const dateFromStyle = new Set([
  'fsb-opci-akademski-rad', 'geof-opci-akademski-rad', 'agr-doktorski',
]);

export function accessDateDependsOnStyle(profileId: string): boolean {
  return requiresCitationChoice(profileId) && dateFromStyle.has(profileId);
}
