// @vitest-environment node
/**
 * MUTACIJE: dorada popravka nakon audita placenog popravka (2026-12-09). Svaki gard je nad
 * popravkom (vidljivi tekst naslova, tekstualni okviri, poredak djece w:pPr, mjesto umetnutog
 * obveznog dijela). Kopije izvora zive u privremenom direktoriju (`tests/helpers/source-mutant.ts`);
 * svaki mutant mora dati TOCAN popis problema.
 */
import { describe, expect, it } from 'vitest';
import { once, withMutants } from './helpers/source-mutant';
import { headingDoradaProblems, placementProblems } from './helpers/repair-dorada';
import { childOrderProblems, REAL_ORDER_FIXERS } from './helpers/repair-child-order';
import { requiredSectionFixer } from '../src/repair/required-section-fixer';

const FIXERS = 'src/repair/fixers.ts';
const XML_PATCH = 'src/repair/xml-patch.ts';
const BIBLIOGRAPHY = 'src/repair/bibliography-repair-fixer.ts';
const SECTIONS = 'src/analysis/required-sections-structure.ts';

const TAB_TOKEN = 'const HEADING_TEXT_TOKEN = /<w:t\\b([^>]*)>([\\s\\S]*?)<\\/w:t>|<w:tab\\s*\\/>/g;';
const SKIP_BOX = '    if (insideTextBox(range.start)) { inTextBox += 1; continue; }\n';
const MASK_BOX = '    nested.forEach((box, index) => { block = block.replace(box, `<lekta-okvir-${index}/>`); });\n';
const UPSERT_IND = "    if (indSet.length) next = upsertChildInSchemaOrder(next, 'pPr', ind(next), 'ind') ?? next;";
const UPSERT_SPACING = "    if (spacingSet.length) next = upsertChildInSchemaOrder(next, 'pPr', spacing(next), 'spacing') ?? next;";
const NEW_PPR = "  const pPr = `<w:pPr>${spacing('')}${ind('')}</w:pPr>`;";
const NEIGHBOR = "  if (kind === 'appendices') return undefined;\n  const at";
const AT_END = 'const forward = atEnd ? undefined : paragraphs.find(';
const CAMEL = ".replace(/(\\p{Ll})(\\p{Lu})/gu, '$1 $2')";

const heading = (mutate: (src: string) => string) =>
  withMutants([{ relative: FIXERS }, { relative: XML_PATCH, mutate }], (m) => headingDoradaProblems(m.headingStyleFixer));
const placement = (mutate: (src: string) => string) =>
  withMutants([{ relative: SECTIONS, mutate }], (m) => placementProblems(m.analyzeRequiredSectionsStructure, requiredSectionFixer));
const bibliography = (mutate: (src: string) => string) =>
  withMutants([{ relative: BIBLIOGRAPHY, mutate }], (m) => childOrderProblems({ ...REAL_ORDER_FIXERS, bibliographyRepairFixer: m.bibliographyRepairFixer }));

describe('mutacija: heading-style-fixer', () => {
  it('nemutirana kopija je cista (isti baseline)', async () => {
    expect(await heading((s) => s)).toEqual([]);
  }, 60_000);

  it('bez tabulatora u prefiksu ostaje rucni broj uz Word numeraciju', async () => {
    expect(await heading((s) => once(s, TAB_TOKEN, 'const HEADING_TEXT_TOKEN = /<w:t\\b([^>]*)>([\\s\\S]*?)<\\/w:t>/g;'))).toEqual([
      'rucni broj s tabulatorom: tekst ["1.\\tUvod","Tijelo rada."]',
      'viserazinski rucni broj s tabulatorom: tekst ["2.1.\\tMetode","Tijelo rada."]',
      'tab-stop u svojstvima odlomka ostaje: tekst ["1.\\tUvod","Tijelo rada."]',
      'meta sidri tekstualni okvir: tekst ["1.\\tUvod","Tijelo rada."]',
    ]);
  }, 60_000);

  it('meta u tekstualnom okviru opet dobiva Heading stil', async () => {
    expect(await heading((s) => once(s, SKIP_BOX, ''))).toEqual([
      'meta je odlomak unutar tekstualnog okvira: primijenjeno ili krivi razlog (primijenjeno)',
      'meta je odlomak unutar tekstualnog okvira: dokument je izmijenjen',
    ]);
  }, 60_000);

  it('bez maske okvira popravak sidrenog odlomka mijenja i okvir', async () => {
    expect(await heading((s) => once(s, MASK_BOX, ''))).toEqual([
      'meta sidri tekstualni okvir: tekstualni okvir je izmijenjen',
    ]);
  }, 60_000);
});

