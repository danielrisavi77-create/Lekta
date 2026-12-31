// @vitest-environment node
/** Popravak tijela: vlastiti stil, polja u retku, isključeni prekidači i dopola promijenjena veličina. */
import { describe, expect, it } from 'vitest';
import * as fixers from '../src/repair/fixers';
import { applyFixers } from '../src/repair/apply-fixers';
import { buildDefaultRepairRequests } from '../src/repair/default-selection';
import { buildDocx } from './helpers/docx-builder';
import { proseRunProblems } from './helpers/prose-runs';
import { once, withMutants } from './helpers/source-mutant';

const FILES = ['src/repair/fixers.ts', 'src/repair/body-prose-remainder.ts', 'src/repair/xml-patch.ts', 'src/repair/run-level.ts'];
const problems = (file = '', from = '', to = '') => withMutants(FILES.map(relative => ({
  relative, mutate: relative.endsWith(file) && file ? (src: string) => once(src, from, to) : undefined,
})), proseRunProblems);

describe('popravak runova u tijelu rada', () => {
  it('stvarni izvor i nemutirana kopija su čisti', async () => {
    expect(proseRunProblems(fixers)).toEqual([]);
    expect(await problems()).toEqual([]);
  }, 60_000);

  it('kroz cijeli paket: bez kvara integriteta, preskočena većina nije u zapisniku, drugi prolaz je isti', async () => {
    const text = 'Izmišljena rečenica tijela rada koja je dovoljno duga da se prepozna kao običan tekst odlomka.';
    const raw = (instr: string) => `<w:p><w:r><w:t>${text}</w:t></w:r><w:fldSimple w:instr=" ${instr} "><w:r><w:t>(Horvat, 2020).</w:t></w:r></w:fldSimple></w:p>`;
    const requests = buildDefaultRepairRequests([{ ruleId: 'font', fixerId: 'font-fixer', params: { fontName: 'Arial' }, violated: true }]);
    const good = await applyFixers(buildDocx({ paragraphs: Array(3).fill({ raw: raw('CITATION Hor20') }) }), requests);
    expect(good.integrityFailure ?? null).toBeNull();
    expect(good.changelog).toHaveLength(1);
    expect((await applyFixers(good.docxBytes, requests)).docxBytes).toBe(good.docxBytes);
    const source = buildDocx({ paragraphs: Array(3).fill({ raw: raw('SEQ Slika') }) });
    const bad = await applyFixers(source, requests);
    expect(bad.changelog).toEqual([]);
    expect(bad.docxBytes).toBe(source);
    expect(bad.skippedReasons).toEqual({ font: 'unsupported-structure' });
    expect(bad.skippedActions?.font[0]).toContain('odlomaka 3');
  });

  it.each([
    ['xml-patch.ts', '!target.size, styleId, listParagraphStyleId', '!target.size, null, listParagraphStyleId', 'vlastiti stil tijela: 0,0,0,0'],
    ['xml-patch.ts', 'epigra|block text|literatur|', 'epigra|block text|', 'stil "Literatura rada" uzet kao tijelo'],
    ['xml-patch.ts', 'quote|citat|navod|', 'quote|navod|', 'stil "Moj blok" uzet kao tijelo'],
    ['xml-patch.ts', '|\\bkod\\b|', '|', 'stil "Programski kod" uzet kao tijelo'],
    ['xml-patch.ts', 'return /^(?:center|right|end)$/.test(', 'return /^(?:right|end)$/.test(', 'stil "Sredina" uzet kao tijelo'],
    ['xml-patch.ts', "?? '0') !== '0') return null;", "?? '0') !== '0') return id;", 'stil "Nabrojano" uzet kao tijelo'],
    ['xml-patch.ts', '?? 0) >= 720) return null;', '?? 0) >= 720) return id;', 'stil "Uvučeno" uzet kao tijelo'],
    ['xml-patch.ts', 'if (lead <= 0) return null;', '', 'manjinski stil uzet kao tijelo'],
    ['xml-patch.ts', 'w:val="list paragraph"/i', 'w:val="nema takvog"/i', 'popis Odlomakpopisa 3: 5,5,5,5'],
    ['run-level.ts', 'for (const [start, end] of balancedRanges(xml, \'w:sdt\')) {', 'for (const [start, end] of [...xml.matchAll(/<w:sdt\\b[\\s\\S]*?<\\/w:sdt>/g)].map(m => [m.index, m.index + m[0].length])) {', 'ugniježđena kontrola netaknuta: 0'],
    ['body-prose-remainder.ts', "=== 'off')) + controlText", "=== 'off'))", 'tekst u kontroli nije uspjeh: undefined'],
    ['body-prose-remainder.ts', ' ?? re.exec(pPrDefault)?.[1]', '', 'ispravno iz docDefaults: false,false,Osnovni tekst uz polja, slike, tabulatore ili praćene izmjene nije mijenjan (odlomaka 6)'],
    ['body-prose-remainder.ts', "return font.startsWith('theme:') ? 'unsure' : 'off';", "return 'off';", 'nepoznat font teme: false,true'],
    ['run-level.ts', "p.replace(/<w:tabs>[\\s\\S]*?<\\/w:tabs>/g, '')", 'p', 'definicija tabulatora: 0,0,0,0'],
    ['run-level.ts', '^(?:shema|graf|', '^(?:graf|', 'kratki redak "Shema 1. Izmišljeni prikaz modela." uzet kao tijelo'],
    ['run-level.ts', '^(?:izvor|source|', '^(?:izvor|', 'kratki redak "Source: Izmišljeni autor." uzet kao tijelo'],
    ['run-level.ts', '\n      && !SHORT_NOT_BODY_RE.test(text)', '', 'kratki redak "Zagreb, 12. rujna 2024." uzet kao tijelo'],
    ['run-level.ts', '\n      && !SHORT_NOT_BODY_RE.test(text)', '', 'kratki redak "Izmišljeni, I. (2020). Kratki zapis." uzet kao tijelo'],
    ['run-level.ts', "['b', 'i', 'u'].some", "['b', 'i'].some", 'kratki redak "podcrtano" uzet kao tijelo'],
    ['run-level.ts', "['b', 'i', 'u'].some", "['b', 'u'].some", 'kratki redak "koso" uzet kao tijelo'],
    ['run-level.ts', '&& /[.!]["', '&& /[.!?]["', 'kratki redak "Zašto je to važno?" uzet kao tijelo'],
    ['run-level.ts', '&& !bibliography &&', '&&', 'zapis iza naslova literature uzet kao tijelo'],
    ['run-level.ts', 'const insideField = openFields > 0;', 'const insideField = false;', 'zapis u polju literature uzet kao tijelo'],
    ['run-level.ts', '|| !hasOnlyInlineFields(p)', '|| /<w:(?:fldSimple|fldChar)\\b/.test(p)', 'odlomak s poljem: 0,0,0,0'],
    ['run-level.ts', '|| !hasOnlyInlineFields(p)', '', 'tuđe ili nezatvoreno polje dirano'],
    ['run-level.ts', "  return !open.length;\n}", "  return true;\n}", 'tuđe ili nezatvoreno polje dirano'],
    ['xml-patch.ts', 'maskProtectedBlocks(xml.slice(start, end));\n    let p', '{ masked: xml.slice(start, end), restore: (s: string) => s };\n    let p', 'kontrola netaknuta: 0'],
    ['fixers.ts', 'if (rest.mostlySkipped)', 'if (false)', 'uspjeh uz preskočenu većinu (font)'],
    ['body-prose-remainder.ts', "if (skipped.length) notes", "if (false) notes", 'manjina prijavljena: undefined'],
    ['run-level.ts', 'const run = withoutOffToggles(source);', 'const run = source;', 'isključeni prekidači: 0,0,3,3'],
    ['run-level.ts', '(?:(?:rtl|vanish|bidi|keepNext|pageBreakBefore)\\b[^>]*w:val="(?:0|false|off)"', '(?:(?:rtl|vanish|bidi|keepNext|pageBreakBefore)\\b', 'uključen prekidač ne štiti run'],
    ['xml-patch.ts', 'for (const [start, end] of [...ranges, ...follows]', 'for (const [start, end] of [...ranges]', 'veličina kratkih rečenica: 5'],
    ['xml-patch.ts', "runs.every(run => Number(readRunProperty(run, 'size')) === dominant)", 'true', 'kratki redak izvan tijela promijenjen'],
    ['body-prose-remainder.ts', "if (left.length) notes", "if (false) notes", 'ostatak veličine prijavljen: undefined'],
  ])('mutacija %s: %s', async (file, from, to, expected) => {
    expect(await problems(file, from, to)).toContain(expected);
  }, 60_000);
});
