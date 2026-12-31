// src/ui/repair-accepted-values.ts
//
// Sto analiza prihvaca, u obliku params popravka. Izdvojeno iz repair-items.ts (2026-11-29) da
// buildRepairableItems i paramsForCheck dijele jedan izvor, a mutacijski gard
// (tests/gate-mutations-repair-raspon.test.ts) moze zamijeniti spajanje bez diranja ostatka.

/** Profil kakav analiza cita (compose-profile), samo polja koja ovdje trebaju. */
interface AcceptedProfile {
  size?: unknown;
  footnoteSize?: unknown;
  font?: unknown;
  margins?: Record<string, unknown> | null;
  marginsMinimum?: unknown;
  marginsMaximum?: unknown;
  coverMarginsCm?: unknown;
}

/**
 * Pravilo s VISE dopustenih vrijednosti (`size: [11, 12]`, `font: ["Times New Roman", "Arial"]`).
 *
 * Do 2026-11-29 se slala samo PRVA vrijednost, pa je rad od 14 pt pod "10 do 12 pt" dobivao 10 pt, a
 * rad u Arialu pod "Times New Roman ili Arial" (u toku "uskladi sve") prebacivao se u Times New Roman
 * iako ga analiza prihvaca. Prva vrijednost ostaje (`fontSizePt`, `fontName`) kao zamjena kad se
 * zatecena vrijednost ne da izmjeriti; cijeli popis ide uz nju samo kad ima vise od jednog clana, pa
 * se jednoznacna pravila ne mijenjaju ni u pecenoj projekciji. Odluku donosi fixer nad dokumentom
 * (`src/repair/target-constraint.ts`).
 */
export function sizeParams(value: readonly unknown[]): Record<string, unknown> {
  const sizes = value.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  return sizes.length > 1 ? { fontSizePt: value[0], fontSizeAllowedPt: sizes } : { fontSizePt: value[0] };
}

export function fontParams(value: unknown): Record<string, unknown> {
  const list = Array.isArray(value) ? value : [value];
  const fonts = list.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  return fonts.length > 1 ? { fontName: list[0], fontNameAllowed: fonts } : { fontName: list[0] };
}

/**
 * Zapis pravila nosi CILJ (npr. `[12]`), a analiza boduje prema slozenom profilu (npr. fesb
 * "12 ili 11 pt", `size: [12, 11]`). Popravak ne smije mijenjati vrijednost koju analiza prihvaca,
 * pa uz cilj iz zapisa putuje i ono sto profil dopusta: popis velicina ili fontova i minimum margina.
 * Nista se ne izmislja: cilj ostaje iz zapisa, popis i minimum iz profila koji analiza cita. Kad
 * popis profila NE sadrzi cilj zapisa, zapis i profil su u sukobu i pravilo ostaje tocno.
 */
export function withAnalysisAccepted(checkId: string, params: Record<string, unknown> | null, profile: AcceptedProfile | null | undefined): Record<string, unknown> | null {
  if (!params) return params;
  const sameFont = (a: unknown, b: unknown) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  if ((checkId === 'font-size' || checkId === 'footnote-size') && params.fontSizeAllowedPt === undefined) {
    const raw = checkId === 'font-size' ? profile?.size : profile?.footnoteSize;
    const list = sizeParams(Array.isArray(raw) ? raw : raw == null ? [] : [raw]).fontSizeAllowedPt;
    if (Array.isArray(list) && list.includes(params.fontSizePt)) return { ...params, fontSizeAllowedPt: list };
  }
  const fonts = profile?.font;
  if (checkId === 'font' && params.fontNameAllowed === undefined && Array.isArray(fonts)) {
    const list = fontParams(fonts).fontNameAllowed;
    if (Array.isArray(list) && list.some((f) => sameFont(f, params.fontName))) return { ...params, fontNameAllowed: list };
  }
  const margins = profile?.margins;
  // Naslovne stranice imaju vlastite margine, pa popravak smije mijenjati samo tijelo rada.
  if (checkId === 'margins' && profile?.coverMarginsCm && params.keepTitlePages === undefined) return withAnalysisAccepted(checkId, { ...params, keepTitlePages: true }, profile);
  if (checkId === 'margins' && (params.minimum === undefined || params.minimum === true) && profile?.marginsMinimum === true && margins) {
    const sides = ['top', 'right', 'bottom', 'left'] as const;
    if (sides.every((k) => params[k] === margins[k])) {
      const maximum = profile.marginsMaximum;
      return { ...params, minimum: true, ...(typeof maximum === 'number' && params.maximum === undefined ? { maximum } : {}) };
    }
  }
  return params;
}
