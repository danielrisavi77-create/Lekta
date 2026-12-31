/**
 * Lijeno ucitavanje pdf.js-a. Radnik se uvozi kao modul i radi u istoj niti koja zove uvoz, pa nema
 * drugog radnika, vanjske adrese ni `blob:` izvora: u pregledniku ta nit je `pdf-uvoz.worker.ts`.
 * `legacy` izdanje radi i u Nodeu i u starijim preglednicima.
 */
export interface PdfGlyph { unicode: string; width: number; isSpace: boolean }
export interface PdfFont {
  name?: string;
  fontMatrix?: number[];
  isType3Font?: boolean;
  vertical?: boolean;
}
export interface PdfStrukturniCvor { role?: string; type?: string; id?: string; children?: PdfStrukturniCvor[] }
interface PdfObjekti { get(id: string, gotovo?: (o: unknown) => void): unknown; has(id: string): boolean }
interface PdfStranica {
  getOperatorList(o: { annotationMode: number }): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
  getViewport(o: { scale: number }): { width: number; height: number; transform: number[] };
  getStructTree(): Promise<PdfStrukturniCvor | null>;
  commonObjs: PdfObjekti;
  objs: PdfObjekti;
  cleanup(): void;
}
export interface PdfDokument {
  numPages: number;
  getPage(n: number): Promise<PdfStranica>;
  getMetadata(): Promise<{ info?: Record<string, unknown> }>;
}
export interface PdfZadatak { promise: Promise<PdfDokument>; destroy(): Promise<void> }
export interface PdfJs {
  getDocument(o: Record<string, unknown>): PdfZadatak;
  OPS: Record<string, number>;
  AnnotationMode: { DISABLE: number };
}

let ucitan: Promise<PdfJs> | null = null;

export function ucitajPdfJs(): Promise<PdfJs> {
  ucitan ??= (async () => {
    // Modul radnika sam postavi `globalThis.pdfjsWorker`, a pdf.js ga tada koristi bez `new Worker`.
    // @ts-expect-error radnik nema tipove
    await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
    // @ts-expect-error umanjeno izdanje nema tipove
    return (await import('pdfjs-dist/legacy/build/pdf.min.mjs')) as unknown as PdfJs;
  })().catch((e: unknown) => { ucitan = null; throw e; });
  return ucitan;
}
