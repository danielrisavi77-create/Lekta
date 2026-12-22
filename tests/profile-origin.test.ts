import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  assumptions, chosenProgram, chosenWork, confirmApplied, confirmField, confirmShown, noteReading, programKnown,
  readingStands, resetOrigin, workInDocument, workWasAssumed,
} from '../src/ui/profile-origin';
import { readCover, type CoverReading } from '../src/ui/cover-reading';
import { renderProfileCard } from '../src/ui/profile-card';

const UNITS = [
  { id: 'ffzg', name: 'Filozofski fakultet', institutionId: 'unizg', institutionName: 'Sveučilište u Zagrebu', programs: ['Filozofija'] },
  { id: 'ffst', name: 'Filozofski fakultet u Splitu', institutionId: 'unist', institutionName: 'Sveučilište u Splitu', programs: ['Filozofija'] },
  { id: 'fer', name: 'Fakultet elektrotehnike i računarstva', institutionId: 'unizg', institutionName: 'Sveučilište u Zagrebu', programs: ['Računarstvo'] },
];
const opcije = (...ids: string[]) => ids.map((id) => `<option value="${id}">${id}</option>`).join('');
const postavi = (id: string, value: string) => { (document.getElementById(id) as HTMLSelectElement).value = value; };
const obrazac = (unit: string, program: string, work = 'graduate') => {
  postavi('unitSelect', unit); postavi('programSelect', program); postavi('workType', work);
};
const NISTA: CoverReading = { ctx: null, work: '', university: false };
const procitaj = (reading: CoverReading | null, interrupted = false, locked: string | null = null) => noteReading(reading, interrupted, locked);
const fakultet = () => assumptions(false).faculty;

beforeEach(() => {
  resetOrigin();
  document.body.innerHTML = `<select id="institutionSelect">${opcije('', 'unizg')}</select>`
    + `<select id="unitSelect">${opcije('', 'ffzg', 'ffst', 'fer')}</select>`
    + `<select id="programSelect">${opcije('', 'Filozofija', 'Računarstvo')}</select>`
    + `<select id="workType">${opcije('seminar', 'final', 'graduate')}</select>`
    + `<select id="citationStyle">${opcije('harvard', 'apa7')}</select><div id="detectBadge"></div>`;
});

describe('čitanje naslovnice', () => {
  it('odlomci i naslov iz svojstava ostaju zasebni redci', () => {
    // Kratica u vlastitom retku je podatak naslovnice; spojena razmakom s naslovom je samo riječ.
    const reci = ['JE LI TRŽIŠTE PRAVEDNO', 'FER', 'Ivo Primjer'];
    expect(readCover(UNITS, reci, '').ctx?.unitId).toBe('fer');
    expect(readCover(UNITS, [reci.join(' ')], '').ctx).toBeNull();
    expect(readCover(UNITS, ['Tekst'], 'Završni rad').work).toBe('final');
  });

  it('vrsta rada se čita i kad fakulteta nema', () => {
    expect(readCover(UNITS, ['Ivo Primjer', 'Završni rad'], '')).toMatchObject({ ctx: null, work: 'final', university: false });
  });
});

describe('pretpostavljeno sveučilište', () => {
  it('imenuje pretpostavku i ne vrijedi bez potvrde', () => {
    const reading = readCover(UNITS, ['FILOZOFSKI FAKULTET', 'Filozofija', 'Diplomski rad'], '');
    expect(reading.ctx?.unitAssumed).toBe(true);
    procitaj(reading);
    obrazac('ffzg', 'Filozofija');
    expect(fakultet()).toBe('Sveučilište nije navedeno u dokumentu. Pretpostavljeno je: Sveučilište u Zagrebu.');
    expect(readingStands(reading.ctx!)).toBe(false);
    confirmField('#workType'); // druga vrsta rada nije potvrda sveučilišta
    confirmField('#programSelect');
    expect(fakultet()).not.toBe('');
    confirmShown();
    expect(fakultet()).toBe('');
    procitaj(reading); // nova verzija istog rada
    expect(fakultet()).toBe('');
    expect(readingStands(reading.ctx!)).toBe(true);
  });

  it('ne tvrdi da sveučilišta nema kad ga dokument spominje', () => {
    const reading = readCover(UNITS, ['Diplomski rad', 'Mentor: X, Sveučilište u Zagrebu, Filozofski fakultet'], '');
    expect(reading.ctx?.unitAssumed).toBe(true);
    procitaj(reading);
    expect(fakultet()).toContain('Dokument ne potvrđuje kojem fakultetu');
    expect(fakultet()).toContain('Sveučilište u Zagrebu');
  });

  it('potpuna naslovnica ne traži potvrdu', () => {
    const reading = readCover(UNITS, ['SVEUČILIŠTE U ZAGREBU', 'FILOZOFSKI FAKULTET', 'Filozofija', 'Diplomski rad'], '');
    procitaj(reading);
    obrazac('ffzg', 'Filozofija');
    expect(assumptions(false)).toEqual({ faculty: '', work: '', style: '' });
    expect(readingStands(reading.ctx!)).toBe(true);
  });
});

