import { describe, expect, it } from 'vitest';
import { analyzeElementStructure } from '../analysis/element-structure';
import { CAPTION_LIST_RUNS_AFTER_TOC, captionBodyFromDom, captionListOffers, withoutCaptionListEntries } from '../analysis/caption-lists';
import { parseXml } from '../docx/parser';
import { elementCaptionRepairableItem } from '../ui/repair-items';
import { applyFixers, type FixerRequest } from './apply-fixers';
import { captionBodyFromXml } from './element-caption-list';
import { validateAssistedParams } from './contract/assisted-request-policy';
import { readZip, writeZip } from './zip-codec';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
const run = (text: string, rPr = '') => `<w:r>${rPr}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (text: string, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${run(text)}</w:p>`;
const code = (instruction: string, result: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instruction} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${result}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const TBL = '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>Podatak</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
const PIC = '<w:p><w:r><w:drawing/></w:r></w:p>';
const TOC = p('Sadržaj', '<w:pStyle w:val="Naslov1"/>') + `<w:p>${code('TOC \\o "1-3" \\h \\z \\u', '1. Uvod 3')}</w:p>`;
const UVOD = p('1. Uvod', '<w:pStyle w:val="Naslov1"/>') + p('Kako pokazuje Tablica 1, odaziv raste.');
const NATPISI = p('Tablica 1. Odaziv mladih') + TBL + p('Tekst.') + p('Tablica 2. Uzorak &amp; razdoblje') + TBL + p('Izvor: autor.');

