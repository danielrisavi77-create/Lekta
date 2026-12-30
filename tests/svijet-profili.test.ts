import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { slozi, zamijeni, dopuniDnevnik, PROVJERIO } from '../scripts/svijet/profili-core.mts';
import { cjelineTeksta, ispravi, jeTekst, nadiCitat, pokrivaVrstu, slozenTekst, snimka, uskladi, vrstaDokumenta, ucitajPotvrdu, type Izvor, type Potvrda, type Zapis } from '../scripts/svijet/izvori.mts';
import catalog from '../data/catalog/svijet-catalog.json';
import departments from '../data/profiles/svijet-departments.json';
import drafts from '../data/profiles/svijet-ba/drafts/svijet-ba.json';
import advisoryMap from '../data/profiles/advisory-map.json';

const izvor = { id: 'xx-uputa', title: 'Uputa', url: 'https://primjer.test/u.pdf', snapshotHash: 'a'.repeat(64) } as unknown as Izvor;
const pravilo = (vrijednost: unknown, extra: object = {}) => ({ vrijednost, citat: `citat za ${JSON.stringify(vrijednost)}`, ...extra });
const zapis = (id: string, pravila: Zapis['pravila'], extra: Partial<Zapis> = {}): Zapis =>
  ({ id, unos: `${id}-1`, ustanova: 'Univerzitet Primjer', jedinica: id.endsWith('-sve') ? 'Cijela ustanova' : 'Pravni fakultet', vrste: ['završni'], pravila, dokumenti: [izvor.url], ...extra });
const ustanove = [{
  id: 'xx-uni', naziv: 'Univerzitet Primjer',
  sastavnice: [
    { id: 'xx-uni-sve', naziv: 'Univerzitet Primjer' },
    { id: 'xx-uni-pf', naziv: 'Pravni fakultet' },
    { id: 'xx-uni-ef', naziv: 'Ekonomski fakultet' },
  ],
}];
type Obj = Record<string, any>;
const pokreni = (zapisi: Zapis[], bezDokaza: string[] = []) => slozi({
  zemlja: { kod: 'XX', naziv: 'Primjer' }, ustanove, potvrda: { zemlja: 'XX', provjereno: '2026-12-27', provjerio: 'agent', zapisi },
  dokaz: (z: Zapis, dim: string) => (bezDokaza.includes(`${z.id}|${dim}`) ? null : { izvor, mjesto: 'str. 1' }),
} as unknown as Parameters<typeof slozi>[0]) as unknown as { katalog: Obj[]; profili: Obj[]; odjeli: Obj[]; nacrti: Record<string, Obj[]>; napomene: string[] };

