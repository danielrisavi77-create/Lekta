// @vitest-environment node
/**
 * Jedinicni testovi ciste detekcije profila (BL-P0-05-8): detectContextFromText radi po SVIM
 * institucijama (ne samo unizg), longest-match s guardom, i needsProfileConfirmation predikat.
 * Koristi pravi normalize (isti kao runtime), pa tekst sadrzi nazive doslovno da se poklope.
 */
import { describe, it, expect } from 'vitest';
import { allUnits, ZAGREB_CATALOG } from '../src/catalog/catalog-loader';
import { VERIFIED_PROFILE_REGISTRY } from '../src/profiles/profile-registry';
import { visibleProgramsForUnit, workTypesForSelection } from '../src/ui/work-selection';
import { COVER_ACRONYMS } from '../src/ui/unit-detect';
import siteStats from '../data/coverage/site-stats.json';
import { detectContextFromText, needsProfileConfirmation, isConfidentDetection, type DetectUnit } from '../src/ui/profile-detect';

const UNITS: DetectUnit[] = [
  { id: 'fpzg', name: 'Fakultet političkih znanosti', institutionId: 'unizg', institutionName: 'Sveučilište u Zagrebu', programs: ['Politologija', 'Novinarstvo', 'Opći profil'] },
  // Puni sluzbeni nazivi, kakvi doista stoje u katalogu (i kakve je stari kod preskakao).
  { id: 'fpzgx', name: 'Fakultet političkih znanosti Zagreb', institutionId: 'unizg', institutionName: 'Sveučilište u Zagrebu', programs: ['Prijediplomski studij Politologija', 'Diplomski studij Politologija', 'Diplomski studiji Fakulteta političkih znanosti Zagreb'] },
  { id: 'gradri', name: 'Građevinski fakultet u Rijeci', institutionId: 'uniri', institutionName: 'Sveučilište u Rijeci', programs: ['Stručni prijediplomski studij Građevinarstvo', 'Sveučilišni prijediplomski studij Građevinarstvo'] },
  { id: 'unizdhisp', name: 'Odjel za hispanistiku', institutionId: 'unizd', institutionName: 'Sveučilište u Zadru', programs: ['Odjel za hispanistiku i iberske studije (diplomski rad, Zadar)', 'Odjel za zdravstvene studije (diplomski rad, Zadar)'] },
  { id: 'ffri', name: 'Filozofski fakultet u Rijeci', institutionId: 'uniri', institutionName: 'Sveučilište u Rijeci', programs: ['Povijest', 'Opći profil ustanove'] },
  { id: 'ffzg', name: 'Filozofski fakultet', institutionId: 'unizg', institutionName: 'Sveučilište u Zagrebu', programs: ['Filozofija'] },
  // Jedinice cije ime pocinje ZENSKIM pridjevom: njihov lokativ ("Muzickoj akademiji") je bio
  // neprepoznatljiv dok `CASE_ENDINGS` nije imao nastavak `oj`.
  { id: 'muza', name: 'Muzička akademija', institutionId: 'unizg', institutionName: 'Sveučilište u Zagrebu', programs: ['Kompozicija'] },
  { id: 'zsem', name: 'Zagrebačka škola ekonomije i managementa', institutionId: 'zsem', institutionName: 'ZŠEM', programs: ['Ekonomija'] },
];

