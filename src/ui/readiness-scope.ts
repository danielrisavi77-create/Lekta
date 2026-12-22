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
export interface ScopedIssues<T> { document: T[]; limitations: T[] }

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
 * Isti rez za Detalje, Povijest i izvoz: nalazi o radu se broje, ogranicenja alata stoje zasebno.
 * Do 2026-12-22 su ta tri mjesta brojila `issues.length`, pa je isti rad na vrhu imao manje nalaza
 * nego u povijesti i preuzetom izvjestaju.
 */
export function splitIssues<T extends object>(issues: readonly T[] | null | undefined, findings: readonly KindedFinding[]): ScopedIssues<T> {
  const all = issues ?? [];
  const document = documentIssuesOf(all, findings);
  const dokument = new Set(document);
  return { document, limitations: all.filter((x) => !dokument.has(x)) };
}
