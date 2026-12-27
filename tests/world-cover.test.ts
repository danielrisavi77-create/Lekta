import { describe, expect, it } from 'vitest';
import { WORLD_CATALOG, catalogFor, COUNTRIES, countryOfInstitution, unitsOf } from '../src/catalog/svijet-catalog';
import { ZAGREB_CATALOG } from '../src/catalog/catalog-loader';
import { departmentsFor } from '../src/profiles/department-registry';
import { LEGAL_DEPARTMENT_REGISTRY } from '../src/profiles/profile-registry';
import { readCover } from '../src/ui/cover-reading';
import { detectWorldCover } from '../src/ui/world-cover';
import { detectContextFromText } from '../src/ui/profile-detect';
import { toLatin } from '../src/utils/cyrillic';
import { sectionName } from '../src/utils/helpers';
import { detectScoredSections } from '../src/analysis/scored-sections';
import { lektaPravilnikNote } from '../src/ui/profile-note';
import { followInstitution, initCountrySelect, currentCatalog, selectedPlace } from '../src/ui/country-select';

const hr = unitsOf(ZAGREB_CATALOG);
const read = (...lines: string[]) => readCover(hr, lines, '');

describe('naslovnice iz Bosne i Hercegovine', () => {
  it.each([
    [['UNIVERZITET U SARAJEVU', 'PRAVNI FAKULTET', 'Seminarski rad'], 'ba-unsa-pfsa', 'seminar'],
    [['УНИВЕРЗИТЕТ У БАЊОЈ ЛУЦИ', 'МАШИНСКИ ФАКУЛТЕТ', 'Завршни рад'], 'ba-unibl-mf', 'final'],
    [['Универзитет у Источном Сарајеву', 'Медицински факултет Фоча', 'Докторска дисертација'], 'ba-ues-mef', 'doctoral'],
    [['Sveučilište u Mostaru', 'Ekonomski fakultet', 'Diplomski rad'], 'ba-sum-ef', 'graduate'],
    [['Univerzitet u Sarajevu, Filozofski fakultet', 'Završni magistarski rad'], 'ba-unsa-ff', 'graduate'],
    [['Univerzitet "Džemal Bijedić" u Mostaru', 'Mašinski fakultet', 'Završni rad II ciklusa'], 'ba-unmo-mf', 'graduate'],
  ])('%j', (lines, unit, work) => {
    const r = read(...(lines as string[]));
    expect(r.ctx?.unitId).toBe(unit);
    expect(r.work).toBe(work);
    expect(r.ctx?.program).toBeNull();
  });

  it.each([
    [['УНИВЕРЗИТЕТ У БЕОГРАДУ', 'ФИЛОЛОШКИ ФАКУЛТЕТ', 'Мастер рад'], 'Univerzitet u Beogradu', 'Filološki fakultet', 'graduate'],
    [['Univerzitet u Novom Sadu', 'Ekonomski fakultet', 'Specijalistički rad'], 'Univerzitet u Novom Sadu', 'Ekonomski fakultet', 'specialist'],
    [['Univerzitet Crne Gore', 'Mašinski fakultet', 'Diplomski rad'], 'Univerzitet Crne Gore', 'Mašinski fakultet', 'graduate'],
    [['UNIVERZA V LJUBLJANI', 'FAKULTETA ZA ELEKTROTEHNIKO', 'Magistrsko delo'], 'Univerza v Ljubljani', 'Fakulteta za elektrotehniko', 'graduate'],
    [['Univerza v Mariboru', 'Filozofska fakulteta', 'Zaključno delo'], 'Univerza v Mariboru', 'Filozofska fakulteta', 'final'],
    [['УНИВЕРЗИТЕТ „СВ. КИРИЛ И МЕТОДИЈ“', 'ЕКОНОМСКИ ФАКУЛТЕТ', 'Магистерски труд'], 'Универзитет „Св. Кирил и Методиј“', 'Економски факултет', 'graduate'],
  ])('ostale zemlje: %j', (lines, institution, unit, work) => {
    const r = read(...lines);
    expect([r.ctx?.institutionName, r.ctx?.unitName, r.work]).toEqual([institution, unit, work]);
  });

  it('ustanovu istog imena u vise zemalja odredi fakultet, a bez njega se ne odabire nista', () => {
    expect(read('ЕВРОПСКИ УНИВЕРЗИТЕТ', 'ФАКУЛТЕТ ЗА СТОМАТОЛОГИЈА', 'Магистерски труд').ctx?.unitId).toMatch(/^mk-/);
    expect(read('Evropski univerzitet', 'Nova akademija umetnosti', 'Završni rad').ctx?.unitId).toMatch(/^rs-/);
    expect(read('Evropski univerzitet', 'Završni rad').ctx).toBeFalsy();
  });

  it('svaka jedinica s imenom ustanove i fakulteta vodi na sebe ili ni na sto', () => {
    const krivo: string[] = [];
    let tocno = 0;
    for (const i of WORLD_CATALOG) for (const u of i.units) {
      const got = detectWorldCover(WORLD_CATALOG, `${i.name.toUpperCase()}\n${u.name.toUpperCase()}\nZavršni rad`, () => null)?.unitId;
      if (got === u.id) tocno += 1; else if (got) krivo.push(`${u.id} -> ${got}`);
    }
    expect(krivo).toEqual([]);
    // Jedinica koja nosi ime ustanove ne broji se: bez fakulteta se namjerno ne odabire nista.
    const imenovane = WORLD_CATALOG.flatMap((i) => i.units.filter((u) => i.units.length === 1 || u.name !== i.name));
    expect(tocno / imenovane.length).toBeGreaterThan(0.98);
  });

  it('ustanova bez fakulteta, tema rada i mentor nisu dokaz', () => {
    expect(read('Univerzitet u Sarajevu', 'Završni rad').ctx).toBeNull();
    expect(read('Studenti o Univerzitetu u Sarajevu', 'Uloga Pravnog fakulteta', 'Završni rad').ctx).toBeNull();
    expect(read('Mentor: prof. dr. X, Univerzitet u Sarajevu, Pravni fakultet').ctx).toBeNull();
    expect(read('Univerzitet u Sarajevu', 'Pravni fakultet', 'Univerzitet u Tuzli').ctx).toBeNull();
    expect(read('Univerzitet u Sofiji', 'Pravni fakultet').ctx).toBeNull();
  });

  it('predmet ili odsjek se bira samo kad doslovno pise na naslovnici', () => {
    const cover = ['Univerzitet u Sarajevu', 'Pravni fakultet', 'Seminarski rad'];
    expect(read(...cover).ctx?.departmentId).toBeUndefined();
    expect(read(...cover, 'Predmet: HPBiH').ctx?.departmentId).toBe('ba-unsa-pfsa-hpbih-hdbih');
    expect(read(...cover, 'Predmet: Krivično pravo').ctx?.departmentId).toBeUndefined();
  });

  it('cirilica se prepisuje, latinica ostaje', () => {
    expect(toLatin('Ѓорче Петров, ќерка, ѕвезда')).toBe('Gjorče Petrov, kjerka, dzvezda');
    expect(toLatin('Универзитет у Бањој Луци, Љубиње, ЏЕП')).toBe('Univerzitet u Banjoj Luci, Ljubinje, DžEP');
    expect(toLatin('Sveučilište u Zagrebu')).toBe('Sveučilište u Zagrebu');
  });
});