describe('generator profila po zemljama', () => {
  const opce = zapis('xx-uni-sve', { font: pravilo(['Arial']), prored: pravilo(1.5) });

  it('pravilo ustanove nasljeduje fakultet, a pravilo fakulteta je jace', () => {
    const out = pokreni([opce, zapis('xx-uni-pf', { font: pravilo(['Times New Roman', 'Calibri']) })]);
    const rules = (id: string) => out.profili.find((p) => p.id === id)?.rules;
    expect(rules('xx-uni-ef-zavrsni')).toMatchObject({ font: ['Arial'], spacing: 1.5 });
    expect(rules('xx-uni-pf-zavrsni')).toMatchObject({ font: ['Times New Roman', 'Calibri'], spacing: 1.5 });
  });

  it('cirilicna imena se razlikuju, prikazuju latinicom, a specijalisticki rad ima svoju vrstu', () => {
    const imena = (pisma: string[]) => slozi({
      zemlja: { kod: 'XX', naziv: 'Primjer', pisma }, nazivi: { 'Правни фак.': 'Правни факултет' },
      ustanove: [{ id: 'xx-uni', naziv: 'Универзитет Пример', sastavnice: [{ id: 'xx-uni-pf', naziv: 'Правни фак.' }, { id: 'xx-uni-pmf', naziv: 'Природно - математички факултет без својства правног лица' }] }],
      potvrda: { zemlja: 'XX', provjereno: '2026-12-27', provjerio: 'agent', zapisi: [zapis('xx-uni-pf', { font: pravilo(['Arial']) }, { ustanova: 'Универзитет Пример', jedinica: 'Правни фак.', vrste: ['specijalistički'] })] },
      dokaz: () => ({ izvor, mjesto: 'str. 1' }),
    });
    const lat = imena(['ćirilica', 'latinica']);
    expect(lat.katalog[0]).toMatchObject({ name: 'Univerzitet Primer', aliases: ['Универзитет Пример'], units: [{ name: 'Pravni fakultet' }, { name: 'Prirodno-matematički fakultet' }] });
    expect(lat.profili).toMatchObject([{ id: 'xx-uni-pf-specijalisticki', workTypes: ['specialist'] }]);
    expect(imena(['ćirilica']).katalog[0].units[0].name).toBe('Правни факултет');
  });

  it('nepotvrdjeno pravilo fakulteta ne boduje i ne zamjenjuje ga tiho vrijednost ustanove', () => {
    const out = pokreni([opce, zapis('xx-uni-pf', { font: pravilo(['Calibri']) })], ['xx-uni-pf|font']);
    const p = out.profili.find((x) => x.id === 'xx-uni-pf-zavrsni')!;
    expect(p.rules.font).toBeUndefined();
    expect(out.nacrti[p.id].find((e) => e.checkId === 'font')).toMatchObject({ status: 'draft', scored: false });
  });

  it('preporuka je advisory i nije bodovana; obveza jest', () => {
    const out = pokreni([zapis('xx-uni-pf', { font: pravilo(['Arial'], { preporuka: true }), prored: pravilo(1.5) })]);
    const e = out.nacrti['xx-uni-pf-zavrsni'];
    expect(e.find((x) => x.checkId === 'font')).toMatchObject({ status: 'advisory', scored: false, modality: 'recommendation' });
    expect(e.find((x) => x.checkId !== 'font')).toMatchObject({ status: 'verified', scored: true });
  });

  it('pravilo predmeta ostaje uz predmet i ne ulazi u fakultet', () => {
    const out = pokreni([zapis('xx-uni-pf', { font: pravilo(['Arial']) }, { opseg: { predmet: 'Povijest prava' } })]);
    expect(out.profili).toEqual([]);
    expect(out.odjeli).toHaveLength(1);
    expect(out.odjeli[0]).toMatchObject({ unitId: 'xx-uni-pf', name: 'Povijest prava', rules: { font: ['Arial'] } });
  });

  it('dva dokumenta s razlicitom vrijednoscu ne daju pravilo', () => {
    const out = pokreni([zapis('xx-uni-pf', { prored: pravilo(1) }), zapis('xx-uni-pf', { prored: pravilo(1.5) }, { unos: 'xx-uni-pf-2' })]);
    expect(out.profili).toEqual([]);
    expect(out.napomene.join()).toContain('propisuju razlicito');
  });

  it('drugi prolaz istog ulaza ne mijenja ni profile ni dnevnik', () => {
    const jedan = pokreni([opce]);
    expect(pokreni([opce])).toEqual(jedan);
    const izXx = (x: Obj) => String(x.id).startsWith('xx-');
    const tudji = { id: 'hrvatski' };
    const prvi = zamijeni([tudji] as never, jedan.profili as never, izXx as never);
    expect(zamijeni(prvi, jedan.profili as never, izXx as never)).toEqual(prvi);
    expect(prvi[0]).toEqual(tudji);
    const upis = dopuniDnevnik([], jedan.nacrti, 'xx-', '2026-12-27');
    expect(upis.length).toBeGreaterThan(0);
    expect(dopuniDnevnik(upis, jedan.nacrti, 'xx-', '2026-12-28')).toHaveLength(dopuniDnevnik(upis, jedan.nacrti, 'xx-', '2026-12-27').length);
  });
});