describe('detectContextFromText', () => {
  it('naslov rada uz puni naziv iz izbornika ne smije vratiti drugu vrstu ni pogrešan studij', () => {
    const units = allUnits();
    const titles = { graduate: 'Diplomski rad', final: 'Završni rad', doctoral: 'Doktorski rad',
      specialist: 'Specijalistički rad', seminar: 'Seminarski rad' };
    const failures: string[] = [];
    const seen = new Set<string>();
    for (const unit of units) {
      for (const program of visibleProgramsForUnit(VERIFIED_PROFILE_REGISTRY, unit)) {
        for (const type of workTypesForSelection(VERIFIED_PROFILE_REGISTRY, unit.id, program)) {
          if (type === 'project' || type === 'article') continue;
          seen.add(type);
          const title = [unit.name, program, titles[type]].join('\n');
          const found = detectContextFromText(units, title);
          // Neprepoznat studij traži potvrdu. Krivo prepoznat studij bi je zaobišao.
          if (found?.unitId !== unit.id || found.workType !== type || (found.program && found.program !== program)) {
            failures.push(title + ' → ' + JSON.stringify(found));
          }
        }
      }
    }
    expect(seen).toEqual(new Set(Object.keys(titles)));
    expect(failures).toEqual([]);
  });
  it('puni naziv studija s kratkom kraticom vrijedi, sama kratica nije dovoljna', () => {
    const unit = { id: 'efst', name: 'Ekonomski fakultet', programs: ['Diplomski studiji EFST', 'Studiji EFST (seminarski rad)'] };
    expect(detectContextFromText([unit], unit.name + ' Diplomski studiji EFST Seminarski rad')?.program).toBe(unit.programs[0]);
    expect(detectContextFromText([unit], unit.name + ' EFST')?.program).toBeNull();
  });
  it('prepoznaje NON-unizg jedinicu i vraca njezin institutionId (kriterij c)', () => {
    const ctx = detectContextFromText(UNITS, 'Sveučilište u Rijeci, Filozofski fakultet u Rijeci, diplomski rad iz povijesti');
    expect(ctx).not.toBeNull();
    expect(ctx!.institutionId).toBe('uniri');
    expect(ctx!.unitId).toBe('ffri');
    expect(ctx!.workType).toBe('graduate');
    expect(ctx!.program).toBe('Povijest');
  });

  /**
   * SKLONIDBA. Katalog nosi nominativ ("Politologija"), a naslovnica gotovo uvijek genitiv
   * ("Preddiplomski studij Politologije"). Doslovna usporedba je takav tekst promasivala.
   *
   * Mjereno na stvarnom korpusu od 198 radova bez dodijeljenog profila: JEDINICA je bila
   * prepoznata na 89, a program samo na 7. Kako `isConfidentDetection` trazi program, 82
   * upotrebljive detekcije su se bacale.
   */
  it('program se prepoznaje i u genitivu, ne samo u nominativu', () => {
    const ctx = detectContextFromText(
      UNITS,
      'Sveučilište u Zagrebu Fakultet političkih znanosti Preddiplomski studij Politologije Zagreb, lipanj 2026.',
    );
    expect(ctx!.unitId).toBe('fpzg');
    expect(ctx!.program).toBe('Politologija');
  });

  it('vrsta rada se prepoznaje u genitivu ("izrade diplomskog rada")', () => {
    const ctx = detectContextFromText(
      UNITS,
      'Fakultet političkih znanosti. Ova anketa provodi se u svrhu izrade diplomskog rada.',
    );
    expect(ctx!.unitId).toBe('fpzg');
    expect(ctx!.workType).toBe('graduate');
  });

  it('korijen programa ne pogadja nesrodan pojam', () => {
    // "Novinarstvo" -> korijen "novinar"; tekst o novinama ne smije proglasiti studij novinarstva.
    const ctx = detectContextFromText(UNITS, 'Fakultet političkih znanosti, analiza dnevnih novina i portala');
    expect(ctx!.unitId).toBe('fpzg');
    expect(ctx!.program).toBeNull();
  });

  /**
   * PUN SLUZBENI NAZIV STUDIJA. Katalog nosi "Prijediplomski studij Politologija", a stari kod je
   * preskakao SVAKI naziv koji sadrzi rijec "studij". Izmjereno: to je bilo 513 od 726 programa
   * (71%), a za 82 od 134 jedinice preskocilo je SVAKI program, pa te jedinice nikad nisu mogle
   * dati pouzdanu detekciju.
   */
  it('prepoznaje studij iz punog sluzbenog naziva, uz drugi pravopis razine i genitiv', () => {
    const ctx = detectContextFromText(
      UNITS,
      'Fakultet političkih znanosti Zagreb Preddiplomski studij Politologije Zagreb, 2026.',
    );
    expect(ctx!.unitId).toBe('fpzgx');
    expect(ctx!.program).toBe('Prijediplomski studij Politologija');
  });

  it('razina razdvaja dva studija istog imena', () => {
    const ctx = detectContextFromText(
      UNITS,
      'Fakultet političkih znanosti Zagreb Diplomski studij Politologije, diplomski rad.',
    );
    expect(ctx!.program).toBe('Diplomski studij Politologija');
  });

  it('"strucni" i "sveucilisni" studij istog imena se ne mijesaju', () => {
    const ctx = detectContextFromText(
      UNITS,
      'Građevinski fakultet u Rijeci Stručni prijediplomski studij Građevinarstva.',
    );
    expect(ctx!.program).toBe('Stručni prijediplomski studij Građevinarstvo');
  });

  /**
   * Naziv cija je razlikovna jezgra samo IME ustanove ne govori nista o studiju; pogodio bi svaku
   * naslovnicu te ustanove. Izmjereno: takvi nazivi davali su 85 krivih pogodaka na 668 programa.
   */
  it('naziv koji je samo ime ustanove ne postaje prepoznat studij', () => {
    const ctx = detectContextFromText(UNITS, 'Fakultet političkih znanosti Zagreb, diplomski rad.');
    expect(ctx!.unitId).toBe('fpzgx');
    expect(ctx!.program).toBeNull();
  });

  /**
   * Rijec "studije" ovdje je dio naziva polja ("iberske studije"), ne oznaka razine. Rezanje po njoj
   * ostavilo bi jezgru "diplomski rad zadar", koja pogadja SVAKI odjel te ustanove.
   */
  it('ne reze naziv na rijeci "studije" kad ona nije oznaka razine', () => {
    const ctx = detectContextFromText(
      UNITS,
      'Odjel za hispanistiku i iberske studije (diplomski rad, Zadar)',
    );
    expect(ctx!.program).toBe('Odjel za hispanistiku i iberske studije (diplomski rad, Zadar)');
  });

  /**
   * ZENSKI LOKATIV. Naslovnica najcesce glasi "Rad obranjen NA Muzickoj akademiji", a ne u
   * nominativu. Dok `CASE_ENDINGS` nije imao nastavak `oj`, cetiri jedinice (muza, zsem, umas,
   * mapu) bile su u tom obliku posve neprepoznatljive.
   *
   * Promaklo je jer je raniji pokus lokativ tvorio SAMO muskim obrascem (`-om`), pa ta klasa nikad
   * nije ni nastala. Nasao ju je neovisni verifikator vlastitim sklonidbenim generatorom.
   */
  it('zenski pridjev u lokativu se prepoznaje (Muzickoj, Zagrebackoj)', () => {
    const a = detectContextFromText(UNITS, 'Diplomski rad izrađen na Muzičkoj akademiji, 2026.');
    expect(a?.unitId).toBe('muza');
    const b = detectContextFromText(UNITS, 'Rad obranjen na Zagrebačkoj školi ekonomije i managementa.');
    expect(b?.unitId).toBe('zsem');
  });

  it('naziv jedinice se prepoznaje i u kosom padezu', () => {
    const ctx = detectContextFromText(UNITS, 'Rad predan na Filozofskom fakultetu u Rijeci, 2026.');
    expect(ctx!.unitId).toBe('ffri');
  });

  it('longest-match bira duzi naziv kad tekst sadrzi dva naziva jedinice', () => {
    // Tekst sadrzi i "Filozofski fakultet" (ffzg) i "Filozofski fakultet u Rijeci" (ffri, duzi).
    const ctx = detectContextFromText(UNITS, 'Filozofski fakultet u Rijeci, zavrsni rad');
    expect(ctx!.unitId).toBe('ffri');
  });

  it('prepoznaje unizg FPZG i studij Politologija', () => {
    const ctx = detectContextFromText(UNITS, 'Sveučilište u Zagrebu Fakultet političkih znanosti Politologija diplomski rad');
    expect(ctx!.unitId).toBe('fpzg');
    expect(ctx!.institutionId).toBe('unizg');
    expect(ctx!.program).toBe('Politologija');
    expect(ctx!.workType).toBe('graduate');
  });

  it('workType regexi: doktorski/specijalisticki/diplomski/zavrsni/seminarski', () => {
    const t = (s: string) => detectContextFromText(UNITS, 'Fakultet političkih znanosti ' + s)!.workType;
    expect(t('doktorski rad')).toBe('doctoral');
    expect(t('disertacija')).toBe('doctoral');
    expect(t('specijalistički rad')).toBe('specialist');
    expect(t('diplomski rad')).toBe('graduate');
    expect(t('završni rad')).toBe('final');
    expect(t('seminarski rad')).toBe('seminar');
  });

  it('program preskace Opći i genericke nazive te vraca null kad nema pogotka', () => {
    const ctx = detectContextFromText(UNITS, 'Filozofski fakultet u Rijeci seminarski rad');
    // "Opći profil ustanove" se preskace; nijedan drugi program nije u tekstu -> program null.
    expect(ctx!.program).toBeNull();
  });

  it('kratak/neprepoznat naziv se ne matcha (guard) i prazan tekst vraca null bez bacanja', () => {
    expect(detectContextFromText([{ id: 'x', name: 'ABC' }], 'nešto o ABC-u')).toBeNull();
    expect(detectContextFromText(UNITS, '')).toBeNull();
    expect(detectContextFromText(UNITS, 'potpuno nepovezan tekst bez ustanove')).toBeNull();
  });
});