describe('mutacija: bibliography-repair-fixer poredak w:pPr', () => {
  it('nemutirana kopija je cista (isti baseline)', async () => {
    expect(await bibliography((s) => s)).toEqual([]);
  }, 60_000);

  it('w:ind i w:spacing ispred </w:pPr> krse CT_PPr', async () => {
    const mutant = (s: string) => once(once(once(s,
      UPSERT_IND, "    if (indSet.length) next = next.replace(/<w:ind\\b[^>]*\\/?>/, '').replace(/<\\/w:pPr>/, `${ind(next)}</w:pPr>`);"),
      UPSERT_SPACING, "    if (spacingSet.length) next = next.replace(/<w:spacing\\b[^>]*\\/?>/, '').replace(/<\\/w:pPr>/, `${spacing(next)}</w:pPr>`);"),
      NEW_PPR, "  const pPr = `<w:pPr>${ind('')}${spacing('')}</w:pPr>`;");
    expect(await bibliography(mutant)).toEqual([
      'bibliography: zapis bez w:pPr: <w:pPr> <w:spacing> iza <w:ind>',
      'bibliography: zapis s jc i oznakom odlomka: <w:pPr> <w:ind> iza <w:rPr>',
      'bibliography: zapis s jc i oznakom odlomka: <w:pPr> <w:spacing> iza <w:rPr>',
    ]);
  }, 60_000);
});

describe('mutacija: mjesto obveznog dijela', () => {
  it('nemutirana kopija je cista (isti baseline)', async () => {
    expect(await placement((s) => s)).toEqual([]);
  }, 60_000);

  it('bez susjeda iz reda profila dio pada ispred uvoda', async () => {
    expect(await placement((s) => once(s, NEIGHBOR, '  return undefined;\n  const at'))).toEqual([
      'dio ide ispred sljedeceg dijela iz reda profila: ["Sažetak","Tijelo sazetka.","Ključne riječi","a, b","Abstract","Uvod","Tijelo uvoda.","Prilozi","Prilog 1."]',
      'dio ide iza prethodnog dijela iz reda profila i kad je on na kraju rada: ["Ključne riječi","Uvod","Tijelo uvoda.","Zaključak","Tijelo zakljucka.","Sažetak","Tijelo sazetka."]',
    ]);
  }, 60_000);

  it('prilozi sa susjedom iz reda profila zavrsavaju iza sazetka', async () => {
    expect(await placement((s) => once(s, NEIGHBOR, '  const at'))).toEqual([
      'prilozi idu na kraj rada, ne iza sazetka: ["Sažetak","Tijelo sazetka.","Prilozi","Uvod","Tijelo uvoda.","Literatura","Zapis literature, 2020."]',
    ]);
  }, 60_000);

  it('prilozi bez kraja rada idu ispred zadnjeg odlomka', async () => {
    expect(await placement((s) => once(s, AT_END, 'const forward = paragraphs.find('))).toEqual([
      'prilozi idu na kraj rada, ne iza sazetka: ["Sažetak","Tijelo sazetka.","Uvod","Tijelo uvoda.","Literatura","Prilozi","Zapis literature, 2020."]',
      'prilozi idu iza zadnjeg odlomka s tekstom: ["Uvod","Tijelo uvoda.","Literatura","Prilozi","Zapis literature, 2020."]',
    ]);
  }, 60_000);

  it('bez razdvajanja camelCase kljuca keywordsEn se ne trazi', async () => {
    expect(await placement((s) => once(s, CAMEL, ''))).toEqual([
      'kljuc profila keywordsEn je engleske kljucne rijeci: ["Sažetak","Tijelo sazetka.","Uvod","Tijelo uvoda."]',
    ]);
  }, 60_000);
});