describe('dokaz citata', () => {
  it('citat preko granice odlomka i s drugim razmacima je isti citat; druga brojka nije', () => {
    expect(nadiCitat(['Font: Times New', 'Roman, veličina 12'], 'Times New Roman, veličina  12')).toBe(1);
    expect(nadiCitat(['prored 1,5 u tekstu'], 'prored 1,0 u tekstu')).toBe(0);
  });

  it('dokument dokazuje samo vrstu rada koju ureduje', () => {
    const tekst = ['Seminarski rad se piše fontom Arial. Diplomski rad spominjemo jednom. Seminarski rad ima uvod.'];
    expect(pokrivaVrstu('seminarski', 'https://x.test/upute.pdf', tekst)).toBe(true);
    expect(pokrivaVrstu('diplomski', 'https://x.test/upute.pdf', tekst)).toBe(false);
    expect(pokrivaVrstu('doktorski', 'https://x.test/uputa-doktorski-rad.pdf', ['Arial'])).toBe(true);
    expect(pokrivaVrstu('završni', 'https://x.test/uputstvo.pdf', ['Uputstvo za pisanje rada'])).toBe(true);
  });

  it('ispravak vrijedi samo za citat za koji je napisan', () => {
    const p = { zapisi: [zapis('xx-uni-pf', { font: pravilo(['Arial']) })] } as unknown as Potvrda;
    const i = { id: 'xx-uni-pf', pravilo: 'font', razlog: '', preporuka: true };
    expect(ispravi(p, [{ ...i, citat: 'drugi citat' }])).toHaveLength(1);
    expect(p.zapisi[0].pravila.font.preporuka).toBeUndefined();
    expect(ispravi(p, [{ ...i, citat: p.zapisi[0].pravila.font.citat }])).toEqual([]);
    expect(p.zapisi[0].pravila.font.preporuka).toBe(true);
  });
});

describe('zapisani podaci za Bosnu i Hercegovinu', () => {
  const unosi = Object.entries((drafts as unknown as { profiles: Record<string, Obj[] | { ruleEntries: Obj[] }> }).profiles)
    .flatMap(([id, v]) => (Array.isArray(v) ? v : v.ruleEntries).map((e) => ({ profil: id, ...e } as Obj)));

  it('svaki zapis kaze da je provjerio agent, nikad covjek', () => {
    const potvrdeni = unosi.filter((e) => e.status !== 'draft');
    expect(potvrdeni.length).toBeGreaterThan(500);
    expect(potvrdeni.filter((e) => e.verifiedBy !== PROVJERIO || e.confirmedVia !== 'agent-owner-order' || e.reviewedBy !== null)).toEqual([]);
    expect(PROVJERIO).toMatch(/^agent /);
  });

  it('nijedna preporuka ni nacrt nisu bodovani, a stroj ih demotira u analizi', () => {
    expect(unosi.filter((e) => e.scored && e.status !== 'verified')).toEqual([]);
    const map = advisoryMap as Record<string, string[]>;
    const savjeti = unosi.filter((e) => e.status === 'advisory');
    expect(savjeti.length).toBeGreaterThan(0);
    expect(savjeti.filter((e) => !map[e.profil]?.includes(e.checkId)).map((e) => `${e.profil}/${e.checkId}`)).toEqual([]);
  });

  it('id profila stane u granicu koju propusta analitika', () => {
    expect(unosi.map((e) => e.profil).filter((id) => id.length > 80)).toEqual([]);
  });

  it('odsjek pripada stvarnoj jedinici i nosi svoj unitId', () => {
    const ids = new Set((catalog as Obj[]).flatMap((i) => i.units.map((u: Obj) => u.id)));
    expect((departments as Obj[]).filter((d) => !ids.has(d.unitId))).toEqual([]);
  });

  it('svaki bodovani citat doslovno stoji u tekstu izvora, a sluzbena datoteka se ne cuva u repou', async () => {
    const registar = JSON.parse(readFileSync('data/sources/source-registry.json', 'utf8')) as Izvor[];
    const po = new Map(registar.map((s) => [s.id, s]));
    const strani = registar.filter((s) => s.snapshotPath?.startsWith('data/sources/svijet-'));
    expect(strani.length).toBeGreaterThan(300);
    expect(strani.filter((s) => !jeTekst(s.snapshotPath) || !/^[a-f0-9]{64}$/.test(s.original?.hash ?? '')).map((s) => s.id)).toEqual([]);
    const mape = readdirSync('data/sources').filter((m) => m.startsWith('svijet-'));
    const datoteke = mape.flatMap((m) => readdirSync(`data/sources/${m}`).map((d) => `data/sources/${m}/${d}`));
    expect(datoteke.sort()).toEqual(strani.map((s) => s.snapshotPath).sort());
    const krivo: string[] = [];
    for (const s of strani) if ((await snimka('.', s)).hash !== s.snapshotHash) krivo.push(s.id);
    for (const e of unosi.filter((x) => x.scored)) if (!nadiCitat((await snimka('.', po.get(e.sourceId)!)).dijelovi, e.quote)) krivo.push(`${e.profil}/${e.checkId}`);
    expect(krivo).toEqual([]);
  });

  it('tekst dokumenta cuva cjeline, pa stranica citata ostaje ista', () => {
    const stranice = ['Naslov\r\nUvod', '', 'Font: Arial, veličina 12\f'];
    const natrag = cjelineTeksta(slozenTekst(stranice));
    expect(natrag).toHaveLength(3);
    expect(nadiCitat(natrag, 'Font: Arial, veličina 12')).toBe(3);
    expect(nadiCitat(natrag, 'Font: Arial, veličina 11')).toBe(0);
  });

  it('nijedan ispravak nije zastario', () => {
    // Ulazna potvrda se u CI-ju nalazi u repou; bez nje se ispravci nemaju s cime usporediti.
    expect(ucitajPotvrdu('.', 'ba').zastarjeli).toEqual([]);
  });
});

