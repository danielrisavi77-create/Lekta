// @vitest-environment node
// Predlozak smije nemati polje za mentora ili studij, ali upisani podatak ne smije nestati presutno.
import { describe, it, expect } from 'vitest';
import { buildTitlePage } from '../src/tools/title-page';
import type { TitlePageTemplate } from '../src/title-pages/template-schema';
import templates from '../data/title-pages/templates.json';

describe('naslovnica', () => {
  const INPUT = { university: 'Sveučilište u Zagrebu', faculty: 'FER', study: 'Računarstvo', author: 'Ana Horvat', title: 'Naslov', workType: 'Diplomski rad', mentor: 'Ivo Ivić', place: 'Zagreb', year: '2026' };
  const all = templates as unknown as TitlePageTemplate[];

  it('upisani mentor i studij kojih predlozak nema su prijavljeni, u svakom predlosku', () => {
    let withoutMentor = 0;
    for (const template of all) {
      const model = buildTitlePage(INPUT, template);
      const text = model.lines.map((l) => l.text).join('\n').toLowerCase();
      for (const [value, label] of [['Ivo Ivić', 'mentor'], ['Računarstvo', 'studij']] as const) {
        expect(model.omitted.includes(label), `${template.id} ${label}`).toBe(!text.includes(value.toLowerCase()));
      }
      if (model.omitted.includes('mentor')) withoutMentor++;
    }
    expect(withoutMentor).toBeGreaterThan(0);
    expect(buildTitlePage(INPUT).omitted).toEqual([]);
  });

  it('ustanova bez sastavnica ne trazi fakultet', () => {
    const input = { ...INPUT, faculty: '' };
    expect(buildTitlePage(input).missing).toContain('fakultet');
    expect(buildTitlePage({ ...input, noFaculty: true }).missing).toEqual([]);
  });
});
