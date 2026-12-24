import { describe, expect, it } from 'vitest';
import catalog from '../data/catalog/zagreb-catalog.json';
import { programNote } from '../src/profiles/program-notes';
import { renderProfileCard } from '../src/ui/profile-card';

const fpzg = (catalog as { units: { id: string; programs: string[] }[] }[]).flatMap((g) => g.units).find((u) => u.id === 'fpzg')!;

describe('FPZG programi bez vlastitih pravila', () => {
  it('zdruzeni studij ima napomenu, a naziv se poklapa s katalogom; ostali programi je nemaju', () => {
    const uz = fpzg.programs.filter((p) => programNote('fpzg', p));
    expect(uz).toEqual(['Združeni interdisciplinarni diplomski studij o jugoistočnoj Europi']);
    const kartica = (napomena: string | null) => renderProfileCard({ naslov: 'FPZG', vrsta: 'Diplomski rad', statusKey: 'generic', statusLabel: 'Generička provjera', nesiguran: false, napomena }, (x) => x);
    expect(kartica(programNote('fpzg', uz[0]))).toContain('samo opća provjera');
    expect(kartica(null)).not.toContain('samo opća provjera');
  });

  it('Vojno vodenje vise nije pod FPZG-om (nositelj je Sveuciliste obrane i sigurnosti)', () => {
    expect(fpzg.programs.join()).not.toContain('Vojno');
  });
});
