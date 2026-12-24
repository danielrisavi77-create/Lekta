// @vitest-environment node
/**
 * Mutacije garda "popravak fusnota u stranom stilu" (tests/helpers/footnote-foreign-style.ts, 2026-11-29).
 *
 * Svaki mutant vraca IZVOR u stanje prije popravka i podmece se kroz vi.doMock samo za svjeze
 * ucitan lanac; stvarni dokumenti, stvarni applyFixers i stvarna analiza ostaju. Test tvrdi TOCAN
 * popis problema koji mutant izaziva.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { foreignFootnoteProblems, foreignRunEdgeProblems, type ForeignFootnoteDeps } from './helpers/footnote-foreign-style';

async function realDeps(): Promise<ForeignFootnoteDeps> {
  const { applyFixers } = await import('../src/repair/apply-fixers');
  const { buildAllRepairableItems } = await import('../src/ui/repair-item-assembly');
  const { buildDefaultRepairRequests } = await import('../src/repair/default-selection');
  const { footnoteTypographyRepairableItem } = await import('../src/ui/repair-items');
  return { applyFixers, buildAllRepairableItems, buildDefaultRepairRequests, footnoteTypographyRepairableItem };
}

afterEach(() => {
  vi.doUnmock('../src/repair/xml-patch');
  vi.doUnmock('../src/repair/footnote-run');
  vi.resetModules();
});

describe('mutacije: popravak fusnota u stranom stilu', () => {
  it('MUTANT "samo stil FootnoteText": odlomci fusnota u drugom stilu se ne diraju', async () => {
    vi.resetModules();
    // Stvaran kvar koji imitira: do 2026-11-29 fixer je patchao samo stil FootnoteText, a duboko
    // ciscenje preskace odlomke s drugim stilom, pa BodyText fusnote nisu dobile nista.
    vi.doMock('../src/repair/xml-patch', async (importOriginal) => {
      const orig = await importOriginal<typeof import('../src/repair/xml-patch')>();
      return {
        ...orig,
        patchForeignStyledFootnotes: (xml: string) => ({ xml, applied: false, paragraphsTouched: 0, runsTouched: 0, styleIds: [], before: {}, after: {} }),
      };
    });
    expect(await foreignFootnoteProblems(await realDeps())).toEqual([
      'apuri--final--prijediplomski--neuredan.docx: footnote-typography-fixer nije nista promijenio',
      'apuri--final--prijediplomski--neuredan.docx: footnote.format nakon popravka warn',
      'apuri--final--prijediplomski--uskladjen.docx: footnote-typography-fixer nije nista promijenio',
      'apuri--final--prijediplomski--uskladjen.docx: footnote.format nakon popravka warn',
      'BodyText 12 pt Arial pod 11 ili 12, Times New Roman: footnote-typography-fixer nije nista promijenio',
      'BodyText 12 pt Arial pod 11 ili 12, Times New Roman: font ocekivano Times New Roman, dobiveno Arial',
      'BodyText 12 pt pod 10 ili 11: velicina ocekivano 11, dobiveno 12',
      // FootnoteText se ipak patcha (prored), pa changelog nije prazan; BodyText odlomci ostaju 1,5 lijevo.
      'BodyText prored 1,5 lijevo pod 1,0 obostrano: prored ocekivano 1, dobiveno 1.5',
      'BodyText prored 1,5 lijevo pod 1,0 obostrano: footnote.format nakon popravka warn (font Arial · 12 pt · prored 1,50 · poravnanje lijevo)',
    ]);
  }, 180_000);

  it('MUTANT "mjeri samo FootnoteText": velicina fusnota se cita iz stila FootnoteText', async () => {
    vi.resetModules();
    // Stvaran kvar koji imitira: do 2026-11-29 fixer je velicinu mjerio kroz FootnoteText (10 pt)
    // i javljao already-ok dok je analiza mjerila 12 pt iz BodyText.
    vi.doMock('../src/repair/xml-patch', async (importOriginal) => {
      const orig = await importOriginal<typeof import('../src/repair/xml-patch')>();
      return {
        ...orig,
        dominantFootnoteRunProperty: (_footnotesXml: string, stylesXml: string, property: 'size' | 'font') =>
          orig.styleRunProperty(stylesXml, 'FootnoteText', property),
      };
    });
    expect(await foreignFootnoteProblems(await realDeps())).toEqual([
      // Apuri prolaze i ovdje: upis u odlomke usporeduje efektivnu vrijednost sam. Pada raspon iz
      // #403: 12 pt koje pravilo prihvaca postaje 11, a 12 pt koje ne prihvaca ostaje.
      'BodyText 12 pt Arial pod 11 ili 12, Times New Roman: velicina ocekivano 12, dobiveno 11',
      'BodyText 12 pt pod 10 ili 11: velicina ocekivano 11, dobiveno 12',
    ]);
  }, 180_000);

  it('MUTANT "doslovni font bez teme": w:ascii se cita i kad w:asciiTheme ima prednost', async () => {
    vi.resetModules();
    // Stvaran kvar koji imitira: readRunProperty vraca doslovni w:ascii, pa je run s temom izgledao
    // kao vec Times New Roman i ostajao Calibri u Wordu (Codex, PR #405).
    vi.doMock('../src/repair/footnote-run', async (importOriginal) => {
      const orig = await importOriginal<typeof import('../src/repair/footnote-run')>();
      const { readRunProperty } = await import('../src/repair/run-level');
      return { ...orig, displayedLatinFont: (xml: string) => readRunProperty(xml, 'font') };
    });
    const { patchForeignStyledFootnotes } = await import('../src/repair/xml-patch');
    const tnrThemed = '<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/></w:rPr><w:t>Fusnota</w:t></w:r>';
    expect(foreignRunEdgeProblems(patchForeignStyledFootnotes)).toEqual([
      `tema na runu uz doslovni Times New Roman: ocekivano <w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/></w:rPr><w:t>Fusnota</w:t></w:r>, dobiveno ${tnrThemed}`,
      'tema naslijedjena iz stila BodyText: ocekivano <w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/></w:rPr><w:t>Fusnota</w:t></w:r>, dobiveno <w:r><w:t>Fusnota</w:t></w:r>',
    ]);
  });

  it('MUTANT "samozatvoreni run kao pocetak": regex runa prihvaca <w:r .../>', async () => {
    vi.resetModules();
    // Stvaran kvar koji imitira: /<w:r(?:\s[^>]*)?>/ prihvaca i <w:r w:rsidR="..."/>, pa se novi
    // w:rPr umetao izravno pod w:p (Codex, PR #405).
    vi.doMock('../src/repair/footnote-run', async (importOriginal) => {
      const orig = await importOriginal<typeof import('../src/repair/footnote-run')>();
      return { ...orig, footnoteRunPattern: () => /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g };
    });
    const { patchForeignStyledFootnotes } = await import('../src/repair/xml-patch');
    expect(foreignRunEdgeProblems(patchForeignStyledFootnotes)).toEqual([
      'samozatvoreni run ispred tekstnog: ocekivano <w:r w:rsidR="00112233"/><w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>Fusnota</w:t></w:r>, dobiveno <w:r w:rsidR="00112233"/><w:rPr><w:sz w:val="20"/></w:rPr><w:r><w:t>Fusnota</w:t></w:r>',
    ]);
  });
});
