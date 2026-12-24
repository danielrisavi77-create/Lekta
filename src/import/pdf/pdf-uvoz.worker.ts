/**
 * Radnik uvoza PDF-a. Ulaz je `ArrayBuffer`; izlaz {type:'progress',udio}, {type:'result',result} ili
 * {type:'error',kod,message}. Pdf.js radi u ovoj istoj niti, pa CSP trazi samo skriptu s iste domene.
 */
import { pdfToDocx, PdfUvozGreska } from './index';

const port = self as unknown as Worker;

port.onmessage = async (ev: MessageEvent<ArrayBuffer>) => {
  try {
    const result = await pdfToDocx(new Uint8Array(ev.data), { onProgress: (udio) => port.postMessage({ type: 'progress', udio }) });
    port.postMessage({ type: 'result', result }, [result.docxBytes.buffer as ArrayBuffer]);
  } catch (e) {
    port.postMessage({ type: 'error', kod: e instanceof PdfUvozGreska ? e.kod : null, message: e instanceof Error ? e.message : String(e) });
  }
};