async function docx(body: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  return writeZip([
    { name: '[Content_Types].xml', data: enc.encode('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>') },
    { name: 'word/document.xml', data: enc.encode(`<w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`) },
    { name: 'word/styles.xml', data: enc.encode(`<w:styles ${NS}><w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Naslov1"><w:name w:val="heading 1"/></w:style></w:styles>`) },
    { name: 'word/settings.xml', data: enc.encode(`<w:settings ${NS}></w:settings>`) },
  ]);
}
const part = async (bytes: Uint8Array, name = 'word/document.xml') => new TextDecoder().decode((await readZip(bytes)).find((entry) => entry.name === name)!.data);
const visible = (xml: string) => [...xml.matchAll(/<w:p(?=[\s>])[\s\S]*?<\/w:p>/g)].map((m) => [...m[0].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((t) => t[1]).join(''));
const request = (...kinds: Array<'table' | 'figure' | 'chart'>): FixerRequest => ({ fixerId: 'element-caption-fixer', ruleId: 'popis', params: { version: 1, elements: [], lists: kinds.map((kind) => ({ kind, title: kind === 'table' ? 'Popis tablica' : 'Popis slika', placement: 'after-toc' })) } });
const popravi = async (body: string, ...kinds: Array<'table' | 'figure' | 'chart'>) => {
  const ulaz = await docx(body);
  const zahtjev = [request(...(kinds.length ? kinds : ['table' as const]))];
  const prvi = await applyFixers(ulaz, zahtjev);
  return { ulaz, prvi, drugi: await applyFixers(prvi.docxBytes, zahtjev), xml: await part(prvi.docxBytes) };
};

describe('popis tablica i slika', () => {
  it('umece popis iza sadrzaja sa stvarnim natpisima; autorov tekst je isti, drugi prolaz ne mijenja nista', async () => {
    const { ulaz, prvi, drugi, xml } = await popravi(TOC + UVOD + NATPISI);
    expect(prvi.changelog).toHaveLength(1);
    expect(prvi.integrityFailure ?? null).toBeNull();
    const prije = visible(await part(ulaz));
    const poslije = visible(xml);
    expect(poslije.slice(0, 5)).toEqual(['Sadržaj', '1. Uvod 3', 'Popis tablica', 'Tablica 1. Odaziv mladih', 'Tablica 2. Uzorak &amp; razdoblje']);
    expect([...poslije.slice(0, 2), ...poslije.slice(5)]).toEqual(prije);
    expect(xml).toContain(' TOC \\h \\z \\c &quot;Tablica&quot; ');
    expect(xml.split('SEQ Tablica \\* ARABIC')).toHaveLength(3);
    expect(xml).toContain('<w:pPr><w:pStyle w:val="Naslov1"/></w:pPr><w:r><w:t xml:space="preserve">Popis tablica');
    expect(await part(prvi.docxBytes, 'word/settings.xml')).toContain('<w:updateFields w:val="true"/>');
    expect(drugi.changelog).toEqual([]);
    expect(drugi.skippedReasons.popis).toBe('already-ok');
    expect(drugi.docxBytes).toEqual(prvi.docxBytes);
  });

  it('tablice i slike dobivaju zasebne popise', async () => {
    const { xml } = await popravi(TOC + UVOD + NATPISI + PIC + p('Slika 1. Karta') , 'table', 'figure');
    expect(visible(xml).slice(2, 7)).toEqual(['Popis tablica', 'Tablica 1. Odaziv mladih', 'Tablica 2. Uzorak &amp; razdoblje', 'Popis slika', 'Slika 1. Karta']);
    expect(xml).toContain('SEQ Slika');
  });

  it('Wordov natpis sa SEQ poljem ostaje kakav jest, i kad je broj po poglavlju', async () => {
    const natpis = `<w:p>${run('Tablica 2.')}${code('SEQ Tablica \\* ARABIC \\s 1', '1')}${run(' Odaziv')}</w:p>`;
    const { xml } = await popravi(TOC + UVOD + natpis + TBL);
    expect(xml).toContain(natpis);
    expect(visible(xml).slice(2, 4)).toEqual(['Popis tablica', 'Tablica 2.1 Odaziv']);
  });

  it('broj u vlastitom sidru bez upucivanja prelazi u polje, a uz REF se popis ne umece', async () => {
    const natpis = `<w:p>${run('Tablica ')}<w:bookmarkStart w:id="7" w:name="LektaCaption_a"/>${run('1')}<w:bookmarkEnd w:id="7"/>${run('. Odaziv')}</w:p>`;
    const { xml } = await popravi(TOC + UVOD + natpis + TBL);
    expect(xml).toContain('SEQ Tablica');
    expect(xml).not.toContain('LektaCaption_a');
    expect(xml).not.toContain('w:bookmarkEnd');
    const uz = await popravi(TOC + UVOD + `<w:p>${run('U tablici ')}${code('REF LektaCaption_a \\h', '1')}</w:p>` + natpis + TBL);
    expect(uz.prvi.skippedReasons.popis).toBe('unsupported-structure');
  });

  const T = (tekst: string) => p(tekst) + TBL;
  const nije: Array<[string, string]> = [
    ['brojevi ne idu redom 1..n', T('Tablica 1. Prva') + T('Tablica 3. Treca')],
    ['broj po poglavlju upisan rukom', T('Tablica 2.1. Prva')],
    ['natpis bez opisa (opis je u sljedecem odlomku)', T('Tablica 1.')],
    ['natpis nije uz element, popis bi bio nepotpun', T('Tablica 1. Prva') + p('Tekst.') + p('Tablica 2. Sama') + p('Tekst.')],
    ['natpis u celiji', T('Tablica 1. Prva') + TBL.replace('Podatak', 'Tablica 2. U celiji')],
    ['broj je u pracenoj izmjeni', `<w:p>${run('Tablica ')}<w:ins w:id="1" w:author="a">${run('1')}</w:ins>${run('. Prva')}</w:p>${TBL}`],
    ['recenica umjesto natpisa', T('Tablica 1 prikazuje odaziv')],
  ];
  it.each(nije)('ne umece kad %s', async (_opis, tijelo) => {
    const { ulaz, prvi } = await popravi(TOC + UVOD + tijelo);
    expect(prvi.skippedReasons.popis).toBe('unsupported-structure');
    expect(prvi.docxBytes).toEqual(ulaz);
  });

  it.each([
    ['bez natpisa', TOC + UVOD + TBL, 'no-target'],
    ['popis vec postoji', TOC + p('Popis tablica') + p('Tablica 1. Odaziv mladih 4') + UVOD + NATPISI, 'already-ok'],
    ['zajednicki popis vec postoji', TOC + p('Popis slika i tablica') + UVOD + NATPISI, 'already-ok'],
    ['nema ni sadrzaja ni Uvoda', p('Tekst.') + NATPISI, 'unsupported-structure'],
    ['iza sadrzaja odmah ide tekst', TOC + p('Obican odlomak koji nije naslov nego nastavak teksta rada.') + NATPISI, 'unsupported-structure'],
  ])('ne umece: %s', async (_opis, tijelo, razlog) => {
    const { ulaz, prvi } = await popravi(tijelo);
    expect(prvi.skippedReasons.popis).toBe(razlog);
    expect(prvi.docxBytes).toEqual(ulaz);
  });

  it('bez sadrzaja ide ispred Uvoda, i ispred prijeloma koji Uvodu pripada', async () => {
    const prijelom = '<w:p><w:pPr><w:sectPr/></w:pPr></w:p>';
    const { xml } = await popravi(p('Sažetak') + prijelom + UVOD + NATPISI);
    expect(xml.indexOf('Popis tablica')).toBeLessThan(xml.indexOf(prijelom));
    expect(visible(xml).slice(0, 2)).toEqual(['Sažetak', 'Popis tablica']);
  });

  it('analiza i popravak isto opisuju tijelo rada', () => {
    const tijelo = `${TOC}${UVOD}${NATPISI}<w:sdt><w:sdtPr/><w:sdtContent>${p('Unutra')}</w:sdtContent></w:sdt><w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="1"/></w:tabs><w:pageBreakBefore/></w:pPr><w:hyperlink w:anchor="x">${run('a')}</w:hyperlink><w:r><w:t xml:space="preserve"/><w:tab/><w:t>b</w:t><w:br w:type="page"/></w:r><w:bookmarkStart w:id="1" w:name="x"/><w:bookmarkEnd w:id="1"/></w:p><w:p><w:fldSimple w:instr=" SEQ Slika "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p>${PIC}`;
    const xml = `<w:document ${NS}><w:body>${tijelo}</w:body></w:document>`;
    const dom = captionBodyFromDom(parseXml(xml, 'test').getElementsByTagName('w:body')[0]);
    const djeca = [...tijelo.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:sdt>[\s\S]*?<\/w:sdt>|<w:p>[\s\S]*?<\/w:p>/g)].map((m) => ({ tag: m[0].match(/^<w:(\w+)/)![1], start: m.index!, end: m.index! + m[0].length, xml: m[0] }));
    expect(captionBodyFromXml(djeca)).toEqual(dom);
    expect(captionListOffers(dom)[0]).toEqual({ kind: 'table', state: 'ready', title: 'Popis tablica', count: 2 });
  });

  it('gard: rucni sadrzaj postaje automatski i kad je uz njega zatrazen popis', async () => {
    const ulaz = await docx(p('Sadržaj') + p('1. Uvod ........ 3') + p('2. Zaključak ........ 9') + UVOD + NATPISI + p('2. Zaključak', '<w:pStyle w:val="Naslov1"/>'));
    const izlaz = await applyFixers(ulaz, [request('table'), { fixerId: 'toc-field-fixer', ruleId: 'sadrzaj', params: { target: { sadrzajParagraphIndex: 1 } } }]);
    const xml = await part(izlaz.docxBytes);
    expect(xml).toContain('TOC \\o');
    expect(xml.includes('TOC \\h \\z \\c'), 'zastavica u caption-lists.ts mora pratiti stvarni redoslijed').toBe(CAPTION_LIST_RUNS_AFTER_TOC);
  });
});

