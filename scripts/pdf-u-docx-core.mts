/** Skupna pretvorba mape PDF-ova u .docx. Ulazna tocka i upute: `scripts/pdf-u-docx.mts`. */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pdfToDocx, type PdfImport } from '../src/import/pdf';

/** Je li mapa u nekom git stablu, i kad do njega vodi simbolicka poveznica. Neprovjerljiva mapa se odbija. */
export function uRepozitoriju(mapa: string): boolean {
  let p = resolve(mapa);
  while (!existsSync(p)) {
    if (dirname(p) === p) return true;
    p = dirname(p);
  }
  try { p = realpathSync(p); } catch { return true; }
  for (;;) {
    if (existsSync(join(p, '.git'))) return true;
    if (dirname(p) === p) return false;
    p = dirname(p);
  }
}

/** Polje CSV-a; vodeci znak formule se neutralizira jer ime datoteke dolazi izvana. */
const polje = (v: string | number): string => {
  const t = String(v).replace(/[\r\n]+/g, ' ');
  return `"${(/^[=+\-@\t]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
};

export interface Ishod { pretvoreno: number; neuspjelo: number; csv: string }

export async function pretvoriMapu(ulaz: string, izlaz: string, pretvori: (b: Uint8Array) => Promise<PdfImport> = pdfToDocx, javi: (redak: string) => void = () => {}): Promise<Ishod> {
  if (uRepozitoriju(izlaz)) throw new Error(`ODBIJENO: izlazna mapa je u git repozitoriju (${resolve(izlaz)}). Studentski radovi ne smiju u repozitorij.`);
  const imena = readdirSync(ulaz, { withFileTypes: true }).filter((d) => d.isFile() && /\.pdf$/i.test(d.name)).map((d) => d.name).sort();
  mkdirSync(izlaz, { recursive: true });
  const redci = [['id', 'stranica', 'upozorenja', 'nemjerljivo', 'greska'].join(',')];
  const zauzeto = new Set<string>();
  let neuspjelo = 0;
  for (const ime of imena) {
    // `rad.pdf` i `rad.PDF` (ili `Rad.pdf` na Windowsu) ne smiju prepisati jedan drugoga.
    const osnova = ime.replace(/\.pdf$/i, '');
    let id = osnova;
    for (let n = 2; zauzeto.has(id.toLowerCase()); n++) id = `${osnova}-${n}`;
    zauzeto.add(id.toLowerCase());
    try {
      const r = await pretvori(new Uint8Array(readFileSync(join(ulaz, ime))));
      writeFileSync(join(izlaz, `${id}.docx`), r.docxBytes);
      redci.push([id, r.pages, r.warnings.join(' | '), r.unmeasurable.join(' '), ''].map(polje).join(','));
      javi(`ok      ${id} (stranica: ${r.pages})`);
    } catch (e) {
      neuspjelo++;
      const poruka = e instanceof Error ? e.message : String(e);
      redci.push([id, '', '', '', poruka].map(polje).join(','));
      javi(`GRESKA  ${id}: ${poruka}`);
    }
  }
  const csv = join(izlaz, 'pretvorba.csv');
  writeFileSync(csv, `${redci.join('\n')}\n`);
  return { pretvoreno: imena.length - neuspjelo, neuspjelo, csv };
}
