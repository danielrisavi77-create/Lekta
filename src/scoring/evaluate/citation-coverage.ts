/**
 * Citatne provjere bez ijednog procitanog elementa su NEMJERLJIVE, ne prolaz (2026-11-29).
 *
 * Zatecen kvar, izmjeren na matrici sukladnosti (441 slucaj, netaknut kod): `Citirano → literatura`
 * davalo je 10/10 kad u tekstu nije prepoznata nijedna citatnica (141 od 141 autor-godina slucaja),
 * `Datumi pristupa mreznim izvorima` 5/5 kad u literaturi nema nijednog URL-a (41 od 41 profila koji
 * datum traze) i kad profil datum uopce ne trazi (400 slucajeva). Prazan skup nije "sve uredno".
 *
 * Svaka funkcija vraca nemjerljivu (ili informativnu) provjeru kad nema sto mjeriti, inace null pa
 * pozivatelj emitira postojecu izmjerenu provjeru nepromijenjenu.
 */
import { makeCheck, unmeasurableCheck, type Check } from '../checks.ts';

export function unmeasuredCitedToReferences(citationCount: number): Check | null {
  return citationCount > 0 ? null : unmeasurableCheck('citations', 'Citirano → literatura', 'U tekstu nije prepoznata nijedna autor-godina citatnica, pa podudaranje citatnica s literaturom nije izmjereno.');
}

export function unmeasuredReferencesToCited(structuredReferenceCount: number): Check | null {
  return structuredReferenceCount > 0 ? null : unmeasurableCheck('citations', 'Literatura → citirano', 'Nijedan zapis literature nema prepoznatog autora i godinu, pa nije izmjereno pojavljuju li se izvori u tekstu.');
}

export function unmeasuredReferenceCompleteness(referenceCount: number): Check | null {
  return referenceCount > 0 ? null : unmeasurableCheck('citations', 'Potpunost bibliografskih zapisa', 'Popis literature nije pronađen ili nema nijednog zapisa, pa potpunost zapisa nije izmjerena.');
}

export function accessDateNotScored(required: boolean, urlReferenceCount: number): Check | null {
  if (!required) return makeCheck('citations', 'Datumi pristupa mrežnim izvorima', 'pass', 0, 0, 'Odabrani profil ne zahtijeva datum pristupa za svaki URL');
  return urlReferenceCount > 0 ? null : unmeasurableCheck('citations', 'Datumi pristupa mrežnim izvorima', 'U literaturi nije pronađen nijedan mrežni izvor (URL), pa datum pristupa nije bilo moguće provjeriti.');
}