describe('natpisi uz popis i susjedna sidra', () => {
  it('natpisi i popis u istom kliku: Tablica 1 i Slika 1 ostaju 1, sidro izmedju odlomaka ostaje', async () => {
    const tijelo = `${TOC}${UVOD}<w:bookmarkStart w:id="3" w:name="moje"/>${p('Tablica 1. Odaziv')}${TBL}<w:bookmarkEnd w:id="3"/>${p('Tekst.')}<w:p><w:r><w:drawing><a:blip xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"/></w:drawing></w:r></w:p>${p('Slika 1. Karta')}`;
    const ulaz = await docx(tijelo);
    const doc = parseXml(await part(ulaz), 'test');
    const odlomci = [...doc.getElementsByTagName('w:p')].map((node, index) => ({ index: index + 1, text: node.textContent ?? '' }));
    const stavke = elementCaptionRepairableItem({ details: { elementStructure: analyzeElementStructure(doc, odlomci), hasTocField: true, sadrzajParagraphIndex: 1 } }, { requireListsWhenElements: true });
    expect(stavke).toHaveLength(2);
    const zahtjevi = stavke.map(({ fixerId, ruleId, params }) => ({ fixerId, ruleId, params }));
    const prvi = await applyFixers(ulaz, zahtjevi);
    const xml = await part(prvi.docxBytes);
    expect(prvi.changelog).toHaveLength(2);
    expect(prvi.integrityFailure ?? null).toBeNull();
    expect(visible(xml).filter((tekst) => /^(?:Tablica|Slika) /.test(tekst))).toEqual(['Tablica 1. Odaziv', 'Slika 1. Karta', 'Tablica 1. Odaziv', 'Slika 1. Karta']);
    expect(xml).toContain('<w:bookmarkStart w:id="3" w:name="moje"/>');
    expect(xml).toContain('<w:bookmarkEnd w:id="3"/>');
    expect((await applyFixers(prvi.docxBytes, zahtjevi)).changelog).toEqual([]);
  });
});

