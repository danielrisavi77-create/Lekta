// @vitest-environment node
/**
 * Popravak naslova ne smije pogorsati provjeru koju popravlja (`structure.heading.word-styles`).
 *
 * Pitanja upitnika u prilogu provjera ne broji kao rucno oblikovane naslove, a `heading-style-fixer`
 * ih je ipak nudio. Prvo pitanje upisano kao Heading 1 zatvorilo je upitnik, pa je ponovna analiza
 * pitanja koja nisu upisana prijavila kao naslove: provjera je iz prolaza pala u upozorenje.
 */
import { describe, expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { applyFixers } from '../src/repair/apply-fixers';
import { headingStructureRepairableItem } from '../src/ui/repair-items';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';

const PROFIL = 'fpzg-politologija-diplomski';
const TIJELO = 'Odlomak tijela rada koji je dovoljno dug da ga nijedna provjera ne moze zamijeniti za naslov poglavlja ili stavku popisa.';
const tijelo = (text: string): ParaSpec => ({ text, sizePt: 12 });
const stil = (text: string, razina: number): ParaSpec => ({ text, styleId: `Heading${razina}`, sizePt: 14, bold: true });

const odlomci: ParaSpec[] = [
  stil('1. Uvod', 1), tijelo(TIJELO),
  // Dva rucna naslova bez broja: popravak ima sto upisati, a provjera ih ne broji.
  { text: 'Polaziste rada', sizePt: 16, bold: true, before: 12 }, tijelo(TIJELO),
  { text: 'Ogranicenja rada', sizePt: 14, bold: true, before: 12 }, tijelo(TIJELO),
  stil('Prilog 1. Anketni upitnik', 1),
  tijelo('1. Spol'), tijelo('zenski'), tijelo('muski'),
  tijelo('2. Udaljenost od knjiznice'), tijelo('150 – 300 km'), tijelo('vise od toga'),
  // Predugo za predodabran naslov, dovoljno kratko za provjeru: ostaje bez stila.
  tijelo('3. Navedite koliko puta mjesecno posjecujete gradsku knjiznicu i koje njezine usluge pritom najcesce koristite'),
  tijelo('nikad'),
];

const stanje = async (bytes: Uint8Array) => {
  const result = await analyzeFixture(new File([bytes as BlobPart], 'rad.docx'), { profileId: PROFIL });
  return { result, status: result.checks.find((c: { id?: string }) => c.id === 'structure.heading.word-styles')?.status };
};

describe('heading-style-fixer: upitnik u prilogu', () => {
  it('provjera Word stilova prolazi i prije i poslije popravka', async () => {
    const bytes = new Uint8Array(await buildDocxFile({ paragraphs: odlomci }, 'rad.docx').arrayBuffer());
    const prije = await stanje(bytes);
    expect(prije.status).toBe('pass');

    const [stavka] = headingStructureRepairableItem(prije.result, resolveProfile(PROFIL));
    const popravak = await applyFixers(bytes, [stavka]);
    expect(popravak.integrityFailure ?? null).toBeNull();
    expect(popravak.changelog).toHaveLength(1);
    expect((await stanje(popravak.docxBytes)).status).toBe('pass');

    const mete = (stavka.params as { targets: Array<{ anchorText: string }> }).targets.map((t) => t.anchorText);
    expect(mete).toEqual(['Polaziste rada', 'Ogranicenja rada']);

    const drugi = await applyFixers(popravak.docxBytes, [stavka]);
    expect(drugi.changelog).toHaveLength(0);
    expect(drugi.docxBytes).toEqual(popravak.docxBytes);
  });
});
