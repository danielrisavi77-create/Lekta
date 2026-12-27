import { describe, expect, it } from 'vitest';
import { WORLD_CATALOG, catalogFor, COUNTRIES, countryOfInstitution, unitsOf } from '../src/catalog/svijet-catalog';
import { ZAGREB_CATALOG } from '../src/catalog/catalog-loader';
import { departmentsFor } from '../src/profiles/department-registry';
import { LEGAL_DEPARTMENT_REGISTRY } from '../src/profiles/profile-registry';
import { readCover } from '../src/ui/cover-reading';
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
      const got = read(i.name.toUpperCase(), u.name.toUpperCase(), 'Završni rad').ctx?.unitId;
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
