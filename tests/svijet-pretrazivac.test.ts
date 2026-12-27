import { describe, expect, it } from 'vitest';
// @ts-expect-error alat je obican .mjs bez tipova
import { dopuni, mozeBitiVisoko, nadredenaNaIstomWebu, nazivUstanove } from '../scripts/svijet-crawler/registar.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { bezPonavljanja, imaPravila, oblikovanje, pretraziSastavnicu } from '../discovery/svijet/pretrazi.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { jePravilo, sastaviPojmove, svedi, vrijednost } from '../discovery/svijet/pojmovi.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { jedanPoNazivu, nazivIzNaslova, urediJedinice } from '../discovery/svijet/jedinice.mjs';

const pojmovi = sastaviPojmove(['bs', 'sr', 'sl', 'en']);
const html = (naslov: string, tijelo: string) => ({ contentType: 'text/html', bytes: new TextEncoder().encode(`<title>${naslov}</title>${tijelo}`) });

/** Izmisljena ustanova: adresa -> sadrzaj; sve ostalo ne postoji. */
function ustanova(stranice: Record<string, { contentType: string; bytes: Uint8Array }>) {
  const trazeno: string[] = [];
  return {
    trazeno,
    fetcher: { get: async (url: string) => { trazeno.push(url); return stranice[url] ? { kind: 'dohvaceno', url, ...stranice[url] } : { kind: 'nestalo', reason: 'HTTP 404' }; } },
    reader: {
      read: async ({ input }: { input: { url: string; bytes: Uint8Array } }) => {
        const t = new TextDecoder().decode(input.bytes);
        const links = [...t.matchAll(/<a href="([^"]+)">([^<]*)</g)].map((m) => ({ href: m[1], text: m[2] }));
        return { value: { title: /<title>([^<]*)/.exec(t)?.[1] ?? '', links, text: t.replace(/<[^>]+>/g, ' ') } };
      },
    },
  };
}
const PRAVILA = html('', 'Font Times New Roman 12 pt, prored 1,5, margine 2,5 cm.');
const jedinica = { id: 'xx-proba', naziv: 'Proba', web: 'https://proba.example/' };