describe('nazivi odjeljaka', () => {
  const odlomci = (...t: string[]) => t.map((text, index) => ({ text, index, styleId: '', styleName: '', headingLevel: 1 })) as never;
  const nadeno = (...t: string[]) => detectScoredSections(odlomci(...t), 'hr', []).basic.found;

  it('cirilica i srpski naziv popisa vode na iste odjeljke', () => {
    expect(['1. УВОД', 'Закључак', 'Литература', 'Садржај'].map(sectionName)).toEqual(['uvod', 'zakljucak', 'literatura', 'sadrzaj']);
    expect(nadeno('1. УВОД', 'Закључак', 'Литература')).toEqual({ intro: true, conclusion: true, refs: true });
    expect(nadeno('Uvod', 'Zaključak', 'Spisak literature')).toEqual({ intro: true, conclusion: true, refs: true });
    expect(nadeno('Увод у право', 'Литература и филм')).toEqual({ intro: false, conclusion: false, refs: false });
  });

  it('latinicni nazivi citaju se kao i prije', () => {
    expect(['2.1. Uvod', 'ZAKLJUČAK', 'Đaci i šport', 'Références'].map(sectionName)).toEqual(['uvod', 'zakljucak', 'daciisport', 'references']);
  });
});

describe('hrvatski rad i hrvatski odabir ostaju isti', () => {
  it('nijedna hrvatska naslovnica ne vodi izvan Hrvatske niti mijenja nalaz', () => {
    for (const u of hr) {
      for (const lines of [[u.institutionName, u.name, 'Diplomski rad'], [u.name.toUpperCase(), 'Završni rad'], [`Rad obranjen na ${u.name}`]]) {
        expect(read(...lines).ctx, lines.join(' / ')).toEqual(detectContextFromText(hr, lines.join('\n')));
      }
    }
  });

  it('BiH ustanova u temi hrvatskog rada ne mijenja fakultet', () => {
    const lines = ['Sveučilište u Zagrebu', 'Pravni fakultet', 'Univerzitet u Sarajevu', 'Pravni fakultet kroz povijest', 'Diplomski rad'];
    expect(read(...lines).ctx?.unitId.startsWith('ba-') ?? false).toBe(false);
  });

  it('Hrvatska je zadana i prva, s istim popisom ustanova', () => {
    expect(COUNTRIES[0].country).toBe('HR');
    expect(catalogFor(undefined)).toBe(ZAGREB_CATALOG);
    document.body.innerHTML = '<select id="countrySelect"></select>';
    initCountrySelect(document, () => {});
    expect(currentCatalog(document)).toBe(ZAGREB_CATALOG);
    expect(selectedPlace(document)).toEqual({ country: 'Hrvatska', city: 'Zagreb' });
    expect(followInstitution(document, 'unizg')).toBe(false);
    expect(followInstitution(document, 'ba-unsa')).toBe(true);
    expect(selectedPlace(document)).toEqual({ country: 'Bosna i Hercegovina', city: null });
    expect(currentCatalog(document).every((i) => countryOfInstitution(i.id) === 'BA')).toBe(true);
  });

  it('katedre postoje samo uz svoju jedinicu', () => {
    for (const d of LEGAL_DEPARTMENT_REGISTRY) {
      expect(departmentsFor('pravo', d.programs[0], d.workTypes[0])).toContain(d);
      expect(departmentsFor('ba-unsa-pfsa', d.programs[0], d.workTypes[0])).not.toContain(d);
    }
    expect(departmentsFor('fpzg', 'Opći profil fakulteta', 'seminar')).toEqual([]);
  });
});

