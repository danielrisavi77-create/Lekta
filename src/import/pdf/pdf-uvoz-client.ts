/**
 * Ulaz za sucelje: `pdfToDocx` u zasebnom radniku. Prekid i istek vremena gase radnika, pa zaglavljen PDF
 * ne zamrzava karticu. Pad radnika se NE ponavlja na glavnoj niti: isti bi dokument tada srusio karticu.
 */
import { PDF_GRANICE, PdfUvozGreska, type PdfGreskaKod, type PdfImport, type PdfUvozOpcije } from './tipovi';

export { PDF_GRANICE, PdfUvozGreska } from './tipovi';
export type { PdfImport } from './tipovi';

export async function pdfToDocxUPozadini(datoteka: Blob, opcije: Pick<PdfUvozOpcije, 'signal' | 'onProgress'> = {}): Promise<PdfImport> {
  // Prije citanja u memoriju.
  if (datoteka.size > PDF_GRANICE.bajtova) throw new PdfUvozGreska('prevelik', `Najviše je ${Math.round(PDF_GRANICE.bajtova / 1048576)} MB.`);
  const bajtovi = await datoteka.arrayBuffer();
  if (opcije.signal?.aborted) throw new PdfUvozGreska('prekinuto');
  const radnik = new Worker(new URL('./pdf-uvoz.worker.ts', import.meta.url), { type: 'module' });
  let sat: ReturnType<typeof setTimeout> | undefined;
  let prekini = (): void => undefined;
  try {
    return await new Promise<PdfImport>((resolve, reject) => {
      prekini = () => reject(new PdfUvozGreska('prekinuto'));
      opcije.signal?.addEventListener('abort', prekini, { once: true });
      sat = setTimeout(() => reject(new PdfUvozGreska('isteklo')), PDF_GRANICE.milisekundi);
      radnik.onerror = (e) => { e.preventDefault(); reject(new Error('PDF nije moguće obraditi u ovom pregledniku. Pokušaj ponovno ili učitaj Word dokument.')); };
      radnik.onmessage = (e: MessageEvent<{ type: string; udio?: number; result?: PdfImport; kod?: PdfGreskaKod | null; message?: string }>) => {
        const d = e.data;
        if (d.type === 'progress') opcije.onProgress?.(d.udio ?? 0);
        else if (d.type === 'result' && d.result) resolve(d.result);
        else if (d.type === 'error') reject(d.kod ? Object.assign(new PdfUvozGreska(d.kod), { message: d.message }) : new Error(d.message));
      };
      radnik.postMessage(bajtovi, [bajtovi]);
    });
  } finally {
    clearTimeout(sat);
    opcije.signal?.removeEventListener('abort', prekini);
    radnik.terminate();
  }
}
