import type * as fixersModule from '../../src/repair/fixers';

type Fixers = Pick<typeof fixersModule, 'fontFixer' | 'lineSpacingFixer' | 'alignmentFixer'>;

const LONG = 'Izmišljena rečenica tijela rada koja je dovoljno duga da se prepozna kao običan tekst odlomka.';
const SHORT = 'Izmišljena kratka rečenica tijela.';
const rPr = (size: number | null = 28, extra = '') =>
  `<w:rPr>${extra}<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>${size === null ? '' : `<w:sz w:val="${size}"/>`}</w:rPr>`;
const run = (text: string, size: number | null = 28, extra = '') => `<w:r>${rPr(size, extra)}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (content: string, props = '') => `<w:p><w:pPr>${props}</w:pPr>${content}</w:p>`;
const styled = (id: string, content: string) => para(content, `<w:pStyle w:val="${id}"/>`);
const field = (instr: string) => '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  `<w:r><w:instrText xml:space="preserve"> ${instr.slice(0, 9)}</w:instrText></w:r><w:r><w:instrText xml:space="preserve">${instr.slice(9)} </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('(Horvat, 2020)')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const cited = (instr: string) => para(run(LONG + ' ') + field(instr) + run('.'));
const control = (content: string) => `<w:sdt><w:sdtPr><w:tag w:val="MENDELEY_CITATION"/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`;

