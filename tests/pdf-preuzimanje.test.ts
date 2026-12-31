/**
 * Preuzimanje .docx-a nastalog iz PDF-a: paket mora biti ispravan, radnja postoji samo uz PDF, a
 * student dobiva bas datoteku iz sesije. Radovi su izmisljeni.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { IMPORT_MODULES, prepareUpload } from '../src/import/document-import';
import { pdfToDocx } from '../src/import/pdf';
import { sloziDocx } from '../src/import/pdf/docx';
import type { Element, Odsjecak, Rad } from '../src/import/pdf/raspored';
import { checkPackageStructure, inspectDocxParts } from '../src/repair/package-integrity';
import { readZip } from '../src/repair/zip-codec';
import { uvozZaPreuzimanje } from '../src/ui/repair-empty';
import { renderResultsCockpit } from '../src/ui/results/results-cockpit';
import { buildVisualResultModel } from '../src/ui/results/visual-result-model';

const problemi = async (bajtovi: Uint8Array): Promise<string[]> => {
  const dijelovi = await readZip(bajtovi);
  return [...checkPackageStructure(dijelovi).map((p) => p.detail), ...inspectDocxParts(dijelovi).filter((p) => !p.ok).map((p) => `${p.part}: ${p.problem}`)];
};
const dio = async (bajtovi: Uint8Array, ime: string): Promise<string> => new TextDecoder().decode((await readZip(bajtovi)).find((d) => d.name === ime)?.data);
const p = (tekst: string, stranica: number): Element => ({
  vrsta: 'p', tekst, naslov: 0, sadrzaj: 0, stranicaStavke: '', poravnanje: 'left', visecaUvlaka: false, uStupcima: false, novaStranica: false, stranica,
  dijelovi: [{ t: tekst, font: '', vel: 12, bold: false, italic: false, indeks: false }],
});
const rad = (elementi: Element[], odsjecci: Partial<Odsjecak>[] = [{}]): Rad => ({
  elementi, odsjecci: odsjecci.map((o) => ({ od: 0, oblik: null, pocetak: null, ...o })), fusnote: [], font: 'Arial', velicina: 12, prored: 1.5, proredFusnota: 1,
  margine: [2.5, 2.5, 2.5, 2.5], format: [595, 842], stranica: 3, brojUZaglavlju: false, polozajBroja: 'center',
} as unknown as Rad);

async function ucitan(ime: string): Promise<File> {
  const bajtovi = readFileSync(join(__dirname, 'fixtures', 'pdf', `${ime}.pdf`));
  const moduli = { ...IMPORT_MODULES, pdf: async () => async (b: Blob) => pdfToDocx(new Uint8Array(await b.arrayBuffer())) };
  return (await prepareUpload(new File([bajtovi], `${ime}.pdf`), moduli)).file;
}

describe('paket .docx-a iz PDF-a', () => {
  it.each(['libreoffice', 'latex-stari-dijakritici', 'latex-dvostrano'])('%s: svaki dio ima vrstu sadrzaja i relaciju, a oznaka PDF-a ostaje citljiva', async (ime) => {
    const datoteka = await ucitan(ime);
    const bajtovi = new Uint8Array(await datoteka.arrayBuffer());
    expect(await problemi(bajtovi)).toEqual([]);
    expect(await dio(bajtovi, '_rels/.rels')).toContain('Target="customXml/lekta-uvoz.json"');
    const r = await analyzeFixture(datoteka, { profileId: 'pmf-fizika-graduate' }) as { details: { importSource: { kind: string; downloadable?: boolean } } };
    expect(r.details.importSource).toMatchObject({ kind: 'pdf', downloadable: true });
  });

  it('mjesto slike je potpun crtez s velicinom iz PDF-a, bez poveznice na sliku koje nema', async () => {
    const xml = await dio(await sloziDocx(rad([p('Prije', 0), { vrsta: 's', w: 200, h: 100, stranica: 0 }])), 'word/document.xml');
    const okvir = /<wp:inline.*?<\/wp:inline>/s.exec(xml)?.[0] ?? '';
    expect(okvir).toContain('<wp:extent cx="2540000" cy="1270000"/>');
    expect([...okvir.matchAll(/<(wp:docPr|wp:cNvGraphicFramePr|a:graphic|a:graphicData|wps:wsp)\b/g)].map((m) => m[1])).toEqual(['wp:docPr', 'wp:cNvGraphicFramePr', 'a:graphic', 'a:graphicData', 'wps:wsp']);
    expect(okvir).not.toContain('a:blip');
  });

  it('odsjecak bez sadrzaja ne upisuje dva sectPr u isti odlomak', async () => {
    const xml = await dio(await sloziDocx(rad([p('Prvi', 0), p('Drugi', 2)], [{}, { od: 1 }, { od: 2 }])), 'word/document.xml');
    expect(xml.match(/<w:sectPr>/g)).toHaveLength(3);
    expect(xml).not.toContain('</w:sectPr><w:sectPr>');
  });
});

describe('radnja preuzimanja', () => {
  const izvor = { version: 1 as const, kind: 'pdf' as const, producer: 'word' as const, pages: 3, unmeasurable: [], warnings: [], downloadable: true as const };
  const datoteka = new File(['x'], 'rad (iz PDF-a).docx');
  const model = buildVisualResultModel({ file: { name: 'rad.docx' }, profile: 'Test', profileStatus: 'verified', score: 80, checks: [], issues: [], categories: {}, details: {} } as never);
  const gumb = (uvoz: 'pdf' | 'latex' | null, preuzmiUvoz?: () => void): HTMLElement => {
    const mount = document.createElement('div');
    renderResultsCockpit(mount, model, { repairAvailable: true, uvoz, preuzmiUvoz });
    return mount;
  };

  it('sprema bas datoteku iz sesije, pod njezinim imenom', () => {
    const spremi = vi.fn();
    uvozZaPreuzimanje({ details: { importSource: izvor } }, datoteka, spremi)?.();
    expect(spremi.mock.calls).toEqual([[datoteka, datoteka.type, 'rad (iz PDF-a).docx']]);
  });

  it('nema preuzimanja za Word i ODT, bez datoteke ni za rad pretvoren prije popravka paketa', () => {
    const spremi = vi.fn();
    expect(uvozZaPreuzimanje({ details: { importSource: null } }, datoteka, spremi)).toBeUndefined();
    expect(uvozZaPreuzimanje({ details: { importSource: izvor } }, null, spremi)).toBeUndefined();
    expect(uvozZaPreuzimanje({ details: { importSource: { ...izvor, downloadable: undefined } } }, datoteka, spremi)).toBeUndefined();
  });

  it('rezultat za PDF nudi gumb i kaze sto se ne prenosi; za Word rad nema ni gumba ni opisa', () => {
    const klik = vi.fn();
    const mount = gumb('pdf', klik);
    mount.querySelector<HTMLButtonElement>('[data-uvoz-preuzmi]')?.click();
    expect(klik).toHaveBeenCalledOnce();
    expect(mount.textContent).toContain('nije vjerna kopija PDF-a');
    for (const gubitak of ['prazan okvir', 'Formule', 'jednako debele i crne', 'skeniran']) expect(mount.textContent).toContain(gubitak);
    expect(mount.textContent).toContain('Slike se prenose');
    expect(mount.textContent).toContain('Crte tablica prenose se gdje ih PDF ima');
    expect(mount.textContent).not.toMatch(/Slike[^.]*ne prenose|[Nn]e prenose se[^.]*crte tablica|Popisi[^.]*običan tekst/);
    const word = gumb(null, klik);
    expect(word.querySelector('[data-uvoz-preuzmi]')).toBeNull();
    expect(word.textContent).not.toContain('PDF');
  });
});
