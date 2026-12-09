/**
 * ISTI SKUP NALAZA ZA SVE BROJEVE SPREMNOSTI.
 *
 * `resultReadiness` je u zaglavlju (`app.ts`) dobivao SVE issue-e, ukljucujuci ogranicenja analize
 * (`kind === 'limitation'`), dok je redak ispod njega ("N ručnih provjera u dokumentu") i
 * sazetak kokpita (`visual-result-model.ts`) brojio samo nalaze dokumenta. Rezultat u istom
 * sazetku: "1 ručna provjera u dokumentu" uz "ostale su 4 ručne provjere". Ogranicenja alata nisu
 * nalaz o radu (`finding-view-model.ts`), pa spremnost broji samo nalaze dokumenta.
 */
export interface KindedFinding {
  readonly kind: string;
  readonly originalIndex: number;
}

export function documentIssuesOf<T>(issues: readonly T[], findings: readonly KindedFinding[]): T[] {
  const dokument = new Set(findings.filter((f) => f.kind === 'document').map((f) => f.originalIndex));
  return issues.filter((_, index) => dokument.has(index));
}