const style = (id: string, name: string, inner = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${inner}</w:style>`;
const styles = (...extra: string[]) => stylesWith('', ...extra);
const stylesWith = (pPrDefault: string, ...extra: string[]) => '<w:styles><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>' + pPrDefault + '</w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' + extra.join('') + '</w:styles>';

const visible = (xml: string) => [...xml.matchAll(/<w:(?:t|instrText)\b[^>]*>[^<]*<\/w:(?:t|instrText)>|<w:fldChar[^>]*>/g)].map(m => m[0]).join('');
const count = (xml: string, part: string) => xml.split(part).length - 1;

/** Prazan popis znači da popravak tijela zahvaća tijelo, ostavlja zaštićeno i ne javlja lažan uspjeh. */
export function proseRunProblems(m: Fixers): string[] {
  const issues: string[] = [];
  const steps = {
    font: (parts: any) => m.fontFixer(parts, { fontName: 'Calibri', deep: true, bodyOnly: true }),
    velicina: (parts: any) => m.fontFixer(parts, { fontSizePt: 12, deep: true, bodyOnly: true }),
    prored: (parts: any) => m.lineSpacingFixer(parts, 1.5, true, true),
    poravnanje: (parts: any) => m.alignmentFixer(parts, 'both', true, true),
  };
  const repair = (name: string, body: string, stylesXml = styles()) => {
    const source = `<w:document><w:body>${body}</w:body></w:document>`;
    let parts: any = { documentXml: source, stylesXml };
    const out: Record<string, ReturnType<typeof m.fontFixer>> = {};
    for (const [key, step] of Object.entries(steps)) {
      out[key] = step(parts);
      parts = out[key].parts;
      if (step(parts).applied) issues.push(`${name}: drugi prolaz mijenja (${key})`);
    }
    const xml = parts.documentXml as string;
    if (visible(xml) !== visible(source)) issues.push(`${name}: tekst ili polje promijenjeni`);
    return { xml, out };
  };
  const fixed = (xml: string) => [count(xml, 'w:ascii="Calibri"'), count(xml, '<w:sz w:val="24"/>'), count(xml, 'w:line="360"'), count(xml, '<w:jc w:val="both"/>')].join();
  const expect = (label: string, actual: unknown, wanted: unknown) => { if (actual !== wanted) issues.push(`${label}: ${actual}`); };

  // (a) Tijelo u vlastitom stilu, uz naslov, natpis i ćeliju koji ostaju isti.
  const kept = [styled('Heading1', run(LONG)), styled('Natpis', run(LONG)), `<w:tbl><w:tr><w:tc>${styled('Tijelorada', run(LONG))}</w:tc></w:tr></w:tbl>`];
  const own = repair('vlastiti stil', styled('Tijelorada', run(LONG, null)).repeat(5) + styled('Tijelorada', run(SHORT, null)) + kept.join(''),
    styles(style('Tijelorada', 'Tijelo rada'), style('Heading1', 'heading 1', '<w:pPr><w:outlineLvl w:val="0"/></w:pPr>'), style('Natpis', 'Natpis')));
  expect('vlastiti stil tijela', fixed(own.xml), '6,6,6,6');
  if (kept.some(part => !own.xml.includes(part))) issues.push('naslov, natpis ili ćelija promijenjeni');
  const list = '<w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr>';
  for (const [name, inner] of [['Literatura rada', ''], ['Moj blok', '<w:basedOn w:val="Citat"/>'], ['Sredina', '<w:pPr><w:jc w:val="center"/></w:pPr>'],
    ['Nabrojano', '<w:basedOn w:val="Osnova"/>'], ['Uvučeno', '<w:pPr><w:ind w:left="720"/></w:pPr>'], ['Programski kod', '']]) {
    const other = styled('Poseban', run(LONG)).repeat(4);
    const xml = repair(name, para(run(LONG)).repeat(2) + other, styles(style('Poseban', name, inner), style('Citat', 'Dugi citat'), style('Osnova', 'Osnova', list))).xml;
    if (!xml.includes(other)) issues.push(`stil "${name}" uzet kao tijelo`);
  }

  // Isti neutralni stil uz tijelo u zadanom stilu je istaknuti blok, a poništena uvlaka nije zapreka.
  const block = styled('Poseban', run(LONG)).repeat(3);
  if (!repair('manjinski stil', para(run(LONG)).repeat(6) + block, styles(style('Poseban', 'Moj tekst'))).xml.includes(block)) issues.push('manjinski stil uzet kao tijelo');
  const reset = styles(style('Poseban', 'Moj tekst', '<w:basedOn w:val="Osnova"/><w:pPr><w:ind w:left="0"/></w:pPr>'), style('Osnova', 'Osnova', '<w:pPr><w:ind w:left="1440"/></w:pPr>'));
  expect('stil s poništenom uvlakom', fixed(repair('poništena uvlaka', block, reset).xml), '3,3,3,3');
  // Hrvatski Word prevodi id popisa: dobiva samo font, jednako kao `ListParagraph`.
  for (const id of ['ListParagraph', 'Odlomakpopisa']) for (const items of [3, 8]) {
    const xml = repair('popis ' + id, para(run(LONG)).repeat(5) + styled(id, run(LONG)).repeat(items), styles(style(id, 'List Paragraph', '<w:pPr><w:ind w:left="720"/></w:pPr>'))).xml;
    expect(`popis ${id} ${items}`, fixed(xml), `${5 + items},5,5,5`);
  }

  // (b) Polje u retku i citatna kontrola; sadržaj, natpis i polje preko dva odlomka ostaju.
  for (const instr of ['ADDIN ZOTERO_ITEM CSL_CITATION {"a":1}', 'ADDIN EN.CITE', 'CITATION Hor20 \\l 1050']) {
    expect('odlomak s poljem', fixed(repair('polje', cited(instr).repeat(3)).xml), '9,9,3,3');
  }
  const inside = control(run('(Horvat, 2020)'));
  const sdt = repair('kontrola', para(run(LONG + ' ') + inside + run('.')).repeat(3));
  expect('odlomak s kontrolom', fixed(sdt.xml), '6,6,3,3');
  expect('kontrola netaknuta', count(sdt.xml, inside), 3);
  expect('kontrola prijavljena', sdt.out.font.skippedActions?.join().includes('kontrolama sadržaja'), true);
  const nested = control(inside + run('iza unutarnje'));
  expect('ugniježđena kontrola netaknuta', count(repair('ugniježđena', para(run(LONG) + nested + run('.')).repeat(3)).xml, nested), 3);
  const filled = repair('puna kontrola', para(run('Kratko. ') + control(run(LONG))).repeat(3));
  expect('tekst u kontroli nije uspjeh', filled.out.font.reason, 'unsupported-structure');
  const foreign = [cited('PAGEREF _Toc1 \\h'), cited('SEQ Slika \\* ARABIC'),
    para(run(LONG) + '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ADDIN ZOTERO_ITEM </w:instrText></w:r>')];
  const mixed = repair('tuđa polja', para(run(LONG)).repeat(5) + foreign.join(''));
  if (foreign.some(part => !mixed.xml.includes(part))) issues.push('tuđe ili nezatvoreno polje dirano');
  expect('tuđa polja uz tijelo', fixed(mixed.xml), '5,5,5,5');
  expect('manjina prijavljena', mixed.out.font.skippedActions?.[0]?.includes('odlomaka 3'), true);

  // Većina preskočena: ništa se ne mijenja i ne javlja se uspjeh.
  const most = para(run(LONG)) + cited('SEQ Slika \\* ARABIC').repeat(4);
  const skipped = repair('većina', most);
  for (const [key, out] of Object.entries(skipped.out)) {
    if (out.applied || out.reason !== 'unsupported-structure') issues.push(`uspjeh uz preskočenu većinu (${key})`);
  }

  // Preskočena većina koja je već ispravna, izravno ili iz `docDefaults`, nije razlog za odustajanje.
  const tab = '<w:r><w:tab/></w:r>';
  const right = stylesWith('<w:pPrDefault><w:pPr><w:spacing w:line="360" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr></w:pPrDefault>');
  const wrong = para(run(LONG), '<w:spacing w:line="240" w:lineRule="auto"/><w:jc w:val="left"/>').repeat(3);
  const inherited = repair('docDefaults', para(run(LONG) + tab).repeat(6) + wrong, right);
  expect('ispravno iz docDefaults', [inherited.out.prored.applied, inherited.out.poravnanje.applied, inherited.out.prored.skippedActions].join(), 'true,true,');
  const theme = `<w:r><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/></w:rPr><w:t>${LONG}</w:t></w:r>`;
  const themed = repair('font teme', para(theme + tab).repeat(6) + para(run(LONG)).repeat(3)).out.font;
  expect('nepoznat font teme', [themed.applied, themed.skippedActions?.[0]?.includes('odlomaka 6')].join(), 'true,true');
  expect('definicija tabulatora', fixed(repair('tabulatori', para(run(LONG), '<w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs>').repeat(3)).xml), '3,3,3,3');

  // (c) Google Docs piše isključene prekidače u svaki run i odlomak; uključeni i dalje štite.
  const off = '<w:keepNext w:val="0"/><w:pageBreakBefore w:val="0"/><w:bidi w:val="0"/>';
  const google = para(run(LONG, 28, '<w:vertAlign w:val="baseline"/><w:rtl w:val="0"/>'), off);
  expect('isključeni prekidači', fixed(repair('Google Docs', google.repeat(3)).xml), '3,3,3,3');
  const rtl = run('desno', 28, '<w:rtl/>') + run('gore', 28, '<w:vertAlign w:val="superscript"/>') + run('skriveno', 28, '<w:vanish w:val="1"/>');
  if (count(repair('uključeni prekidači', para(run(LONG) + rtl).repeat(3)).xml, rtl) !== 3) issues.push('uključen prekidač ne štiti run');

  // (d) Kratka rečenica iste krive veličine prati tijelo; ručni naslov, natpis i druga veličina ne.
  const other = [para(run(SHORT, 20)), para(run('Miješane veličine ') + run('u kratkoj rečenici.', 20)), para(run('Ručni podebljani naslov rada.', 28, '<w:b/>')), para(run('Ručni naslov bez točke')),
    para(run('1. Numerirani ručni naslov.')), para(run('Slika 1. Izmišljeni natpis.')), `<w:tbl><w:tr><w:tc>${para(run(SHORT))}</w:tc></w:tr></w:tbl>`];
  const cover = para(run('Izmišljeni redak naslovnice rada.'));
  const half = repair('pola veličine', cover + para(run(LONG)).repeat(5) + para(run(SHORT)).repeat(2) + other.join(''));
  expect('veličina kratkih rečenica', count(half.xml, '<w:sz w:val="24"/>'), 7);
  if ([cover, ...other].some(part => !half.xml.includes(part))) issues.push('kratki redak izvan tijela promijenjen');
  expect('ostatak veličine prijavljen', half.out.velicina.skippedActions?.join(), 'Izvan osnovnog teksta (tablice, natpisi, sadržaj, kratki redci) ostaje 14 pt (odlomaka 6)');
  // Kratki redci s točkom koji nisu tijelo, ni u zadanom ni u vlastitom stilu tijela.
  const emphasis = (tag: string) => run('Istaknuti ručni podnaslov rada.', 28, tag);
  const lines: Array<[string, string]> = [...['Shema 1. Izmišljeni prikaz modela.', 'Graf 2. Izmišljeno kretanje cijena.', 'Source: Izmišljeni autor.', 'Izradio autor prema podacima.',
    'Zagreb, 12. rujna 2024.', 'Izmišljeni, I. (2020). Kratki zapis.', 'Zašto je to važno?'].map((t): [string, string] => [t, run(t)]),
    ['podcrtano', emphasis('<w:u w:val="single"/>')], ['koso', emphasis('<w:i/>')]];
  for (const id of ['Normal', 'Tijelorada']) for (const [name, content] of lines) {
    const line = styled(id, content);
    const xml = repair(name, styled(id, run(LONG)).repeat(4) + line, styles(style('Tijelorada', 'Tijelo rada'))).xml;
    if (!xml.includes(line)) issues.push(`kratki redak "${name}" uzet kao tijelo`);
  }
  const entry = para(run('Izmišljeni zapis bez godine.'));
  if (!repair('literatura', para(run(LONG)).repeat(4) + para(run('Popis literature')) + entry).xml.includes(entry)) issues.push('zapis iza naslova literature uzet kao tijelo');
  const linked = para(run(LONG + ' ') + field('HYPERLINK "x"'));
  const manager = repair('polje literature', para(run(LONG)).repeat(4) + para('<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ADDIN ZOTERO_BIBL </w:instrText></w:r>' + run(LONG))
    + entry + linked + para(run(LONG) + '<w:r><w:fldChar w:fldCharType="end"/></w:r>') + para(run(SHORT))).xml;
  if (!manager.includes(entry) || !manager.includes(linked)) issues.push('zapis u polju literature uzet kao tijelo');
  expect('tekst iza polja literature', count(manager, '<w:sz w:val="24"/>'), 5);
  expect('čist rad bez napomene', repair('čisto', para(run(LONG)).repeat(3)).out.velicina.skippedActions, undefined);
  return issues;
}