describe('prijepis skena bez covjeka', () => {
  const ocr = 'Члан 5. Рад се пише фонтом Times Nev Roman, величина 12, прорел 1,5. Члан 6.';
  const citat = 'фонтом Times New Roman, величина 12, проред 1,5';

  it('sitna greska OCR-a prolazi i u prijepis ulazi procitani citat', () => {
    const out = uskladi(ocr, citat);
    expect(out).toBe('Члан 5. Рад се пише фонтом Times New Roman, величина 12, проред 1,5. Члан 6.');
    expect(nadiCitat([out!], citat)).toBe(1);
  });

  it('brojka procitana kao slicno slovo nije druga brojka, a stvarno druga jest', () => {
    const c = 'Маргине: горње 2,5цм, лево 3цм, десно 30мм';
    expect(uskladi('Маргине: горње 2,5цм, лево Зцм, десно ЗОмм', c)).toBe(c);
    expect(uskladi('Маргине: горње 2,5цм, лево 2цм, десно ЗОмм', c)).toBeNull();
  });

  it('druga brojka, drugi tekst i citat bez brojke s vise gresaka ne prolaze', () => {
    expect(uskladi(ocr.replace('12', '11'), citat)).toBeNull();
    expect(uskladi('Члан 5. Студент предаје рад служби у 12 примерака и 1,5 године чека.', citat)).toBeNull();
    expect(uskladi('Рад се пuшe фoнmoм Tines Nev Ronan', 'фонтом Times New Roman')).toBeNull();
  });
});

describe('slovenski skupni nazivi i web stranica kao izvor', () => {
  const ime = (d: string) => `https://uni.example.si/${d}.pdf`;
  it('"zakljucna dela" pokrivaju magisterij koji tekst spominje, ali ne i seminar', () => {
    const tekst = ['Zaključno delo na 1. in 2. stopnji (diplomsko, magistrsko delo). Seminarska naloga ni predmet navodil.'];
    expect(pokrivaVrstu('magistarski', ime('navodila-zakljucnih-del'), tekst)).toBe(true);
    expect(pokrivaVrstu('seminarski', ime('navodila-zakljucnih-del'), tekst)).toBe(false);
    expect(pokrivaVrstu('magistarski', ime('navodila-zakljucnih-del'), ['Zaključno delo študenta.'])).toBe(false);
  });
  it('zavrsni rad na master studijama pokriva master, a sam spomen mastera ne', () => {
    expect(pokrivaVrstu('magistarski', ime('pravilnik-zavrsnog-rada'), ['Завршни рад на мастер академским студијама је самосталан.'])).toBe(true);
    expect(pokrivaVrstu('magistarski', ime('pravilnik-zavrsnog-rada'), ['Завршни рад. Мастер студије уписују се посебно.'])).toBe(false);
  });
  it('stranica se cita kao dokument, a prolazna stranica zastite ne', () => {
    const b = (s: string) => new TextEncoder().encode(s);
    expect(vrstaDokumenta(b('<!doctype html><html lang="sl"><title>Navodila</title>'))).toBe('html');
    expect(vrstaDokumenta(b('<html><title>One moment, please...</title>'))).toBeNull();
  });
});

