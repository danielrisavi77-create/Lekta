/**
 * Postoji li ponuda umetanja zivog TOC polja. Jedan izvor za stavku panela (`tocFieldItem`) i za karticu
 * nalaza "Nije pronaden sadrzaj": kartica nudi popravak tocno onda kad stavka postoji.
 */

// GO-LIVE zastavica (K7, BL-09). Umetanje TOC polja je strukturna docx izmjena ciju realnu Word
// regeneraciju (osvjezava li Word polje na otvaranju, bez "repair" upozorenja) golden NE dokazuje;
// izlazni gate K7 trazi rucnu provjeru u Wordu. Dok je false, popravak se ne nudi (motor + testovi +
// golden zeleni, putanja tamna). Vidi docs/LEKTA_BUILD_PIPELINE.md K7.
// UPALJENO 2026-07-19 nakon vlasnicke Word validacije (WS-4): TOC je SDT sadrzaj-kontrola
// (docPartGallery "Table of Contents") pa Word nudi "Azuriraj tablicu" i regenerira sadrzaj.
export const TOC_FIELD_LIVE = true;

/** Odlomak "Sadrzaj" uz koji se polje umece, ili `null` kad sidra nema ili polje vec postoji. */
export function tocFieldAnchor(details: { sadrzajParagraphIndex?: unknown; hasTocField?: unknown } | null | undefined): number | null {
  const index = details?.sadrzajParagraphIndex;
  return typeof index === 'number' && index >= 1 && details?.hasTocField !== true ? index : null;
}
