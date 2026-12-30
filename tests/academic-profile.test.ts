import { expect, test } from 'vitest';
import { academicProfile } from '../training-pipeline/academic-profile';

const cover = 'Sveučilište u Zagrebu\nFakultet političkih znanosti\nDiplomski studij Politologija\nDiplomski rad';

test('selects by programme and work type, not registry order', () => {
  expect(academicProfile(cover).profileId).toBe('fpzg-politologija-diplomski');
  expect(academicProfile(cover.replace('Politologija', 'Politologija – Nacionalna sigurnost')).profileId)
    .toBe('fpzg-nacionalna-sigurnost-diplomski');
});

test('rejects uncertain or non-academic inputs', () => {
  expect(academicProfile('Upute\n' + cover).skip).toBe('administrative-or-template');
  expect(academicProfile('Ekonomski fakultet\nDiplomski rad').skip).toBe('unclear-institution');
  expect(academicProfile(cover.replace('Politologija', 'Nepoznato')).skip).toBe('no-unique-verified-program');
  expect(academicProfile(cover + '\nZavršni rad').skip).toBe('unclear-work-type');
  expect(academicProfile('Kolegij: matematika').skip).toBe('unclear-work-type');
});

test('numbered FER thesis yields a review hint, never a partial automatic profile', () => {
  const fer = 'Sveučilište u Zagrebu\nFakultet elektrotehnike i računarstva\n';
  expect(academicProfile(fer + 'ZAVRŠNI RAD br. 1234')).toEqual({
    skip: 'no-unique-verified-program', unitId: 'fer', workType: 'final',
    reviewProfileId: 'fer-zavrsni', reviewProfileStatus: 'partial',
  });
  expect(academicProfile(fer + 'ZAVRŠNI RAD br. XXXX').skip).toBe('unclear-work-type');
  expect(academicProfile(fer + 'ZAVRŠNI RAD br. 1234 – prijava').skip).toBe('unclear-work-type');
  expect(academicProfile(cover.replace('Politologija', 'Nepoznato'))).not.toHaveProperty('reviewProfileId');
  expect(academicProfile(cover + ' br. 123').profileId).toBe('fpzg-politologija-diplomski');
});

test('legacy study spelling and programme labels, without inventing a TVZ work type', () => {
  const final = cover.replace('Diplomski studij', 'Studij: Preddiplomski studij').replace('Diplomski rad', 'Završni rad');
  expect(academicProfile(final).profileId).toBe('fpzg-politologija-zavrsni');
  expect(academicProfile('Tehničko veleučilište u Zagrebu\nStručni studij informatike'))
    .toEqual({ skip: 'unclear-work-type', unitId: 'tvz', program: 'Informatika' });
});

test('Split cover variants retain the distinction between an empty and a filled label', () => {
  const fesb = 'Sveučilište u Splitu\nFakultet elektrotehnike, strojarstva i brodogradnje\nZavršni rad\nIme i prezime: ';
  expect(academicProfile(fesb + 'Primjer Test').reviewProfileId).toBe('fesb-zavrsni');
  expect(academicProfile(fesb).skip).toBe('administrative-or-template');
  expect(academicProfile('Sveučilište u Splitu\nSveučilišni odjel za stručne studije\nZ A V R Š N I   R A D').reviewProfileId)
    .toBe('oss-zavrsni');
});

test('partial programme selection is diagnostic only and conflicts block it', () => {
  const title = 'Sveučilište u Zagrebu\nFakultet elektrotehnike i računarstva\nZavršni rad\nStudij: Računarstvo';
  expect(academicProfile(title)).toMatchObject({profileId:'fer-zavrsni', diagnosticOnly:true});
  expect(academicProfile(title + '\nStudij: Elektrotehnika i informacijska tehnologija').skip).toBe('ambiguous-program');
  expect(academicProfile('Sveučilište Jurja Dobrile u Puli\nFakultet informatike u Puli\nZavršni rad\nStudijski smjer: Informatika').profileId).toBe('fipu-zavrsni');
});

test('Baltazar seminar guide is diagnostic only and needs an institutional cover', () => {
  const title='Veleučilište\ns pravom javnosti\nBaltazar Zaprešić\nSeminarski rad';
  expect(academicProfile(title)).toMatchObject({profileId:'bak-seminarski',diagnosticOnly:true});
  expect(academicProfile('Baltazar\nSeminarski rad').profileId).toBeUndefined();
  expect(academicProfile(title.replace('Seminarski','Diplomski')).profileId).not.toBe('bak-seminarski');
});
