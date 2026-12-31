/**
 * Oznaka da je .docx nastao citanjem PDF-a. Putuje U samom paketu, pa prezivi pohranu sesije i
 * prijelaz izmedju stranica bez posebnog kanala. Student takav .docx smije preuzeti, ali se ne popravlja:
 * oznaka ostaje i u preuzetoj datoteci, pa ponovno ucitana bez izmjena i dalje vrijedi kao PDF.
 */
export const IMPORT_SOURCE_PART = 'customXml/lekta-uvoz.json';

type PdfProducer = 'latex' | 'word' | 'libreoffice' | 'drugo';

export interface ImportSource {
  version: 1;
  kind: 'pdf';
  producer: PdfProducer;
  pages: number;
  /** Identiteti provjera koje PDF ne moze potvrditi ni opovrgnuti. */
  unmeasurable: string[];
  /** Sto student treba znati o citanju ovog PDF-a. */
  warnings: string[];
  /** Paket je valjan za preuzimanje. Nema je rad spremljen u sesiju prije nego sto je paket popravljen. */
  downloadable?: true;
}

const PRODUCERS: readonly string[] = ['latex', 'word', 'libreoffice', 'drugo'];

/** Tudji ili ostecen zapis vraca `null`; rad se tada cita kao obican Word dokument. */
export function parseImportSource(text: string | null | undefined): ImportSource | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<ImportSource> | null;
    if (!value || value.version !== 1 || value.kind !== 'pdf' || !PRODUCERS.includes(String(value.producer))) return null;
    if (!Array.isArray(value.unmeasurable) || !value.unmeasurable.every((id) => typeof id === 'string')) return null;
    return { version: 1, kind: 'pdf', producer: value.producer as PdfProducer, pages: Number(value.pages) || 0, unmeasurable: value.unmeasurable, warnings: Array.isArray(value.warnings) ? value.warnings.filter((w) => typeof w === 'string').slice(0, 12) : [], ...(value.downloadable === true ? { downloadable: true as const } : {}) };
  } catch {
    return null;
  }
}

export interface LimitableCheck { id?: string; status?: string; earned?: number; max?: number; detail?: string; scored?: boolean; issue?: unknown }

const PDF_DETAIL = 'iz PDF-a se to ne vidi, treba izvorni dokument.';

/** Provjere koje PDF ne moze izmjeriti postaju nemjerljive: bez bodova i bez nalaza, ali vidljive. */
export function applyImportLimits<T extends LimitableCheck>(checks: T[], source: ImportSource | null): void {
  if (!source) return;
  const limited = new Set(source.unmeasurable);
  for (const check of checks) {
    // Interni docx nosi polja koja je dodao uvoz; poruka govori o onome sto student vidi u PDF-u.
    if (typeof check.detail === 'string') check.detail = check.detail.replace('Pronađeno Word PAGE polje', 'Brojevi stranica su prepoznati').replace(/Pronađeno (?:je )?(?:automatsko )?Word TOC polje/, 'Sadržaj je prepoznat').replace('PAGE polje nije pronađeno', 'Brojevi stranica nisu prepoznati');
    if (!check.id || !limited.has(check.id)) continue;
    Object.assign(check, { status: 'unmeasurable', earned: 0, max: 0, detail: `Nije moguće utvrditi: ${PDF_DETAIL}`, issue: null, scored: false });
  }
}