describe('pretrazivac pravila za bilo koju zemlju', () => {
  it('cirilicu i latinicu svodi na isti oblik', () => {
    expect(svedi('Правилник о завршним радовима')).toBe(svedi('Pravilnik o završnim radovima'));
  });

  it('prepoznaje pravila na vise jezika, a sam rad, obranu i izvjestaj ne', () => {
    for (const t of ['Упутство за израду мастер рада', 'Navodila za izdelavo magistrskega dela', 'Thesis formatting guidelines', 'Pravilnik o izradi i odbrani završnog rada']) expect(jePravilo(t, '', pojmovi), t).toBe(true);
    for (const t of ['Odbrana magistarskog rada kandidata', 'Izvještaj o radu fakulteta', 'Raspored ispita']) expect(jePravilo(t, '', pojmovi), t).toBe(false);
    expect(vrijednost('Odbrana magistarskog rada', '', pojmovi)).toBeLessThan(vrijednost('Pravilnik o odbrani magistarskog rada', '', pojmovi));
  });

  it('dolazi do dokumenta koji je samo ugradjen u stranicu, prije objava o obranama', async () => {
    const u = ustanova({
      'https://proba.example/': html('Fakultet', `${Array.from({ length: 40 }, (_, i) => `<a href="/odbrana-${i}">Odbrana magistarskog rada</a>`).join('')}<a href="/dokumenti">Dokumenti</a>`),
      'https://proba.example/dokumenti': html('Dokumenti', '<a href="/uputstvo-za-pisanje-zavrsnog-rada">Uputstvo za pisanje završnog rada</a>'),
      'https://proba.example/uputstvo-za-pisanje-zavrsnog-rada': html('Uputstvo za pisanje završnog rada', '<iframe src="/files/zavrsni-uputstvo.pdf"></iframe>'),
      'https://proba.example/files/zavrsni-uputstvo.pdf': PRAVILA,
    });
    const n = await pretraziSastavnicu(jedinica, ['bs'], u);
    expect(n.dokumenti.map((d: { url: string }) => d.url)).toEqual(['https://proba.example/files/zavrsni-uputstvo.pdf']);
    expect(imaPravila(n.dokumenti[0].oblik)).toBe(true);
    expect(u.trazeno.some((x) => x.includes('odbrana'))).toBe(false);
  });

  it('nedostupnu ustanovu prijavljuje kao nedostupnu, a ne kao ustanovu bez pravila', async () => {
    const n = await pretraziSastavnicu(jedinica, ['bs'], ustanova({}));
    expect(n).toMatchObject({ stranica: 0, zapreka: 'HTTP 404', dokumenti: [] });
  });

  it('staru http adresu i ugasenu podstranicu iz registra zamjenjuje naslovnicom preko https', async () => {
    const n = await pretraziSastavnicu({ ...jedinica, web: 'http://proba.example/en/' }, ['bs'], ustanova({ 'https://proba.example/': html('F', '<a href="/uputstvo-zavrsni-rad.pdf">Uputstvo za završni rad</a>'), 'https://proba.example/uputstvo-zavrsni-rad.pdf': PRAVILA }));
    expect(n).toMatchObject({ zapreka: null, dokumenti: [{ url: 'https://proba.example/uputstvo-zavrsni-rad.pdf' }] });
  });

  it('fakultet bez vlastite domene ostaje u svojoj mapi sveucilista', async () => {
    const u = ustanova({
      'https://proba.example/ef': html('Ekonomski', '<a href="/ef/dokumenti">Dokumenti za završni rad</a><a href="/mf/pravila">Pravila za završni rad</a>'),
      'https://proba.example/ef/dokumenti': html('Dokumenti', ''), 'https://proba.example/mf/pravila': html('Pravila', ''),
    });
    await pretraziSastavnicu({ ...jedinica, web: 'https://proba.example/ef', podstranica: true }, ['bs'], u);
    expect(u.trazeno).toContain('https://proba.example/ef/dokumenti');
    expect(u.trazeno.some((x) => x.includes('/mf/'))).toBe(false);
  });

  it('dokument na tudjoj domeni ne uzima kao pravilo ustanove', async () => {
    const n = await pretraziSastavnicu(jedinica, ['bs'], ustanova({ 'https://proba.example/': html('F', '<a href="https://drugi.test/uputstvo-zavrsni-rad.pdf">Uputstvo za završni rad</a>'), 'https://drugi.test/uputstvo-zavrsni-rad.pdf': PRAVILA }));
    expect(n.dokumenti).toEqual([]);
  });

  it('istu datoteku na dvije adrese broji jednom', () => {
    expect(bezPonavljanja([{ url: 'a', sha256: '1' }, { url: 'b', sha256: '1' }, { url: 'c', sha256: null }, { url: 'd', sha256: null }]).map((d: { url: string }) => d.url)).toEqual(['a', 'c', 'd']);
  });

  it('spomen opsega ili citiranja nije pravilo oblikovanja', () => {
    expect(imaPravila(oblikovanje('Naslov (Times New Roman, 14)'))).toBe(true);
    expect(imaPravila(oblikovanje('Rad ima 40 stranica, a citira se prema APA stilu.'))).toBe(false);
  });
});

