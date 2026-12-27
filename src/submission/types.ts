// src/submission/types.ts

/**
 * Trag auto-provjere (AI visestruka provjera kroz 3 razlicite lece:
 * ekstrakcija, adversarijalno osporavanje, unakrsna/sanity provjera).
 * NE zamjenjuje `confirmed` (pojedinacna potvrda uz citat) nego je
 * odvojen i iskreno oznacen: auto-provjeren rok smije ici live, ali UI
 * upucuje studenta da ga prije predaje provjeri na stranici fakulteta.
 */
export interface DeadlineVerification {
  autoVerified: boolean;
  passes: number; // broj leca koje su se slozile (ciljano 3)
  checkedAt: string; // ISO YYYY-MM-DD
  sources: string[]; // URL-ovi / identifikatori dokumenata koristeni u provjeri
  note?: string; // sazetak provjere ili zabiljezeno neslaganje
}

export interface AcademicDeadlineEntry {
  facultyId: string;
  programId?: string | null;
  workType: string;
  academicYear: string;
  deadlineDate: string; // ISO YYYY-MM-DD
  source: string;
  fetchedAt: string; // ISO YYYY-MM-DD
  confirmed: boolean; // potvrda protiv sluzbenog izvora (agent ili osoba)
  verification?: DeadlineVerification | null; // auto-provjera; ide live ali oznaceno
}
