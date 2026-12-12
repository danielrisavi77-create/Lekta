// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { requiresCitationChoice } from '../src/citations/choice-policy';
import { VERIFIED_PROFILE_REGISTRY } from '../src/profiles/profile-registry';
import { ProfileCitationSelection } from '../src/ui/profile-citation-selection';
import { readSelectionIds } from '../src/ui/profile-selection-ids';
import { ubaciStranicu } from './helpers/dom-fixture';

const efzg = { id: 'efzg-zavrsni', rules: { recommendedCitation: 'harvard' } };
const file = () => new File(['x'], 'rad.docx');
const style = () => document.querySelector<HTMLSelectElement>('#citationStyle')!;
const score = () => document.querySelector<HTMLInputElement>('#scoreCitationStyle')!;
let controller: AbortController | undefined;
const choice = () => {
  controller?.abort();
  controller = new AbortController();
  const ui = new ProfileCitationSelection(document, requiresCitationChoice);
  ui.bind(() => {}, controller.signal);
  return ui;
};

beforeEach(() => {
  ubaciStranicu();
  for (const [id, value] of Object.entries({ institutionSelect: 'unizg', unitSelect: 'efzg', programSelect: 'Prijediplomski studiji Ekonomskog fakulteta (zavrsni rad)' })) {
    const field = document.getElementById(id) as HTMLSelectElement;
    const option = document.createElement('option');
    option.value = value;
    field.add(option);
    field.value = value;
  }
  (document.getElementById('workType') as HTMLSelectElement).value = 'final';
});

describe('DAN-1615 · odabir stila pripada dokumentu i profilu', () => {
  it('svaki profil kreće iz svoje preporuke ili postavke obrasca, bez izričitog odabira', () => {
    const ui = choice();
    ui.fileChanged(file(), false);
    const panel = document.getElementById('citationScoring')!;
    const ponudjeni: string[] = [];
    for (const profile of VERIFIED_PROFILE_REGISTRY) {
      style().value = 'ieee';
      ui.sync(profile, true);
      expect(style().value, profile.id).toBe(profile.rules?.recommendedCitation ?? 'harvard');
      expect(ui.explicit, profile.id).toBe(false);
      expect(panel.hidden, profile.id).toBe(!requiresCitationChoice(profile.id));
      if (!panel.hidden) ponudjeni.push(profile.id);
    }
    expect(ponudjeni).toContain('efzg-zavrsni');
    expect(ponudjeni).toContain('pravri-zavrsni');
    expect(ponudjeni).not.toContain('fpzg-politologija-diplomski');
  });

  it('potvrda istog stila preživi osvježavanje istog profila, ali ne promjenu profila ni novi File istog imena', () => {
    const ui = choice();
    ui.sync(efzg, true);
    expect(score().disabled).toBe(true);
    ui.fileChanged(file(), false);
    score().click();
    expect(ui.explicit).toBe(true);
    ui.sync(efzg, false);
    expect(ui.explicit).toBe(true);
    ui.sync({ ...efzg, id: 'efzg-specijalisticki' }, true);
    expect(ui.explicit).toBe(false);
    score().click();
    expect(ui.explicit).toBe(true);
    ui.fileChanged(file(), true);
    expect(ui.explicit).toBe(false);
    expect(score().checked).toBe(false);
  });

  it('snimka za isti rad vraća izbor, a stare postavke, povijest, zamjena stila ili promjena profila ne daju potvrdu', () => {
    const prior = choice();
    prior.sync(efzg, true);
    prior.fileChanged(file(), false);
    style().value = 'vancouver';
    style().dispatchEvent(new Event('change'));
    const snapshot = prior.snapshot();
    expect(snapshot.citationChoice).toBeTruthy();
    expect(readSelectionIds(document)).not.toHaveProperty('citationChoice');

    const restored = choice();
    restored.sync(efzg, true, snapshot, true);
    expect(restored.explicit).toBe(false);
    restored.fileChanged(file(), true);
    expect(restored.explicit).toBe(true);
    expect(style().value).toBe('vancouver');
    score().click();
    expect(restored.explicit).toBe(false);
    expect(restored.snapshot()).not.toHaveProperty('citationChoice');

    const controls = [
      { saved: { ...snapshot, citationChoice: undefined } },
      { saved: { ...snapshot, citationChoice: 'true' } },
      { saved: { ...snapshot, citation: 'apa7' } },
      { saved: { ...snapshot, citation: 'nepoznato' } },
      { saved: { ...snapshot, program: 'drugi studij' } },
      { saved: snapshot, id: 'efzg-diplomski' },
      { saved: snapshot, session: false },
      { saved: snapshot, programmatic: false },
    ];
    for (const { saved, id, session, programmatic } of controls) {
      const current = choice();
      current.sync({ ...efzg, id: id ?? efzg.id }, true, saved, session ?? true);
      current.fileChanged(file(), programmatic ?? true);
      expect(current.explicit).toBe(false);
      expect(score().checked).toBe(false);
    }
  });

  it('zaključani i nepoznati stilovi ne daju potvrdu, a posebne upute ne nude bodovanje', () => {
    const ui = choice();
    ui.sync({ ...efzg, rules: { recommendedCitation: 'custom' } }, true);
    ui.fileChanged(file(), false);
    expect(score().disabled).toBe(true);
    style().value = 'apa7';
    style().dispatchEvent(new Event('change'));
    expect(ui.explicit).toBe(true);
    ui.sync({ ...efzg, rules: { ...efzg.rules, citationLocked: true } }, false, ui.snapshot(), true);
    expect(style().value).toBe('harvard');
    expect(style().disabled).toBe(true);
    expect(ui.explicit).toBe(false);
    ui.sync({ ...efzg, rules: { recommendedCitation: 'nepoznato' } }, true);
    expect(style().value).toBe('harvard');
    expect(style().disabled).toBe(false);
    expect(ui.explicit).toBe(false);
  });
});