describe('needsProfileConfirmation', () => {
  it('samo verificiran i nepotvrdjen profil trazi potvrdu', () => {
    expect(needsProfileConfirmation('verified', false)).toBe(true);
    expect(needsProfileConfirmation('verified', true)).toBe(false);
    expect(needsProfileConfirmation('generic', false)).toBe(false);
    expect(needsProfileConfirmation('partial', false)).toBe(false);
  });
});

describe('isConfidentDetection', () => {
  it('vraca true samo kad je program stvarno prepoznat', () => {
    const ctx = detectContextFromText(UNITS, 'Sveučilište u Zagrebu Fakultet političkih znanosti Politologija diplomski rad');
    expect(ctx!.program).toBe('Politologija');
    expect(isConfidentDetection(ctx)).toBe(true);
  });

  it('vraca false kad je ustanova/fakultet prepoznat ali program NIJE (regresija: tiha potvrda profila)', () => {
    const ctx = detectContextFromText(UNITS, 'Filozofski fakultet u Rijeci seminarski rad');
    expect(ctx!.unitId).toBe('ffri');
    expect(ctx!.program).toBeNull();
    expect(isConfidentDetection(ctx)).toBe(false);
  });

  it('vraca false za null kontekst (nista prepoznato)', () => {
    expect(isConfidentDetection(null)).toBe(false);
  });
});

