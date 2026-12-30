/** FER ZEMRIS, Upute za izradu rada (2013), odjeljci o stranici i tekstu.
 * Ne primjenjivati na mentorove vrijednosti ili druge FER profile. */
export function zemrisAdvice(profile: { definitionId?: string; explicitLayout?: boolean }) {
  return !profile.explicitLayout && ['fer-zavrsni', 'fer-diplomski'].includes(profile.definitionId ?? '');
}
