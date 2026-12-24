/**
 * ISTI SKUP NALAZA ZA SVE BROJEVE SPREMNOSTI.
 *
 * `resultReadiness` je u zaglavlju (`app.ts`) dobivao SVE issue-e, ukljucujuci ogranicenja analize
 * (`kind === 'limitation'`), dok je redak ispod njega ("N ručnih provjera u dokumentu") i
 * sazetak kokpita (`visual-result-model.ts`) brojio samo nalaze dokumenta. Rezultat u istom
 * sazetku: "1 ručna provjera u dokumentu" uz "ostale su 4 ručne provjere". Ogranicenja alata nisu
 * nalaz o radu (`finding-view-model.ts`), pa spremnost broji samo nalaze dokumenta.
 *
 * ZANEMARENI ostaju u skupu, ali OZNACENI (`ignored`): kartice i filtri ih vise ne broje, pa ih ni
 * spremnost ne smije brojati kao otvorene, a ne smije ih ni precutati kao da su rijeseni.
 */
export interface ScopedIssues<T> { document: T[]; ignored: T[]; limitations: T[] }

export interface KindedFinding {
  readonly kind: string;
  readonly originalIndex: number;
  readonly status?: string;
}

export function documentIssuesOf<T extends object>(issues: readonly T[], findings: readonly KindedFinding[]): Array<T & { ignored?: boolean }> {
  const dokument = new Set(findings.filter((f) => f.kind === 'document').map((f) => f.originalIndex));
  const zanemareni = new Set(findings.filter((f) => f.status === 'ignored').map((f) => f.originalIndex));
  return issues.flatMap((issue, index) => !dokument.has(index) ? []
    : [zanemareni.has(index) ? { ...issue, ignored: true } : issue]);
}

/**
 * Isti rez za Detalje, Povijest i izvoz: `document` su OTVORENI nalazi o radu i samo se oni broje,
 * zanemareni i ogranicenja alata stoje zasebno. Do 2026-12-22 su ta mjesta brojila `issues.length`,
 * pa je isti rad na vrhu imao manje nalaza nego u povijesti i preuzetom izvjestaju.
 */
export function splitIssues<T>(issues: readonly T[] | null | undefined, findings: readonly KindedFinding[]): ScopedIssues<T> {
  const poRedu = new Map(findings.map((f) => [f.originalIndex, f]));
  const rez: ScopedIssues<T> = { document: [], ignored: [], limitations: [] };
  (issues ?? []).forEach((issue, index) => {
    const f = poRedu.get(index);
    (f?.kind !== 'document' ? rez.limitations : f.status === 'ignored' ? rez.ignored : rez.document).push(issue);
  });
  return rez;
}