describe('popis tablica i slika: ponuda', () => {
  const analiza = (tijelo: string, details: object = {}) => {
    const doc = parseXml(`<w:document ${NS}><w:body>${tijelo}</w:body></w:document>`, 'test');
    const odlomci = [...doc.getElementsByTagName('w:p')].map((node, index) => ({ index: index + 1, text: node.textContent ?? '' }));
    return { details: { elementStructure: analyzeElementStructure(doc, odlomci), hasTocField: true, sadrzajParagraphIndex: 1, ...details } };
  };
  const ponuda = (rezultat: object, profil: object) => elementCaptionRepairableItem(rezultat, profil).filter((item) => item.ruleId === 'element-list-repair-assisted');

  it('nudi se uz potvrdu kad profil popis trazi, a server prima isti zahtjev', () => {
    const [stavka] = ponuda(analiza(TOC + UVOD + NATPISI), { requireListsWhenElements: true });
    expect(stavka).toMatchObject({ label: 'Popis tablica', violated: true, requiresConfirmation: true, matchKeys: ['Popisi slika i tablica'] });
    expect(validateAssistedParams('element-caption-fixer', stavka.params)).toBe(true);
  });

  const trazi = { requireListsWhenElements: true };
  const bezPonude: Array<[string, string, object, object]> = [
    ['profil popis ne trazi', TOC + UVOD + NATPISI, {}, {}],
    ['profil nije provjeren', TOC + UVOD + NATPISI, { ...trazi, statusKey: 'partial' }, {}],
    ['rad vec ima popis', TOC + p('Popis tablica') + UVOD + NATPISI, trazi, {}],
    ['natpisa nema', TOC + UVOD + TBL, trazi, {}],
  ];
  it.each(bezPonude)('ne nudi se kad %s', (_opis, tijelo, profil, details) => {
    expect(ponuda(analiza(tijelo, details), profil)).toEqual([]);
  });

  it('uz rucni sadrzaj ponuda prati redoslijed popravaka', () => {
    expect(ponuda(analiza(TOC + UVOD + NATPISI, { hasTocField: false }), trazi)).toHaveLength(CAPTION_LIST_RUNS_AFTER_TOC ? 1 : 0);
  });

  it('stavka popisa ne broji se kao natpis tablice', () => {
    const tekstovi = ['Popis tablica', 'Tablica 1. Odaziv 4', '', 'Uvod', 'Tablica 1. Odaziv'].map((text) => ({ text }));
    expect(withoutCaptionListEntries(tekstovi).map(({ text }) => text)).toEqual(['Popis tablica', 'Uvod', 'Tablica 1. Odaziv']);
  });

  it('stavka popisa nije uputa iz recenice', () => {
    const { details } = analiza(TOC + p('Popis tablica') + p('Tablica 1. Odaziv mladih') + UVOD + p('Tablica 1. Odaziv mladih') + TBL);
    expect(details.elementStructure.references.map((entry) => entry.paragraphIndex)).toEqual([6]);
  });
});
