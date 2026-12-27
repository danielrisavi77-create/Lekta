import { describe, expect, it } from 'vitest';
// @ts-expect-error alat je obican .mjs bez tipova
import { izvuciPravila } from '../discovery/svijet/izvuci.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { procitajDokument } from '../discovery/svijet/pravila.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { bezSpojnica } from '../scripts/source-watch/read.mjs';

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
    'ПОСЛОВНА ТАЈНА Члан 11', 'Услови за упис у наредну школску годину Члан 11', 'Мотивационо писмо (фонт Times, pt 12).',
    'Naslov: samo velike črke, velikost 12, razmik vrstic: enojni.', 'Enačba naj bo v pisavi Cambria Math, velikost 12.',
  ])('nije pravilo za tekst rada: %s', (tekst) => { expect(iz(tekst).pravila).toEqual({}); });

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
