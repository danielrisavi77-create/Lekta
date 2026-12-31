/**
 * PDF u .docx za postojecu analizu (LaTeX, Word, LibreOffice i ostali). Sve se radi lokalno.
 * Popravak se za PDF ne nudi. Isti .docx student smije preuzeti kao verziju za uredjivanje (odluka vlasnika
 * 2026-12-31), uz jasan popis onoga sto se ne prenosi. Teske biblioteke ucitavaju se tek u pozivu.
 */
import { procitajPdf } from './citac';
import { sloziDocx } from './docx';
import { IZVAN_DOSEGA, nemjerljivoZaRad } from './nemjerljivo';
import { imaStaroPismo, sloziRad, type Rad } from './raspored';
import { PdfUvozGreska, type PdfImport, type PdfSirovo, type PdfUvozOpcije } from './tipovi';

export { PDF_GRANICE, PdfUvozGreska } from './tipovi';
export type { PdfImport } from './tipovi';

export async function pdfToDocx(bytes: Uint8Array, opcije: PdfUvozOpcije = {}): Promise<PdfImport> {
  const sirovo = await procitajPdf(bytes, opcije);
  const rad = sloziProvjereno(sirovo);
  const docxBytes = await sloziDocx(rad);
  opcije.onProgress?.(1);
  const prepoznat = sirovo.nevidljivih > 0.5;
  return { docxBytes, producer: rad.producer, unmeasurable: Object.keys(nemjerljivoZaRad(rad, prepoznat)), warnings: upozorenja(rad, sirovo, prepoznat), pages: rad.stranica };
}

/** Odbija PDF bez teksta i s necitljivim fontovima, pa slaze model rada. */
function sloziProvjereno(s: PdfSirovo): Rad {
  const znakova = s.stranice.reduce((a, x) => a + x.znakovi.filter((z) => z.c.trim()).length, 0);
  if (s.bezZapisa > 0.3) throw new PdfUvozGreska('necitljiv');
  if (znakova < 200 && znakova < 40 * s.stranice.length) throw new PdfUvozGreska('skeniran');
  return sloziRad(s);
}

function upozorenja(rad: Rad, s: PdfSirovo, prepoznat: boolean): string[] {
  const out: string[] = [];
  if (rad.omotnica) out.push('Prva stranica je omotnica repozitorija pa nije uključena u provjeru.');
  if (prepoznat) out.push('Tekst je prepoznat iz skenirane slike, pa font, veličina i prored nisu pouzdani.');
  else if (rad.fontNepoznat) out.push('PDF nema zapisano ime fonta pa ga nije moguće provjeriti.');
  if (rad.producer === 'latex') out.push('Rad je pisan u LaTeX-u. Prored je izračunat iz razmaka redaka, a \\onehalfspacing se računa kao 1,5.');
  if (s.fontovi.some((f) => /NimbusRom|NimbusSan|Liberation(?:Serif|Sans)|TeXGyre(?:Termes|Heros)/.test(f.ime))) out.push('Zamjenski font istih mjera računa se kao Times New Roman, odnosno Arial.');
  if (s.bezZapisa > 0.02 || imaStaroPismo(s)) out.push('Dio slova (na primjer ć, đ i ž) u PDF-u je krivo zapisan, pa neki nalazi o tekstu mogu biti netočni.');
  const sirine = new Set(s.stranice.map((x) => `${Math.round(x.w / 5)}x${Math.round(x.h / 5)}`));
  if (sirine.size > (rad.omotnica ? 2 : 1)) out.push('Stranice nisu sve istog formata; mjereno je prema najčešćem.');
  out.push('Donja margina procijenjena je prema najpunijoj stranici i može odstupati za visinu jednog retka.', IZVAN_DOSEGA);
  return out;
}