describe('Odabir na temelju naslovnice', () => {
  it.each([
    ['Doktorski studij Politologija, SEMINARSKI RAD', 'seminar'],
    ['Specijalistički diplomski stručni studij, diplomski rad', 'graduate'],
    ['Doktorski studij, doktorska disertacija', 'doctoral'],
    ['Specijalistički završni rad', 'specialist'],
    ['Izrada završnog specijalističkog rada', 'specialist'],
    ['Prijediplomski studij, tema završnog rada', 'final'],
    ['Doktorski studij Politologija', null],
    ['Specijalistički studij bez oznake vrste', null],
    ['Radna skupina za diplomske radionice', null],
  ])('%s', (title, kind) => {
    expect(detectContextFromText(UNITS, 'Fakultet političkih znanosti ' + title)?.workType).toBe(kind);
  });

  it('ne potvrđuje pogrešnu razinu studija na temelju redoslijeda u katalogu', () => {
    const programs = ['Doktorski studij Arheologija', 'Arheologija'];
    const unit = { id: 'ffzg', name: 'Filozofski fakultet', programs };
    for (const order of [programs, [...programs].reverse()]) {
      const detect = (text: string) => detectContextFromText([{ ...unit, programs: order }], unit.name + ' ' + text);
      expect(detect('Arheologija Diplomski rad')?.program).toBe('Arheologija');
      expect(detect('Arheologija Disertacija')?.program).toBe(programs[0]);
      expect(isConfidentDetection(detect('Arheologija'))).toBe(false);
    }
  });
});

