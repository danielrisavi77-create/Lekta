import { describe, expect, it } from 'vitest';
// @ts-expect-error alat je obican .mjs bez tipova
import { izvuciPravila } from '../discovery/svijet/izvuci.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { procitajDokument, stranicaUmjestoDokumenta } from '../discovery/svijet/pravila.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { bezSpojnica, readDocument } from '../scripts/source-watch/read.mjs';

type Vrijednost = { vrijednost: unknown; citat: string; mjesto: string };
const iz = (...tekst: string[]) => izvuciPravila(tekst.map((text, i) => ({ text, locator: `stranica ${i + 1}` }))) as { pravila: Record<string, Vrijednost>; sporno: Record<string, Vrijednost[]> };
const m = (gore: number, dolje: number, lijevo: number, desno: number) => ({ gore, dolje, lijevo, desno });

describe('vrijednosti pravila iz teksta pravilnika', () => {
  it('cita vrijednost, doslovan citat i stranicu', () => {
    const izvor = 'Rad se piše fontom Times New Roman, veličine 12, prored 1,5. Margine: lijeva 3,5 cm, ostale 2,5 cm.';
    const { pravila, sporno } = iz('Uvodne odredbe.', izvor);
    expect(sporno).toEqual({});
    expect(pravila.font.vrijednost).toEqual(['Times New Roman']);
    expect(pravila.velicina.vrijednost).toBe(12);
    expect(pravila.prored.vrijednost).toBe(1.5);
    expect(pravila.margine.vrijednost).toEqual(m(2.5, 2.5, 3.5, 2.5));
    for (const p of Object.values(pravila)) { expect(izvor).toContain(p.citat); expect(p.mjesto).toBe('stranica 2'); }
  });

  it('cita cirilicu, slovenski i engleski, a citat ostavlja u izvornom pismu', () => {
    const cir = iz('Рад се пише фонтом Times New Roman, величина слова 12 pt, проред 1,5, маргине све по 2 цм.').pravila;
    expect([cir.velicina.vrijednost, cir.prored.vrijednost, cir.margine.vrijednost]).toEqual([12, 1.5, m(2, 2, 2, 2)]);
    expect(cir.prored.citat).toContain('проред');
    expect(iz('Besedilo naj bo napisano s pisavo Arial, velikost 12 pt, razmik med vrsticami 1,5.').pravila).toMatchObject({ font: { vrijednost: ['Arial'] }, velicina: { vrijednost: 12 }, prored: { vrijednost: 1.5 } });
    expect(iz('Besedilo je napisano z velikostjo črk 12 in 1,5-vrstičnim razmikom. Robovi: levo 3 cm, desno, zgoraj in spodaj 2,5 cm.').pravila).toMatchObject({ velicina: { vrijednost: 12 }, prored: { vrijednost: 1.5 }, margine: { vrijednost: m(2.5, 2.5, 3, 2.5) } });
    expect(iz('Текстот се пишува со големина на букви 12, проред 1,5. Маргини: лева 3 cm, десна, горна и долна 2,5 cm.').pravila).toMatchObject({ velicina: { vrijednost: 12 }, prored: { vrijednost: 1.5 }, margine: { vrijednost: m(2.5, 2.5, 3, 2.5) } });
    expect(iz('Margins: top/bottom 20 mm, left/right 18 mm').pravila.margine.vrijednost).toEqual(m(2, 2, 1.8, 1.8));
  });

  it.each([
    ['Lijeva margina treba iznositi 3 cm (radi uvezivanja), a ostale tri margine po 2,5 cm.', m(2.5, 2.5, 3, 2.5)],
    ['Користити маргине: 3,5 cm лијева, а по 2,5 cm горња, доња и десна.', m(2.5, 2.5, 3.5, 2.5)],
    ['Margine trebaju iznositi: gornja i lijeva 3,5 cm, donja i desna 3 cm.', m(3.5, 3, 3.5, 3)],
    ['Margine: gornja 2,5 cm, lijeva 3 cm.', undefined],
    ['Margine su 2,5 mm sa svih strana.', undefined],
    ['Маргине: Лева 2,5 цм, Десна 1,5 UM, Горња 2,5 цм, Доња 2,5 цм', undefined],
    ['Robovi: 2,5 cm na notranji strani lista, 2 cm na zunanji strani lista. Glava strani je leva oziroma desna, zgoraj.', undefined],
    ['Rad se štampa sa marginama od 20 - 30 mm sa svih strana.', undefined],
  ])('margine: %s', (tekst, ocekivano) => { expect(iz(tekst).pravila.margine?.vrijednost).toEqual(ocekivano); });

  it.each([
    ['cs', 'Základní text práce: písmo Times New Roman, velikost 12 b., řádkování 1,5. Okraje stránky: horní 2,5 cm, dolní 2,5 cm, levý 3,5 cm, pravý 2 cm. Nadpisy kapitol velikost 14.', { gore: 2.5, dolje: 2.5, lijevo: 3.5, desno: 2 }],
    ['pl', 'Tekst pracy: czcionka Times New Roman, rozmiar 12 pkt, interlinia 1,5 wiersza. Marginesy: górny 2,5 cm, dolny 2,5 cm, lewy 3,5 cm, prawy 2 cm. Przypisy: rozmiar 10 pkt.', { gore: 2.5, dolje: 2.5, lijevo: 3.5, desno: 2 }],
    ['pt', 'O texto deve ser digitado em fonte Times New Roman, tamanho 12, com espaçamento 1,5 entre linhas. Margens: superior e esquerda de 3 cm; inferior e direita de 2 cm. Notas de rodapé em tamanho 10.', { gore: 3, dolje: 2, lijevo: 3, desno: 2 }],
    ['tr', 'Tez metni Times New Roman yazı tipi ile 12 punto ve 1,5 satır aralığı ile yazılmalıdır. Kenar boşlukları: soldan 4 cm, üstten 3 cm, alttan 2,5 cm, sağdan 2,5 cm. Dipnotlar 10 punto yazılır.', { gore: 3, dolje: 2.5, lijevo: 4, desno: 2.5 }],
  ])('cita pravila na jeziku %s', (_jezik, tekst, margine) => {
    const { pravila, sporno } = iz(tekst);
    expect(sporno).toEqual({});
    expect([pravila.font?.vrijednost, pravila.velicina?.vrijednost, pravila.prored?.vrijednost, pravila.margine?.vrijednost]).toEqual([['Times New Roman'], 12, 1.5, margine]);
  });
  it('uvlaka, izbor velicina i margina s brojem ispred ne daju krivu vrijednost', () => {
    expect(iz('Tekst wyjustowany z pojedynczą interlinią, wcięcie pierwszego wiersza akapitu 1,25').pravila.prored?.vrijednost).toBe(1);
    expect(iz('Tekst pracy: czcionka o rozmiarze 10 lub 11 pkt.').pravila.velicina).toBeUndefined();
    expect(iz('Text in tables and figures: font 10.').pravila.velicina).toBeUndefined();
    expect(iz('Tekst pracy: po 2,5 cm marginesy górny, dolny i prawy, natomiast margines lewy 3,0 cm.').pravila.margine).toBeUndefined();
  });
  it('stranica za provjeru posjetitelja nije dokument bez pravila', () => {
    const html = (t: string) => new TextEncoder().encode(`<html><title>${t}</title></html>`);
    const je = (url: string, contentType: string, t: string) => stranicaUmjestoDokumenta({ url, contentType, bytes: html(t) });
    expect(je('https://a.xx/upute.pdf', 'text/html', 'One moment, please...')).toBe(true);
    expect(je('https://a.xx/upute', 'text/html; charset=utf-8', 'Just a moment...')).toBe(true);
    expect(je('https://a.xx/upute', 'text/html', 'Upute za diplomski rad')).toBe(false);
    expect(je('https://a.xx/upute.pdf', 'application/pdf', 'x')).toBe(false);
  });
  it('cita japanske upute', () => {
    const r = iz('本文は明朝体、英数字はTimes New Romanとし、文字の大きさは10.5ポイントとする。余白は上下左右とも各３０ｍｍとする。行間は1.5とする。');
    expect(r.pravila.font?.vrijednost).toEqual(['Times New Roman', '明朝']);
    expect(r.pravila.velicina?.vrijednost).toBe(10.5);
    expect(r.pravila.margine?.vrijednost).toEqual(m(3, 3, 3, 3));
    expect(r.pravila.prored?.vrijednost).toBe(1.5);
    expect(r.pravila.velicina?.citat).toMatch(/^本文は.*10\.5$/);
    expect(iz('余白：上35mm、下30mm、左右25mm').pravila.margine?.vrijednost).toEqual(m(3.5, 3, 2.5, 2.5));
  });
  it('japanski PDF bez ugradene tablice znakova daje tekst', async () => {
    // "本文は明朝体で10.5ポイントとする。" u kodiranju Shift JIS; font i tablica znakova nisu u datoteci.
    const sadrzaj = 'BT /F1 10 Tf 60 700 Td <967b95b682cd96be92a991cc82c531302e35837c83438393836782c682b782e98142> Tj ET';
    const objekti = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
      '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${sadrzaj.length}>>stream\n${sadrzaj}\nendstream`,
      '<</Type/Font/Subtype/Type0/BaseFont/MS-Mincho/Encoding/90ms-RKSJ-H/DescendantFonts[6 0 R]>>',
      '<</Type/Font/Subtype/CIDFontType2/BaseFont/MS-Mincho/CIDSystemInfo<</Registry(Adobe)/Ordering(Japan1)/Supplement 2>>/DW 1000/FontDescriptor 7 0 R>>',
      '<</Type/FontDescriptor/FontName/MS-Mincho/Flags 6/FontBBox[0 -200 1000 900]/ItalicAngle 0/Ascent 859/Descent -140/CapHeight 700/StemV 80>>'];
    let pdf = '%PDF-1.4\n'; const mjesta = objekti.map((o, i) => { const m0 = pdf.length; pdf += `${i + 1} 0 obj${o}endobj\n`; return m0; });
    const xref = pdf.length;
    pdf += `xref\n0 8\n0000000000 65535 f \n${mjesta.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 8/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
    const doc = await readDocument({ url: 'https://a.jp/x.pdf', contentType: 'application/pdf', bytes: new TextEncoder().encode(pdf) }) as { blocks: { text: string }[] };
    expect(izvuciPravila(doc.blocks).pravila.velicina?.vrijednost).toBe(10.5);
  });
  it('japanski naslov, biljeska i raspon nisu pravilo teksta', () => {
    expect(iz('見出しはMSゴシック、12ポイントとする。脚注は10ポイント。').pravila).toEqual({});
    expect(iz('文字の大きさは10〜12ポイントとする。文字は10ポイント以上とする。').pravila.velicina).toBeUndefined();
    expect(iz('見出しはゴシック体、本文は明朝体とする。').pravila.font?.vrijednost).toEqual(['明朝']);
  });
  it('margine u incima postaju centimetri', () => {
    expect(iz('The margins should be: left 1.5 inches, right 1 inch, top 1 inch and bottom 1 inch.').pravila.margine?.vrijednost).toEqual(m(2.54, 2.54, 3.81, 2.54));
    expect(iz('Margins: left: 4 cm (1.6 inches); bottom: 3 cm (1.2 inches); top and right: 2.5 cm').pravila.margine?.vrijednost).toEqual(m(2.5, 3, 4, 2.5));
    expect(iz('Main text line spacing 1 ½').pravila.prored?.vrijednost).toBe(1.5);
    expect(iz('Margins: 1" on all sides.').pravila.margine?.vrijednost).toEqual(m(2.54, 2.54, 2.54, 2.54));
  });
  it('novine, jedan redak i mjere naslova nisu pravilo teksta', () => {
    expect(iz('Haber metni: The New York Times, 2019.').pravila.font).toBeUndefined();
    expect(iz('O texto deve usar fonte Times ou Arial.').pravila.font?.vrijednost).toEqual(['Arial', 'Times']);
    expect(iz('Texto do setor empresarial.').pravila.font).toBeUndefined();
    expect(iz('Tez adı metin içinde büyük harflerle tek satır yazılır.').pravila.prored).toBeUndefined();
    expect(iz('Ana metin 12 punto, dip notlar 10 punto yazılır.').pravila.velicina?.vrijednost).toBe(12);
  });
  it('raspon velicina i pismo jednadzbe nisu vrijednost teksta', () => {
    expect(iz('Doporučená velikost písma základního textu je 11 až 12 bodů.').pravila.velicina).toBeUndefined();
    expect(iz('Pod rovnicí se uvádí vysvětlení použitých symbolů písmem Calibri.').pravila.font).toBeUndefined();
  });
  it('velicina naslova i fusnote ne postaje velicina teksta', () => {
    expect(iz('Besedilo v kazalih je pisano v pisavi Arial 11.').pravila.velicina).toBeUndefined();
    expect(iz('Naslovi poglavlja: Times New Roman, veličina 14. Tekst rada piše se slovima veličine 12. Fusnote veličine 10.').pravila.velicina.vrijednost).toBe(12);
    expect(iz('Naslov poglavlja piše se veličinom slova 14.').pravila.velicina).toBeUndefined();
    expect(iz('Проред у тексту рада треба бити од 1,0 до 1,14.').pravila.prored).toBeUndefined();
    expect(iz('Dva primjerka biografije, font size 14.').pravila.velicina).toBeUndefined();
    expect(iz('Tehnički uvjeti: font Arial, prored 1,5.').pravila.prored).toMatchObject({ vrijednost: 1.5, nejasno: true });
    expect(iz('Tekst rada piše se proredom 1,5.').pravila.prored).not.toHaveProperty('nejasno');
  });

  it('granica i opis zatecenog teksta nisu propisana vrijednost', () => {
    expect(iz('Проредот на текстот не треба да биде повеќе од 1,5.').pravila.prored).toBeUndefined();
    expect(iz('Prored teksta može biti najviše 1,5.').pravila.prored).toBeUndefined();
    expect(iz('До овде текстот е пишуван со 12 типографски точки, без зголемен проред помеѓу редовите (single).').pravila).toEqual({});
    expect(iz('Rad ima najmanje 30 stranica teksta pisanog veličinom slova 12.').pravila.velicina.vrijednost).toBe(12);
  });

  it('citat margina ne obuhvaca recenicu iza njih', () => {
    expect(iz('Margine 2,5 cm sa svih strana. Broj stranice dolje desno.').pravila.margine.citat).toBe('Margine 2,5 cm sa svih');
  });

  it.each([
    'the doctoral thesis dissertations, then to as source states: "processing author, year" (Times New Roman, 12 pt)',
    'кратак опис рада и кључне речи на српском, а затим на енглеском језику, писан фонтом Times New Roman Italic 10',
    'Primjer oblikovanja teksta: Arial, 12 pt, prored 1,5.',
    'Text in footnotes uses Arial, 12 pt.',
    'ПОСЛОВНА ТАЈНА Члан 11', 'Услови за упис у наредну школску годину Члан 11', 'Мотивационо писмо (фонт Times, pt 12).',
    'Naslov: samo velike črke, velikost 12, razmik vrstic: enojni.', 'Enačba naj bo v pisavi Cambria Math, velikost 12.',
  ])('nije pravilo za tekst rada: %s', (tekst) => { expect(iz(tekst).pravila).toEqual({}); });

  it('iznimka za biljeske ne zamjenjuje citat preporuke za glavni tekst', () => {
    const { font, velicina } = iz('The recommended font for the main text is Times New Roman 12 pts, except for footnotes, which are written in Times New Roman 10 pts.').pravila;
    expect(font.citat).toBe('The recommended font for the main text is Times New Roman');
    expect(velicina.vrijednost).toBe(12);
  });

  it('rijeci iza vrijednosti govore na sto se odnosi', () => {
    expect(iz('Font Arial, veličina 12 za tekst, veličina 10 za fusnote.').pravila.velicina).toMatchObject({ vrijednost: 12 });
    expect(iz('Font Arial, veličina 12 za tekst.').pravila.velicina).not.toHaveProperty('nejasno');
  });

  it('nevidljiva spojnica iz .doc-a ne ostaje u citatu', () => {
    expect(bezSpojnica('маundefinedкедонски јазик, undefined value')).toBe('македонски јазик, undefined value');
  });

  it('citat ne pocinje usred rijeci', () => {
    const izvor = `${'Pristupnik uredno oblikuje svoj završni tekst prema uputama ustanove '.repeat(3)}te bira font Arial.`;
    expect(izvor.split(' ')).toContain(iz(izvor).pravila.font.citat.split(' ')[0]);
    expect(izvor).toContain(iz(izvor).pravila.font.citat);
  });

  it('dvije razlicite vrijednosti ostaju sporne, a izbor pisama nije spor', () => {
    const { pravila, sporno } = iz('Tekst rada piše se proredom 1,5.', 'Tekst rada piše se proredom 1,15.');
    expect(pravila.prored).toBeUndefined();
    expect(sporno.prored.map((x) => [x.vrijednost, x.mjesto])).toEqual([[1.5, 'stranica 1'], [1.15, 'stranica 2']]);
    expect(iz('Tekst se piše fontom Times New Roman ili Arial.').pravila.font.vrijednost).toEqual(['Arial', 'Times New Roman']);
  });

  it('sken cita rjecnikom jezika ustanove, a necitljiv sken javlja kao zapreku', async () => {
    const jezici: string[] = [];
    const alat = (pages: string[] | null) => ({ reader: { read: async () => ({ value: { scanned: true, blocks: [] } }) }, citacSkena: (j: string) => { jezici.push(j); return async () => pages && { pages, cut: true }; } });
    expect(await procitajDokument({ bytes: new Uint8Array() }, 'sr', alat(['Uvod', 'Рад се пише проредом 1,5.']))).toMatchObject({ sken: true, procitano: 'prvih 2 stranica', pravila: { prored: { vrijednost: 1.5, mjesto: 'stranica 2' } } });
    expect(await procitajDokument({ bytes: new Uint8Array() }, 'sr', alat(null))).toEqual({ sken: true, zapreka: 'sken se ne može pročitati' });
    expect(jezici).toEqual(['sr', 'sr']);
  });
});