describe('kartica Lekta Pravilnik', () => {
  const p = (country: string, extra: object = {}) => ({ selection: { country }, definitionId: null, department: null, ...extra });
  it('hrvatski odabir nema napomenu, a fakultet bez pravila to jasno kaze', () => {
    expect(lektaPravilnikNote(p('Hrvatska', { definitionId: 'x' }))).toBe('');
    expect(lektaPravilnikNote(p('Bosna i Hercegovina'))).toContain('još nemamo provjerena pravila');
    expect(lektaPravilnikNote(p('Bosna i Hercegovina', { definitionId: 'x' }))).toContain('Lekta Pravilnik · Bosna i Hercegovina: pravila su');
  });
});

describe('naslovnice iz Indije, Japana i Portugala', () => {
  it.each([
    [['A THESIS', 'Submitted for the award of the degree of', 'DOCTOR OF PHILOSOPHY', 'School of Sciences', 'Christ University'], 'in-christ-deemed-to-be-university-saints', 'doctoral'],
    [['Christ University', 'School of Sciences', 'B.Tech Project Report'], 'in-christ-deemed-to-be-university-saints', 'final'],
    [['修士論文', '中部大学 国際関係学部'], 'jp-chubu-university-www3', 'graduate'],
    [['中部大学', '国際関係学部', '卒業論文'], 'jp-chubu-university-www3', 'final'],
    [['Universidade do Minho', 'Escola de Engenharia', 'Dissertação de Mestrado'], 'pt-universidade-do-minho-eng', 'graduate'],
    [['Universidade do Minho', 'Escola de Psicologia', 'Tese de Doutoramento'], 'pt-universidade-do-minho-psi', 'doctoral'],
  ])('%j', (lines, unit, work) => {
    const r = read(...(lines as string[]));
    expect([r.ctx?.unitId, r.work]).toEqual([unit, work]);
  });
  it('ime u padezu prepoznaje se i kroz kazalo imena', () => {
    expect(read('Pravni fakultet Univerziteta u Sarajevu', 'Univerzitetu u Sarajevu', 'Pravni fakultet').ctx?.unitId).toBe('ba-unsa-pfsa');
  });
  it('tema koja spominje sveuciliste nije pripadnost', () => {
    expect(read('A Study of Christ University Students', 'School of Sciences and Society in Kerala').ctx?.unitId ?? null).toBeNull();
    expect(read('京都大学の歴史に関する研究', '卒業論文').ctx?.unitId ?? null).toBeNull();
  });
});