/** Jedinice kako ih `app.ts` daje detektoru: uz id i ime ustanove. */
const CATALOG: DetectUnit[] = ZAGREB_CATALOG.flatMap((g) => g.units.map((u) => ({
  id: u.id, name: u.name, programs: u.programs, institutionId: g.id, institutionName: g.name,
})));

/** Ime kako stoji na naslovnici ispod sveucilista: bez grada, zagrade i pridruzenog sveucilista. */
const CITY_TAIL = /,\s*Sveučilište u \S+$|,?\s+(?:u\s+)?(?:Zagreb|Rijeka|Split|Osijek|Zadar|Pula|Opatija|Rijeci|Splitu|Osijeku|Puli|Pozegi|Djakovu|Slavonskom Brodu)$|\s*\([^)]*\)$/;
const cover = (institution: string, unit: string): string =>
  `${institution.toUpperCase()} ${unit.toUpperCase()} Ana Primjer NASLOV RADA O NEČEMU DIPLOMSKI RAD Mjesto, 2026.`;
const isMultiUnit = (u: DetectUnit): boolean => CATALOG.filter((x) => x.institutionId === u.institutionId).length > 1;

describe('sveučilište s naslovnice odlučuje o fakultetu', () => {
  const unitOf = (text: string) => detectContextFromText(CATALOG, text)?.unitId ?? null;

  it.each(CATALOG.map((u) => [u.id, u] as const))('%s: ustanova + ime bez grada', (id, u) => {
    const short = isMultiUnit(u) ? u.name.replace(CITY_TAIL, '') : u.name;
    const found = detectContextFromText(CATALOG, cover(u.institutionName!, short));
    expect(found?.unitId).toBe(id);
    expect(found?.institutionId).toBe(u.institutionId);
    expect(found?.unitAssumed).toBeUndefined();
  });

  it('negativna kontrola: isto ime pod drugim sveučilištem nikad ne daje jedinicu prvog', () => {
    const wrong: string[] = [];
    let pairs = 0;
    const universities = ZAGREB_CATALOG.filter((g) => g.units.length > 1);
    for (const u of CATALOG.filter(isMultiUnit)) {
      for (const g of universities) {
        if (g.id === u.institutionId) continue;
        pairs++;
        for (const name of [u.name, u.name.replace(CITY_TAIL, '')]) {
          const found = detectContextFromText(CATALOG, cover(g.name, name));
          // Jedina iznimka: Strojarski u Slavonskom Brodu bio je osjecki do osnutka UNISB-a.
          if (g.id === 'unios' && name.endsWith('u Slavonskom Brodu') && found?.unitId === 'sfsb') continue;
          if (found && found.institutionId !== g.id) wrong.push(`${g.name} / ${name} -> ${found.unitId}`);
        }
      }
    }
    expect(pairs).toBeGreaterThan(300);
    expect(wrong).toEqual([]);
  }, 30_000);

  it.each([
    ['Medicinski fakultet Sveučilišta u Rijeci, diplomski rad', 'medri'],
    ['Rad obranjen na Pravnom fakultetu u Splitu', 'pravst'],
    ['SVEUČILIŠTE J. J. STROSSMAYERA U OSIJEKU PRAVNI FAKULTET', 'pravos'],
    ['SVEUČILIŠTE U SPLITU FESB ZAVRŠNI RAD', 'fesb'],
    ['KATOLIČKI BOGOSLOVNI FAKULTET U ĐAKOVU', 'kbfdj'],
    ['Sveučilište obrane i sigurnosti "Dr. Franjo Tuđman"', 'sois-ft'],
    ['Fakultet zdravstvenih studija, Hrvatsko katoličko sveučilište', 'hks'],
    ['EKONOMSKI FAKULTET Ana Primjer NASLOV ZAVRŠNI RAD Rijeka, lipanj 2026.', 'efri'],
    ['SVEUČILIŠTE U ZAGREBU EKONOMSKI FAKULTET SPLIT KAO TURISTIČKA DESTINACIJA', 'efzg'],
    ['Sadržaj 1. Uvod 3 2. Razrada 7 Literatura 23 SVEUČILIŠTE U SPLITU PRAVNI FAKULTET Diplomski rad', 'pravst'],
  ])('%s', (text, id) => {
    expect(unitOf(text)).toBe(id);
  });

  it.each([
    ['spomen u uvodu', 'SVEUČILIŠTE U ZAGREBU MEDICINSKI FAKULTET Diplomski rad Zagreb, 2026. Uvod Istraživanje je provedeno na Sveučilištu u Splitu, na Fakultetu elektrotehnike i računarstva.', 'mef'],
    ['spomen u sažetku, bez sveučilišta na naslovnici', 'FAKULTET POLITIČKIH ZNANOSTI Diplomski rad Sažetak Anketa na Sveučilištu u Splitu', 'fpzg'],
    ['mentor s drugog fakulteta', 'SVEUČILIŠTE U RIJECI PRAVNI FAKULTET Diplomski rad Mentor: X, Fakultet organizacije i informatike, Sveučilište u Zagrebu', 'pravri'],
    ['samo mentorov fakultet uz nepoznatu sastavnicu', 'SVEUČILIŠTE U SPLITU Odjel za nešto Diplomski rad Mentor: X, Medicinski fakultet', null],
    ['ustanova samo u uvodu', 'Seminarski rad Ana Primjer Uvod Istraživanje na Medicinskom fakultetu u Splitu', null],
    ['zajednički studij dvaju sveučilišta', 'SVEUČILIŠTE U ZAGREBU SVEUČILIŠTE U SPLITU PRAVNI FAKULTET', null],
    ['proturječan grad', 'SVEUČILIŠTE U ZAGREBU PRAVNI FAKULTET U SPLITU', null],
    ['odjel bez sveučilišta', 'Odjel za fiziku, završni rad', null],
    ['ime koje dijele Rijeka i Split', 'POMORSKI FAKULTET Završni rad', null],
  ])('lažni pogodak: %s', (_, text, id) => {
    expect(unitOf(text)).toBe(id);
  });

  it('ime bez sveučilišta i grada ostaje pretpostavka i ne preskače pitanje korisniku', () => {
    const program = CATALOG.find((u) => u.id === 'mef')!.programs!.find((p) => !/^Opći/.test(p))!;
    const bare = detectContextFromText(UNITS, 'FILOZOFSKI FAKULTET Filozofija Diplomski rad');
    expect(bare).toMatchObject({ unitId: 'ffzg', program: 'Filozofija', unitAssumed: true });
    expect(isConfidentDetection(bare)).toBe(false);
    expect(detectContextFromText(CATALOG, 'MEDICINSKI FAKULTET ' + program)).toMatchObject({ unitId: 'mef', unitAssumed: true });
    const mentor = 'Diplomski rad Mentor: X, Sveučilište u Zagrebu, Filozofski fakultet, Filozofija';
    expect(isConfidentDetection(detectContextFromText(UNITS, mentor))).toBe(false);
    const placed = detectContextFromText(UNITS, 'FILOZOFSKI FAKULTET Filozofija Diplomski rad Zagreb, 2026.');
    expect(isConfidentDetection(placed)).toBe(true);
  });
});

