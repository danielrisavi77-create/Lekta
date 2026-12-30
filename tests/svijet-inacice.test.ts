import { describe, expect, it } from 'vitest';
// @ts-expect-error alat je obican .mjs bez tipova
import { inacice, opisi, vazece } from '../scripts/svijet-crawler/inacice.mjs';

type Red = { najnovija: { url: string } | null; starije: { url: string }[] };
/** Izmisljeni nalazi; sha je adresa osim kad test treba isti dokument. */
const n = (url: string, naziv: string, sha = url, ustanova = 'u') => ({ ustanova, drzava: 'XX', url, naziv, vrsta: 'dokument', presuda: 'upute', sha });
const W = 'https://fax.example/wp-content/uploads';
const zamjene = (nalazi: ReturnType<typeof n>[]) => inacice(nalazi).redci.filter((r: Red) => r.najnovija).map((r: Red) => [r.najnovija?.url, ...r.starije.map((s: { url: string }) => s.url)]);

describe('inacice istog dokumenta', () => {
  it.each([
    ['hr', 'Upute za izradu diplomskog rada, rujan 2022.', `${W}/2022/09/upute-diplomski-rujan-2022.pdf`, 'Upute za izradu diplomskog rada, srpanj 2025.', `${W}/2025/07/upute-diplomski-srpanj-2025-1.pdf`],
    ['sl', 'Navodila za izdelavo diplomskega dela 2019/20', `${W}/2019/10/navodila-diplomsko-delo-2019-20.pdf`, 'Navodila za izdelavo diplomskega dela 2024/25', `${W}/2024/10/navodila-diplomsko-delo-2024-25.pdf`],
    ['sr cirilica', 'Упутство за израду мастер рада 2018. године', `${W}/a1.pdf`, 'Упутство за израду мастер рада 2023. године', `${W}/a1.pdf?v=2`],
    ['hu', 'Szakdolgozati útmutató 2021. szeptember', `${W}/szakdolgozati_utmutato_2021.pdf`, 'Szakdolgozati útmutató 2024. február', `${W}/szakdolgozati_utmutato_2024.pdf`],
    ['de', 'Leitfaden Masterarbeit, Stand 12.03.2020', `${W}/leitfaden-masterarbeit-12.03.2020.pdf`, 'Leitfaden Masterarbeit, Stand 01.10.2024', `${W}/leitfaden-masterarbeit-01.10.2024.pdf`],
  ])('%s: novija zamjenjuje stariju', (_, stariNaziv, stariUrl, noviNaziv, noviUrl) => {
    expect(zamjene([n(stariUrl, stariNaziv, '1'), n(noviUrl, noviNaziv, '2')])).toEqual([[noviUrl, stariUrl]]);
  });

  it('godina iz mape vrijedi kad je u imenu nema, uz manju sigurnost', () => {
    const { redci, sazetak } = inacice([n(`${W}/2021/10/pravilnik-o-zavrsnom-radu.pdf`, 'Pravilnik o završnom radu', '1'), n(`${W}/2024/09/pravilnik-o-zavrsnom-radu.pdf`, 'Pravilnik o završnom radu', '2')]);
    expect(redci).toMatchObject([{ najnovija: { godina: 2024, izvorGodine: 'mapa' }, starije: [{ godina: 2021 }], sigurnost: 'srednja' }]);
    expect(sazetak).toEqual({ skupina: 1, starijih: 1, nejasnih: 0 });
  });

  it('kraj razdoblja vazenja i akademska godina ne prave dokument novijim', () => {
    expect(opisi(n(`${W}/a.pdf`, 'SZABÁLYZAT hatály 2023.09.01-2026.03.18')).datumi).toEqual([20230901]);
    expect(opisi(n(`${W}/upute-25-26.pdf`, 'Upute')).datumi).toEqual([20250000]);
    expect(opisi(n(`${W}/upute.pdf`, 'Upute 2025/26')).datumi).toEqual([20250000]);
  });

  const par = (a: string, b: string, mapaA = W, mapaB = W) => [n(`${mapaA}/2019/01/${a}-2019.pdf`, `${a} 2019`, '1'), n(`${mapaB}/2024/01/${b}-2024.pdf`, `${b} 2024`, '2')];
  it.each([
    ['razliciti odjeli u nazivu', par('upute diplomski germanistika', 'upute diplomski anglistika')],
    ['razlicite razine', par('upute za zavrsni rad', 'upute za diplomski rad')],
    ['razlicite vrste dokumenta', par('pravilnik o diplomskom radu', 'upute o diplomskom radu')],
    ['isto ime na poddomenama dvaju odjela', par('szakdolgozati utmutato', 'szakdolgozati utmutato', 'https://angol.example.hu', 'https://enek.example.hu')],
    ['izmjene i dopune ne zamjenjuju osnovni pravilnik', par('pravilnik o zavrsnom radu', 'izmjene i dopune pravilnika o zavrsnom radu')],
    ['ni jedne izmjene druge', par('Änderungsordnung Masterarbeit', 'Änderungsordnung Masterarbeit')],
    ['nije pravilo ni uputa', par('raspored obrana diplomski', 'raspored obrana diplomski')],
    ['dva priloga nisu ista inacica', par('prilog-1 upute', 'prilog-2 upute')],
  ])('negativna kontrola: %s', (_, nalazi) => {
    expect(inacice(nalazi).redci).toEqual([]);
  });

  const U = 'Upute za diplomski rad';
  it.each([
    ['nema godine', [n(`${W}/u.pdf`, U, '1'), n('https://fax.example/uploads/u.pdf', `${U} 2024`, '2')], 'nema godine'],
    ['ista godina', [n(`${W}/u-2024.pdf`, U, '1'), n(`${W}/u-2024-1.pdf`, U, '2')], 'izjednaceno'],
    ['starije po imenu ucitano kasnije', [n(`${W}/2022/01/u-2024.pdf`, U, '1'), n(`${W}/2025/01/u-2020.pdf`, U, '2')], 'mapa proturjeci nazivu'],
    ['samo "Upute"', [n(`${W}/2020/01/upute.pdf`, 'Upute', '1'), n(`${W}/2024/01/upute.pdf`, 'Upute', '2')], 'naziv ne kaze o cemu je'],
  ])('nejasno, bez zamjene: %s', (_, nalazi, razlog) => {
    expect(inacice(nalazi).redci).toMatchObject([{ najnovija: null, starije: [], sigurnost: 'nejasno', razlog }]);
  });

  it('PDF i Word iste godine su jedna inacica, pa se starija oznacuje', () => {
    const [stara, pdf, docx] = [`${W}/u-diplomski-2021.pdf`, `${W}/u-diplomski-2024.pdf`, `${W}/u-diplomski-2024.docx`];
    const { redci } = inacice([n(docx, U, '3'), n(stara, U, '1'), n(pdf, U, '2')]);
    expect(redci).toMatchObject([{ najnovija: { url: pdf, oblici: [pdf, docx] }, starije: [{ url: stara }], sigurnost: 'visoka' }]);
    expect(inacice([n(docx, U, '3'), n(pdf, U, '2')]).sazetak).toEqual({ skupina: 1, starijih: 0, nejasnih: 0 });
  });

  it.each([
    ['dva razlicita PDF-a', [`${W}/u-diplomski-2024.pdf`, `${W}/u-diplomski-2024-1.pdf`]],
    ['dva PDF-a i Word', [`${W}/u-diplomski-2024.pdf`, `${W}/u-diplomski-2024-1.pdf`, `${W}/u-diplomski-2024.docx`]],
    ['razliciti mjeseci u imenu', [`${W}/u-diplomski-rujan-2024.pdf`, `${W}/u-diplomski-srpanj-2024.docx`, `${W}/u-diplomski-2024.pdf`]],
  ])('negativna kontrola oblika: %s ostaje nejasno', (_, adrese) => {
    expect(inacice(adrese.map((a) => n(a, U))).redci).toMatchObject([{ najnovija: null, starije: [], sigurnost: 'nejasno' }]);
  });

  it('isti sha na dvije adrese je jedan dokument, a druga ustanova se ne mijesa', () => {
    const a = `${W}/2020/01/upute-diplomski.pdf`;
    expect(inacice([n(a, U, '1'), n(`${W}/2024/01/upute-diplomski.pdf`, U, '1')]).redci).toEqual([]);
    expect(inacice([n(a, U, '1'), n(`${W}/2024/01/upute-diplomski.pdf`, U, '2', 'druga')]).redci).toEqual([]);
  });

  it('vazeci popis gubi samo sigurno starija izdanja, i to na svim adresama', () => {
    const M = 'Doktori Szabalyzat szakdolgozat';
    const nalazi = [
      n(`${W}/d-2013_ii_15-2013_vii_31.pdf`, `${M}, hataly: 2013.II.15 - 2013.VII.31.`, '1'), n(`${W}/kopija/d.pdf`, M, '1'),
      n(`${W}/d-2016_-ii_-1-tol.original.pdf`, `${M}, hataly: 2016. II. 1-tol`, '2'), n(`${W}/u-2024.pdf`, U, '3'), n(`${W}/u-2024-1.pdf`, U, '4'),
    ];
    const { redci } = inacice(nalazi);
    expect(vazece(nalazi, redci).map((x) => x.sha)).toEqual(['2', '3', '4']);
    expect(vazece(nalazi, [])).toEqual(nalazi);
  });
});