describe('naslovnice na njemackom i francuskom', () => {
  const ustanova = (id: string, country: string, name: string, unit?: string) => ({
    id, country, countryName: country, name, units: [{ id: `${id}-sve`, name: 'Cijela ustanova' }, ...(unit ? [{ id: `${id}-f`, name: unit }] : [])],
  }) as unknown as WorldInstitution;
  const popis = [
    ustanova('u-wien', 'AT', 'Universität Wien', 'Fakultät für Informatik'),
    ustanova('h-hagen', 'DE', 'Hochschule Hagen'),
    ustanova('u-lyon', 'FR', 'Université Lumière Lyon 2', 'UFR LESLA'),
    ustanova('u-leon', 'ES', 'Universidad de León', 'Facultad de Derecho'),
    ustanova('u-vigo', 'ES', 'Universidade de Vigo', 'Facultade de Bioloxía'),
    ustanova('u-foggia', 'IT', 'Università degli Studi di Foggia', 'Dipartimento di Giurisprudenza'),
    ustanova('u-geneve', 'CH', 'Université de Genève', 'Faculté de droit'),
  ];

  it.each([
    ['Universität Wien\nFakultät für Informatik\nMasterarbeit\nEin Beispiel', 'u-wien', 'u-wien-f', 'graduate'],
    ['Bachelorarbeit\nEin Beispiel\nHochschule Hagen', 'h-hagen', 'h-hagen-sve', 'final'],
    ['Inaugural-Dissertation\nzur Erlangung des Doktorgrades\nHochschule Hagen', 'h-hagen', 'h-hagen-sve', 'doctoral'],
    ['Université Lumière Lyon 2\nUFR LESLA\nMémoire de master\nUn exemple', 'u-lyon', 'u-lyon-f', 'graduate'],
    ['Universidad de León\nFacultad de Derecho\nTrabajo de Fin de Grado\nUn ejemplo', 'u-leon', 'u-leon-f', 'final'],
    ['Universidad de León\nFacultad de Derecho\nTrabajo Fin de Máster', 'u-leon', 'u-leon-f', 'graduate'],
    ['Universidade de Vigo\nFacultade de Bioloxía\nTraballo de Fin de Grao', 'u-vigo', 'u-vigo-f', 'final'],
    ['Università degli Studi di Foggia\nDipartimento di Giurisprudenza\nTesi di laurea magistrale', 'u-foggia', 'u-foggia-f', 'graduate'],
    ['Università degli Studi di Foggia\nDipartimento di Giurisprudenza\nTesi di laurea', 'u-foggia', 'u-foggia-f', 'final'],
    ['Université de Genève\nFaculté de droit\nMémoire de master', 'u-geneve', 'u-geneve-f', 'graduate'],
  ])('%j', (tekst, institutionId, unitId, workType) => {
    const nadeno = detectWorldCover(popis, tekst, () => null);
    expect(nadeno?.institutionId).toBe(institutionId);
    expect(nadeno?.workType).toBe(workType);
    expect(nadeno?.unitId).toBe(unitId);
  });
});

describe('naslovnice na madarskom', () => {
  const popis = [{
    id: 'hu-pecs', country: 'HU', countryName: 'HU', name: 'Pécsi Tudományegyetem',
    units: [{ id: 'hu-pecs-sve', name: 'Cijela ustanova' }, { id: 'hu-pecs-btk', name: 'Bölcsészettudományi Kar' }],
  }] as unknown as WorldInstitution[];
  const read = (tekst: string) => detectWorldCover(popis, `Pécsi Tudományegyetem\nBölcsészettudományi Kar\n${tekst}`, () => null);

  it.each([
    ['Szakdolgozat\nEgy példa', 'final'],
    ['Diplomamunka\nEgy példa', 'graduate'],
    ['Doktori (PhD) értekezés\nEgy példa', 'doctoral'],
    // Rijec iza sadrzaja nije na naslovnici, pa ne odlucuje o vrsti rada.
    ['Egy példa\nTartalomjegyzék\nSzakdolgozat', null],
  ])('%j', (tekst, workType) => {
    expect(read(tekst)?.unitId).toBe('hu-pecs-btk');
    expect(read(tekst)?.workType ?? null).toBe(workType);
  });
});