describe('popis jedinica', () => {
  const s = (id: string, web: string, ostalo = {}) => ({ id, naziv: id, web, ...ostalo });
  it('dopuna dodaje skolu koje nema u registru, a postojecu ne udvostrucuje', () => {
    const ror = [{ id: 'https://ror.org/1', names: [], links: [{ type: 'website', value: 'http://www.a.ba/bs' }] }];
    const d = dopuni('BA', ror, { BA: [{ naziv: 'A', web: 'https://a.ba/' }, { naziv: 'Visoka škola B', web: 'https://b.ba/' }], HR: [{ naziv: 'C', web: 'https://c.hr/' }] });
    expect(d.map((x: { id: string }) => x.id)).toEqual(['https://ror.org/1', 'dopuna:b.ba']);
    expect(mozeBitiVisoko(d[1])).toBe(true);
  });
  it('japanska vijest koja spominje fakultet nije sastavnica', () => {
    const s = (naziv: string, i: number) => ({ id: `jp-a-${i}`, naziv, web: `https://f${i}.a.jp/` });
    const [u] = jedanPoNazivu([{ id: 'jp-a', sastavnice: ['A大学', '工学部', '経済学部・経済学研究科', '医学部 Faculty of Medicine', '工学部への寄附', '理学部紀要', '01/18 公開セミナー 理学研究科 主催', '医学部医学科同窓会【広仁会】', 'Faculty of Law'].map(s) }]) as { sastavnice: { naziv: string }[] }[];
    expect(u.sastavnice.map((x) => x.naziv)).toEqual(['A大学', '工学部', '経済学部・経済学研究科', '医学部 Faculty of Medicine', 'Faculty of Law']);
  });
  it('japanski fakultet s dodatkom poveznice ostaje pod svojim nazivom, a opca poveznica ne', () => {
    const [u] = jedanPoNazivu([{ id: 'jp-a', sastavnice: ['A大学', '農学部オリジナルサイトへ', '医学部医学科（詳細はこちら）', '法学部ホームページ', '学部ホームページ', '学部・大学院', '大学院'].map((naziv, i) => ({ id: `jp-a-${i}`, naziv, web: `https://x${i}.a.ac.jp/` })) }]);
    expect(u.sastavnice.map((x) => x.naziv)).toEqual(['A大学', '農学部', '医学部医学科', '法学部']);
  });
  it('isti fakultet na pomocnoj adresi broji se jednom, a naziv je bez HTML zapisa', () => {
    const [u] = jedanPoNazivu([{ id: 'xx-a', sastavnice: [
      { id: 'xx-a-sve', naziv: 'A', web: 'https://a.xx/' },
      { id: 'xx-a-diplomky', naziv: 'Fakulta umění', web: 'https://diplomky.fu.a.xx/' },
      { id: 'xx-a-fu', naziv: 'Fakulta um&#283;n&iacute;', web: 'https://fu.a.xx/' },
      { id: 'xx-a-lf', naziv: '2. l&eacute;ka&#345;sk&aacute; fakulta', web: 'https://lf.a.xx/' },
    ] }]);
    expect(u.sastavnice.map((s: { id: string; naziv: string }) => [s.id, s.naziv])).toEqual([['xx-a-sve', 'A'], ['xx-a-fu', 'Fakulta umění'], ['xx-a-lf', '2. lékařská fakulta']]);
  });
  it('vrtic i srednja skola iz registra nisu ustanove visokog obrazovanja, a kratica ostaje', () => {
    const smije = (...n: string[]) => mozeBitiVisoko({ names: n.map((value) => ({ value })) });
    expect([smije('Univerzita Karlova'), smije('SGH', 'SGH Warsaw School of Economics'), smije('CEFET-MG'), smije('Akademie a Mateřská škola')]).toEqual([true, true, true, true]);
    expect([smije('MŠ Na Smetance'), smije('Gymnázium Žamberk'), smije('Eskişehir Anadolu Lisesi')]).toEqual([false, false, false]);
  });
  it('fakultet drugog sveucilista ide svojoj ustanovi, a svaka oznaka je jedinstvena', () => {
    const uredeno = urediJedinice([
      { id: 'xx-a', sastavnice: [s('xx-a-sve', 'https://www.a.xx/'), s('xx-a-fk', 'https://www.fk.a.xx/'), s('xx-a-fk', 'https://fk.b.xx/'), s('xx-a-fs', 'https://fs.b.xx/'), s('xx-a-fk', 'https://fk.edu.xx/')] },
      { id: 'xx-b', sastavnice: [s('xx-b-sve', 'https://b.xx/'), s('xx-b-fk', 'https://www.fk.b.xx/'), s('stara', 'https://b.xx/%D0%BF%D1%80%D0%B0%D0%B2%D0%BE/', { podstranica: true })] },
    ]) as { id: string; sastavnice: { id: string; web: string }[] }[];
    expect(uredeno.map((u) => u.sastavnice.map((x) => x.id))).toEqual([['xx-a-sve', 'xx-a-fk', 'xx-a-fk-2'], ['xx-b-sve', 'xx-b-fk', 'xx-b-pravo', 'xx-b-fs']]);
  });
});