/**
 * KLASE NASLOVNICA iz neovisnog mjerenja 2026-12-22. Redak je `|`; svaki se slucaj provjerava i s
 * prijelomima redaka i spojen razmakom. `null` su negativne kontrole iste klase.
 */
const COVER_CLASSES: Record<string, Array<[string, string | null]>> = {
  'strano sveučilište': [
    ['SVEUČILIŠTE U MOSTARU|FILOZOFSKI FAKULTET|Diplomski rad|Mostar, 2024.', null],
    ['UNIVERZITET U SARAJEVU|EKONOMSKI FAKULTET|Završni rad', null],
    ['UNIVERZITET U BANJOJ LUCI|PRAVNI FAKULTET', null],
    ['Univerza v Ljubljani|Filozofska fakulteta|Diplomsko delo', null],
    ['Pravni fakultet Univerziteta u Beogradu|Master rad', null],
    ['Filozofski fakultet u Sarajevu|Diplomski rad', null],
    ['Medicinski fakultet|Diplomski rad|Mostar, 2023.', null],
    ['SVEUČILIŠTE U NEPOZNATOM GRADU|PRAVNI FAKULTET', null],
    ['Technische Universität Wien|Diplomarbeit|Mentor: X, Fakultet strojarstva i brodogradnje, Sveučilište u Zagrebu', null],
    ['SVEUČILIŠTE U MOSTARU|Završni rad|Mentor: X, Agronomski fakultet, Sveučilište u Zagrebu', null],
    ['Mašinski fakultet Univerziteta u Sarajevu|Rad|Mentor: X, Fakultet strojarstva i brodogradnje, Sveučilište u Zagrebu', null],
    ['SVEUČILIŠTE U ZAGREBU|FAKULTET POLITIČKIH ZNANOSTI|Usporedba sa Sveučilištem u Mostaru|Diplomski rad', 'fpzg'],
    ['SVEUČILIŠTE U ZAGREBU|UNIVERSITY OF ZAGREB|PRAVNI FAKULTET', 'pravo'],
  ],
  'popis literature': [
    ['Ana Primjer|Umjetnost|Esej|LITERATURA|Horvat, I. Knjiga. Zagreb: Filozofski fakultet Sveučilišta u Zagrebu.', null],
    ['Ana Primjer|Umjetnost|Esej|LITERATURA|Horvat, I. Knjiga. Filozofski fakultet Sveučilišta u Zagrebu, 2010.', null],
    ['Ana Primjer|Esej|Popis literature|Horvat, I. Pravni fakultet Sveučilišta u Zagrebu.', null],
    ['Ana Primjer|Esej|Izvori i literatura|Horvat, I. Pravni fakultet Sveučilišta u Zagrebu.', null],
    ['Ana Primjer|Esej|Horvat, I. Knjiga. Zagreb: Filozofski fakultet Sveučilišta u Zagrebu.', null],
    ['Hrvatska književnost|Literatura i film|FILOZOFSKI FAKULTET SVEUČILIŠTA U ZAGREBU|Esej', 'ffzg'],
  ],
  'fakultet u naslovu rada': [
    ['Sustav za evidenciju na Fakultetu elektrotehnike i računarstva: studija slučaja|Ivo Primjer|Diplomski rad|Fakultet organizacije i informatike|Sveučilište u Zagrebu|Varaždin', 'foi'],
    ['Stavovi studenata Fakulteta političkih znanosti|Ivo Primjer|Diplomski rad|Filozofski fakultet|Sveučilište u Zagrebu', 'ffzg'],
    ['Zadovoljstvo studenata na Pravnom fakultetu u Splitu|Ivo Primjer|EKONOMSKI FAKULTET U RIJECI', 'efri'],
    ['Zadovoljstvo studenata na Pravnom fakultetu u Splitu|Ivo Primjer|SVEUČILIŠTE U ZAGREBU', null],
    ['Rad obranjen na Muzičkoj akademiji', 'muza'],
    ['Rad izrađen na Medicinskom fakultetu u Rijeci|Mentor: X, Fakultet strojarstva i brodogradnje', 'medri'],
  ],
  'službena kratica': [
    ['FER, Zagreb|Ivo Primjer|Seminarski rad', 'fer'],
    ['FOI|Ivo Primjer|Seminarski rad', 'foi'],
    ['Ivo Primjer|FERIT|Završni rad|Osijek, 2024.', 'ferit'],
    ['TVZ|Ivo Primjer|Završni rad', 'tvz'],
    ['FPZG|Ivo Primjer|Mentor: X, Filozofski fakultet', 'fpzg'],
    ['FAKULTET POLITIČKIH ZNANOSTI|Seminarski rad|FER', 'fpzg'],
    ['SVEUČILIŠTE U SPLITU|FER', null],
    ['FER, Split|Seminarski rad', null],
    ['JE LI TRŽIŠTE FER PREMA MALIMA|Ivo Primjer|Seminarski rad', null],
    ['Cijena plina na TTF tržištu|Ivo Primjer|Seminarski rad', null],
    ['Je li to fer, Ivane|Ivo Primjer', null],
    ['Diplomski rad|Mentor: X, FER', null],
    ['VAŽAN GRAD|MORE|PRAVO|PAR', null],
  ],
  'red riječi i prednik': [
    ['LIBERTAS MEĐUNARODNO SVEUČILIŠTE|Diplomski rad', 'libertas'],
    ['VELEUČILIŠTE EFFECTUS|Završni rad', 'effectus'],
    ['POGLED NA SJEVER|SVEUČILIŠTE U ZAGREBU|PRAVNI FAKULTET', 'pravo'],
    ['SVEUČILIŠTE J. J. STROSSMAYERA U OSIJEKU|STROJARSKI FAKULTET U SLAVONSKOM BRODU', 'sfsb'],
    ['Sveučilište Josipa Jurja Strossmayera u Osijeku|Strojarski fakultet|Slavonski Brod, 2015.', 'sfsb'],
    ['SVEUČILIŠTE JOSIPA JURJA STROSSMAYERA U OSIJEKU|STROJARSKI FAKULTET', null],
    ['SVEUČILIŠTE U ZAGREBU|STROJARSKI FAKULTET U SLAVONSKOM BRODU', null],
    ['University of Split|School of Medicine', null],
  ],
};

