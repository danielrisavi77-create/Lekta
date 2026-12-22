import { beforeEach, describe, expect, it } from 'vitest';
import {
  dropStaleUnit, facultyMissing, fillUnitSelect, forgetDetectedUnit, missingProfileField, noteDetectedUnit,
  renderUnknownFacultyCard,
} from '../src/ui/faculty-choice';
import { profileAction } from '../src/ui/profile-card';

const izbornik = (id: string) => document.getElementById(id) as HTMLSelectElement;
const opcija = (id: string) => `<option value="${id}">${id}</option>`;

beforeEach(() => {
  forgetDetectedUnit();
  document.body.innerHTML = `<select id="institutionSelect">${opcija('')}${opcija('unizg')}</select>`
    + '<select id="unitSelect"></select><select id="programSelect"></select>';
});

describe('neodabran fakultet', () => {
  it('više jedinica čeka odabir, jedina jedinica se uzima sama', () => {
    fillUnitSelect(izbornik('unitSelect'), [opcija('a'), opcija('b')]);
    expect(facultyMissing()).toBe(true);
    fillUnitSelect(izbornik('unitSelect'), [opcija('a')]);
    expect(facultyMissing()).toBe(false);
    expect(izbornik('unitSelect').value).toBe('a');
    fillUnitSelect(izbornik('unitSelect'), []);
    expect(facultyMissing()).toBe(true);
  });

  it('traži prvo fakultet, pa studij, a jedinica bez izbora studija je potpuna', () => {
    izbornik('programSelect').innerHTML = opcija('') + opcija('s');
    fillUnitSelect(izbornik('unitSelect'), [opcija('a'), opcija('b')]);
    expect(missingProfileField()?.id).toBe('unitSelect');
    izbornik('unitSelect').value = 'a';
    expect(missingProfileField()?.id).toBe('programSelect');
    izbornik('programSelect').innerHTML = opcija('s');
    expect(missingProfileField()).toBeNull();
    izbornik('programSelect').innerHTML = '';
    expect(missingProfileField()).toBeNull();
  });

  it('novi dokument odbacuje samo fakultet koji je donijela detekcija', () => {
    fillUnitSelect(izbornik('unitSelect'), [opcija('a'), opcija('b')]);
    izbornik('institutionSelect').value = 'unizg';
    izbornik('unitSelect').value = 'a';
    noteDetectedUnit('a', 'a'); // detekcija je samo potvrdila postojeći odabir
    expect(dropStaleUnit()).toBe(false);
    noteDetectedUnit('', 'a');
    forgetDetectedUnit(); // korisnik je zatim sam birao
    expect(dropStaleUnit()).toBe(false);
    noteDetectedUnit('', 'a');
    expect(dropStaleUnit()).toBe(true);
    expect(izbornik('institutionSelect').value).toBe('');
  });

  it('kartica razlikuje čitanje, neprepoznat i još neodabran fakultet', () => {
    expect(renderUnknownFacultyCard(true, false)).not.toContain('nije prepoznat');
    expect(renderUnknownFacultyCard(false, false)).toContain('Fakultet nije prepoznat');
    expect(renderUnknownFacultyCard(false, true)).toContain('Fakultet nije odabran');
    expect(profileAction(false, true, false, false, false, true)).toBe('Odaberi fakultet →');
    expect(profileAction(false, true, false, false, false)).toBe('Odaberi studij →');
  });
});