describe('nazivi i vlasnici iz svjetskog registra', () => {
  const n = (value: string, lang: string | null, ...types: string[]) => ({ value, lang, types });
  const org = (id: string, web: string, names: unknown[], relationships: unknown[] = []) => ({ id, names, relationships, links: [{ type: 'website', value: web }] });
  it('ustanova se zove punim imenom na svojem jeziku, a ne kraticom', () => {
    expect(nazivUstanove(org('a', 'https://iitb.ac.in', [n('IITB', 'en', 'acronym', 'label'), n('Indian Institute of Technology Bombay', 'en', 'ror_display', 'label')]), ['en', 'hi'])).toBe('Indian Institute of Technology Bombay');
    expect(nazivUstanove(org('b', 'https://kyoto-u.ac.jp', [n('Kyoto University', 'en', 'ror_display', 'label'), n('京都大学', 'ja', 'label')]), ['ja', 'en'])).toBe('京都大学');
  });
  it('web sveucilista ne preuzima njegov institut, ali ustanova bez nadredene ostaje', () => {
    const up = org('up', 'https://www.up.pt/', [n('Universidade do Porto', 'pt', 'ror_display', 'label')]);
    const icbas = org('icbas', 'https://up.pt/icbas', [n('Instituto de Ciências Biomédicas', 'pt', 'ror_display', 'label')], [{ type: 'parent', id: 'up' }]);
    const susjed = org('susjed', 'https://up.pt/', [n('Instituto Superior', 'pt', 'ror_display', 'label')]);
    const poId = new Map([up, icbas, susjed].map((o) => [o.id, o]));
    expect([up, icbas, susjed].map((o) => nadredenaNaIstomWebu(o, poId)?.id ?? null)).toEqual([null, 'up', null]);
  });
  it('laboratorij, skola glazbe i centar za skolstvo nisu ustanove na kojima se predaje rad', () => {
    const smije = (value: string) => mozeBitiVisoko({ names: [n(value, null, 'ror_display', 'label')] });
    expect(['Laboratório de Genética', 'Conservatório de Música do Porto', '三重県総合教育センター'].map(smije)).toEqual([false, false, false]);
    expect(['Universidade de Lisboa', 'Centro Universitário Lusíada', '静岡社会健康医学大学院大学'].map(smije)).toEqual([true, true, true]);
  });
  it('njemacka gimnazija i istrazivacki institut ispadaju, a visoka skola s rijecju institut ostaje', () => {
    const smije = (value: string) => mozeBitiVisoko({ names: [n(value, 'de', 'ror_display', 'label')] });
    expect(['Kantonsschule Zug', 'Max-Planck-Institut für Physik', 'Naturkundemuseum Bamberg'].map(smije)).toEqual([false, false, false]);
    expect(['Karlsruher Institut für Technologie', 'Hochschulinstitut Schaffhausen', 'Zentrum für Hochschulbildung'].map(smije)).toEqual([true, true, true]);
  });
  it('dvanaest istoimenih koledza dobiva razlicite oznake', () => {
    const u = (web: string) => ({ id: 'in-gmc', naziv: 'Government Medical College', sastavnice: [{ id: 'in-gmc-sve', naziv: 'Government Medical College', web }] });
    expect((urediJedinice([u('https://a.in/'), u('https://b.in/')]) as { id: string; sastavnice: { id: string }[] }[]).map((x) => [x.id, x.sastavnice[0].id]))
      .toEqual([['in-gmc', 'in-gmc-sve'], ['in-gmc-2', 'in-gmc-2-sve']]);
  });
  it.each([
    ['Home | School of Law | RK University, Best University', 'School of Law'],
    ['Best Engineering College in Bangalore I Aditya College of Engineering', 'Aditya College of Engineering'],
    ['Visit Website – Sengunthar College of Nursing', 'Sengunthar College of Nursing'],
    ['Website 医学群', '医学群'],
    ['School of Journalism and Mass Communication', 'School of Journalism and Mass Communication'],
    ['Faculty of Computer Science', 'Faculty of Computer Science'],
    ['Online Payment | Sri Sairam College of Engineering', ''],
    ['Centro de Estudos Geográficos | CEG', ''],
    ['Website der Rechtswissenschaftlichen Fakultät', 'Rechtswissenschaftliche Fakultät'],
    ['Zur Fakultät für Gestaltung', 'Fakultät für Gestaltung'],
    ['Faculté de droit', 'Faculté de droit'],
    ['Prüfungsamt der Technischen Fakultät', ''],
    ['food fakultät', ''],
  ])('naslov stranice "%s" daje naziv "%s"', (naslov, naziv) => expect(nazivIzNaslova(naslov)).toBe(naziv));
});