describe.each(Object.entries(COVER_CLASSES))('naslovnica: %s', (_, cases) => {
  it.each(cases)('%s -> %s', (text, id) => {
    for (const joint of ['\n', ' ']) {
      expect(detectContextFromText(CATALOG, text.split('|').join(joint))?.unitId ?? null).toBe(id);
    }
  });
});

describe('snaga dokaza s naslovnice', () => {
  const assumed = (text: string) => detectContextFromText(CATALOG, text)?.unitAssumed ?? false;

  it('kratica i fakultet iz naslova rada traže potvrdu, a kratica uz svoje sveučilište ne', () => {
    expect(assumed('FER, Zagreb\nSeminarski rad')).toBe(true);
    expect(assumed('Stavovi studenata na Fakultetu političkih znanosti\nIvo Primjer')).toBe(true);
    expect(assumed('SVEUČILIŠTE U ZAGREBU\nFER\nDiplomski rad')).toBe(false);
    expect(assumed('Rad obranjen na Fakultetu političkih znanosti')).toBe(false);
  });

  it('popis kratica slijedi katalog i `kratica` iz site-stats, bez dviju istih', () => {
    const units = siteStats.units as Record<string, { kratica: string }>;
    const drift = [...COVER_ACRONYMS].filter((id) => units[id]?.kratica !== id.toUpperCase() || !CATALOG.some((u) => u.id === id));
    expect(drift).toEqual([]);
    for (const word of ['grad', 'pravo', 'more', 'muza', 'par', 'vuka', 'pmf', 'mef', 'kif', 'fpz']) {
      expect(COVER_ACRONYMS.has(word)).toBe(false);
    }
  });
});
