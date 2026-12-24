/** Radne biljeske verifikatora ne smiju do studenta, ni sadasnje ni buduce. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fieldValidationCardsHtml, fieldValidationText, studentValidation } from '../src/ui/profile-validation-view';

interface Fv { scope?: string; productDecision?: string; confirmed?: string[]; observedDeviations?: string[]; sample?: Record<string, number> }
const profili = JSON.parse(readFileSync('data/profiles/verified-profiles.json', 'utf8')) as Array<{ id: string; fieldValidation?: Fv }>;
const katedre = JSON.parse(readFileSync('data/profiles/legal-departments.json', 'utf8')) as Array<{ id: string; fieldValidation?: Fv }>;
const sve = [...profili, ...katedre].filter((p) => p.fieldValidation) as Array<{ id: string; fieldValidation: Fv }>;
const INTERNO = /CLAUDE\.md|commit|sha256|\.json|preflight|parser|golden|driver|scored|PID/i;
const biljeske = (fv: Fv): string[] =>
  [fv.scope, fv.productDecision, ...(fv.confirmed ?? []), ...(fv.observedDeviations ?? [])].filter((x): x is string => !!x);

describe('provjera profila za studenta', () => {
  it('nijedan profil u podacima ne ispisuje radnu biljesku', () => {
    // Kontrola da gard ima sto uhvatiti: podaci DANAS sadrze interne biljeske.
    expect(sve.length).toBeGreaterThan(200);
    expect(sve.filter((p) => biljeske(p.fieldValidation).some((t) => INTERNO.test(t))).length).toBeGreaterThan(50);
    for (const p of sve) {
      const vidljivo = fieldValidationCardsHtml(p.fieldValidation) + JSON.stringify(studentValidation(p.fieldValidation));
      expect(vidljivo, p.id).not.toMatch(INTERNO);
      for (const t of biljeske(p.fieldValidation)) expect(vidljivo.includes(t), p.id).toBe(false);
    }
  });

  it('broj radova je iz uzorka, a bez uzorka se to kaze', () => {
    expect(fieldValidationText({ sample: { publicPdfAudits: 3, docxAudits: 1 } })).toContain('4 stvarna rada');
    expect(fieldValidationText({ sample: { publicPdfAudits: 21 } })).toContain('21 stvarnom radu');
    expect(fieldValidationText({ sample: { publicPdfAudits: 12 } })).toContain('12 stvarnih radova');
    expect(fieldValidationText({ sample: { syntheticDocxAudits: 5 } })).toContain('nije isproban');
    expect(fieldValidationText(null)).toContain('nije isproban');
  });

  it('app.ts, kartica profila i sazetak provjera ne ispisuju polja s biljeskama', () => {
    const app = ['app.ts', 'profile-note.ts', 'results/validation-summary.ts'].map((f) => readFileSync(`src/ui/${f}`, 'utf8')).join('\n');
    expect(/\b(?:fv|dfv|fieldValidation|departmentValidation)\??\.(?:scope|productDecision|confirmed|observedDeviations|note)\b/.test(app)).toBe(false);
    expect(/escapeHtml\(p\.validationNote/.test(app)).toBe(false);
  });
});