describe('fakultet koji nije u dokumentu', () => {
  it('spremljeni odabir je prijedlog, a potvrda u ovom posjetu vrijedi i za novu verziju', () => {
    obrazac('fer', 'Računarstvo'); // spremljene postavke ne bilježe potvrdu
    procitaj(NISTA);
    expect(fakultet()).toBe('Fakultet nije pronađen u dokumentu. Ponuđen je prethodni odabir: fer.');
    confirmShown();
    procitaj(NISTA);
    expect(fakultet()).toBe('');
  });

  it('ranija detekcija bez klika je prijedlog, i kad je korisnik prije potvrdio drugi fakultet', () => {
    obrazac('fer', 'Računarstvo');
    confirmShown();
    procitaj(readCover(UNITS, ['SVEUČILIŠTE U SPLITU', 'FILOZOFSKI FAKULTET', 'Filozofija'], ''));
    obrazac('ffst', 'Filozofija');
    expect(fakultet()).toBe('');
    procitaj(NISTA);
    expect(fakultet()).toContain('Fakultet nije pronađen u dokumentu.');
    expect(programKnown()).toBe(true); // prijedlog ostaje cijel
  });

  it.each([
    ['ručni odabir', () => { confirmField('#unitSelect'); confirmField('#programSelect'); }],
    ['poveznica, ulaz ili sesija', () => confirmApplied({ unit: 'fer', program: 'Računarstvo' })],
  ])('%s u ovom posjetu ne traži dodatni klik', (_, potvrdi) => {
    obrazac('fer', 'Računarstvo');
    potvrdi();
    procitaj(NISTA);
    expect(fakultet()).toBe('');
  });

  it('odabir koji obrazac nije prihvatio nije potvrda, a brava s ulaza jest', () => {
    obrazac('fer', 'Računarstvo');
    confirmApplied({ unit: 'nepostojeci' });
    procitaj(NISTA);
    expect(fakultet()).not.toBe('');
    procitaj(NISTA, false, 'fer');
    expect(fakultet()).toBe('');
  });

  it('izmjena obrasca dok se dokument čita ne propušta spremljeni fakultet', () => {
    obrazac('fer', 'Računarstvo');
    confirmField('#workType');
    procitaj(readCover(UNITS, ['SVEUČILIŠTE U ZAGREBU', 'FILOZOFSKI FAKULTET', 'Filozofija'], ''), true);
    expect(fakultet()).toContain('drugi fakultet');
  });

  it('nečitljiva naslovnica vrijedi kao da fakultet nije pronađen', () => {
    obrazac('fer', 'Računarstvo');
    procitaj(null);
    expect(fakultet()).toContain('nije pronađen');
  });
});

describe('vrsta rada i stil', () => {
  it('početna vrsta je pretpostavka dok ne piše u dokumentu ili je korisnik ne potvrdi', () => {
    obrazac('fer', 'Računarstvo');
    procitaj(NISTA);
    expect(assumptions(false).work).toBe('Vrsta rada nije pronađena u dokumentu. Pretpostavljeno je: graduate.');
    confirmField('#workType');
    expect(assumptions(false).work).toBe('');
    postavi('workType', 'final');
    procitaj({ ...NISTA, work: 'final' });
    expect(workInDocument()).toBe('final');
    expect(assumptions(false).work).toBe('');
  });

  it('nepotvrđena vrsta iz prethodnog dokumenta nije korisnikov odabir', () => {
    obrazac('fer', 'Računarstvo');
    procitaj(NISTA); // vrijednost iz postavki, prije ijednog dokumenta
    expect(workWasAssumed()).toBe(false);
    procitaj({ ...NISTA, work: 'final' });
    expect(workWasAssumed()).toBe(true);
    confirmShown();
    procitaj(NISTA);
    expect(workWasAssumed()).toBe(false);
  });

  it('stil je pretpostavka samo kad ga profil ne određuje', () => {
    expect(assumptions(true).style).toBe('Pravila profila ne određuju stil citiranja. Pretpostavljeno je: harvard.');
    expect(assumptions(false).style).toBe('');
    confirmField('#citationStyle');
    expect(assumptions(true).style).toBe('');
  });

  it('potvrđeni studij i vrsta vrijede samo uz isti fakultet', () => {
    obrazac('fer', 'Računarstvo', 'final');
    confirmShown();
    expect([chosenProgram('fer'), chosenProgram('ffzg'), chosenWork()]).toEqual(['Računarstvo', '', 'final']);
    postavi('unitSelect', 'ffzg');
    expect(chosenWork()).toBe('');
  });

  it('kartica označava pretpostavke i ne tvrdi da studij nije prepoznat', () => {
    const podaci = { naslov: 'X', vrsta: 'Diplomski rad', citiranje: 'Harvard', statusKey: 'verified', statusLabel: 'x', nesiguran: true };
    const html = renderProfileCard({ ...podaci, pretpostavke: { faculty: 'Prva.', work: 'Druga.', style: 'Treća.' } }, (x) => x);
    expect(html).toContain('Diplomski rad · pretpostavka');
    expect(html).toContain('Harvard · pretpostavka');
    expect(html).toContain('Prva. Druga. Treća. Potvrdi ili promijeni profil.');
    expect(html).not.toContain('Nisam prepoznao');
    expect(renderProfileCard({ ...podaci, nesiguran: false }, (x) => x)).not.toContain('pretpostavka');
  });
});

it('pozadinska analiza i sama provjera čekaju potvrdu fakulteta', () => {
  const app = readFileSync('src/ui/app.ts', 'utf8');
  const gard = (izvor: string) => /if\(needsStudy\(\)\|\|profileConflict\|\|assumed\(\)\.faculty\|\|/.test(izvor)
    && /if\(assumed\(\)\.faculty\|\|needsProfileConfirmation\(/.test(izvor);
  expect(gard(app)).toBe(true);
  expect(gard(app.replaceAll('assumed().faculty||', ''))).toBe(false);
});