describe('zemlje s drugim pismom i drugim znacenjem iste rijeci', () => {
  it('japanski fakulteti ne stapaju se u jedan i svaki dobiva svoje pravilo', () => {
    const jp = [{ id: 'xx-jp', naziv: '京都大学', sastavnice: [{ id: 'xx-jp-sve', naziv: '京都大学' }, { id: 'xx-jp-a', naziv: '工学部' }, { id: 'xx-jp-b', naziv: '法学部' }] }];
    const z = { ...zapis('xx-jp-b', { prored: pravilo(1.5) }), ustanova: '京都大学', jedinica: '法学部' };
    const out = slozi({ zemlja: { kod: 'XX', naziv: 'Primjer' }, ustanove: jp, potvrda: { zemlja: 'XX', provjereno: '2026-12-27', provjerio: 'agent', zapisi: [z] }, dokaz: () => ({ izvor, mjesto: 'str. 1' }) } as unknown as Parameters<typeof slozi>[0]) as unknown as { katalog: Obj[]; profili: Obj[] };
    expect(out.katalog[0].units.map((u: Obj) => u.name)).toEqual(expect.arrayContaining(['工学部', '法学部']));
    expect(out.profili.map((p) => p.id)).toEqual(['xx-jp-b-zavrsni']);
  });
  it('"dissertation" je u Indiji i Portugalu magisterij, a bez zemlje doktorat', () => {
    const u = 'https://x.test/dissertation-guidelines.pdf';
    expect([pokrivaVrstu('magistarski', u, [], 'in'), pokrivaVrstu('doktorski', u, [], 'in'), pokrivaVrstu('doktorski', u, []), pokrivaVrstu('magistarski', u, [])]).toEqual([true, false, true, false]);
    expect(pokrivaVrstu('završni', 'https://x.test/a.pdf', ['卒業論文の書き方'], 'jp')).toBe(true);
    expect(pokrivaVrstu('doktorski', 'https://x.test/a.pdf', ['卒業論文の書き方'], 'jp')).toBe(false);
  });
  it('Abschlussarbeit je prvostupnicki i magistarski rad, a ne doktorat ni seminar', () => {
    const vrste = ['seminarski', 'završni', 'magistarski', 'doktorski'];
    const pokriva = (ime: string, zemlja: string) => vrste.map((v) => pokrivaVrstu(v, `https://x.test/${ime}.pdf`, [], zemlja));
    expect(pokriva('leitfaden-abschlussarbeit', 'de')).toEqual([false, true, true, false]);
    expect(pokriva('wissenschaftliche-arbeiten', 'at')).toEqual([true, true, true, false]);
    expect(pokriva('guide-memoire-de-master', 'ch')).toEqual([false, false, true, false]);
  });
  it('szakdolgozat ne dokazuje pravilo za doktorat ni za seminar, a doktori ertekezes samo za doktorat', () => {
    const vrste = ['seminarski', 'završni', 'diplomski', 'doktorski'];
    const pokriva = (ime: string): boolean[] => vrste.map((v) => pokrivaVrstu(v, `https://x.test/${ime}.pdf`, [], 'hu'));
    expect(pokriva('szakdolgozat-utmutato')).toEqual([false, true, true, false]);
    expect(pokriva('diplomamunka-kovetelmenyek')).toEqual([false, false, true, false]);
    expect(pokriva('doktori-ertekezes')).toEqual([false, false, false, true]);
    // Isti propis za oba rada: zavrsni ne smije ispasti zato sto se diplomski u tekstu spominje cesce.
    expect(vrste.map((v) => pokrivaVrstu(v, 'https://x.test/a.pdf', ['szakdolgozat; diplomamunka, mesterképzés'], 'hu'))).toEqual([false, false, true, false]);
    expect(vrste.map((v) => pokrivaVrstu(v, 'https://x.test/a.pdf', ['a szakdolgozat/diplomamunka formai követelményei; a diplomamunka terjedelme'], 'hu'))).toEqual([false, true, true, false]);
  });
});
