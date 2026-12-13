// @vitest-environment node
import { once, withMutants } from './helpers/source-mutant';
import { describe, expect, it } from 'vitest';
import { detectScoredSections } from '../src/analysis/scored-sections';
import { scoredSectionProblems } from './helpers/scored-section-problems';

async function problems(from: string, to: string) {
  return withMutants([{
    relative: 'src/analysis/scored-sections.ts',
    mutate: (source) => once(source, from, to),
  }], (mod) => scoredSectionProblems(mod.detectScoredSections));
}

describe('DAN-1616: mutacije bodovanja strukture', () => {
  it('čista kontrola izvora i izdvojene kopije', async () => {
    expect(scoredSectionProblems(detectScoredSections)).toEqual([]);
    const anchor = '!toc.has(p.index)';
    expect(await problems(anchor, anchor)).toEqual([]);
  });
  it('dopušta naslove iz stila sadržaja na oba nalaza', async () => {
    expect(await problems('!TOC_STYLE.test(normalize(p.styleName))', 'true')).toEqual(['stil (opća)', 'stil (profilna)']);
  });
  it('dopušta redak ručnog sadržaja', async () => {
    expect(await problems('!toc.has(p.index)', 'true')).toEqual(['ručni (profilna)', 'polje bez stila']);
  });
  it('zaobilazi provjeru sadržaja unutar polja', async () => {
    expect(await problems('for (const i of fieldEntries(body)) toc.add(i);', '')).toEqual(['polje bez stila']);
  });
  it('smatra dio riječi naslovom', async () => {
    expect(await problems('if (prefix !== term) return false;', '')).toEqual(['prefiks (profilna)']);
  });
  it('dopušta običnu rečenicu umjesto naslova', async () => {
    expect(await problems('|| isHeadingParagraph(', '|| true || isHeadingParagraph(')).toEqual(['rečenica (profilna)']);
  });
  it('otkriva odbijanje engleskog naslova u jezičnom paru', async () => {
    expect(await problems("if (name === 'abstract') return i === english;", '')).toEqual(['kratki naslovi']);
  });
  it('otkriva dvostruko priznavanje engleskog naslova preko hrvatskog prefiksa', async () => {
    expect(await problems("if (name.startsWith('sazetakna'))", 'if (false)')).toEqual(['dvostruko priznanje']);
  });
  it('otkriva primjenu na drukčiji jezični par', async () => {
    expect(await problems('croatian >= 0 && english >= 0', 'croatian >= 0 || english >= 0')).toEqual(['drugi jezici']);
  });
});

const evidenceCases = [
  { id: 'par-zavrsni', key: 'declaration', label: 'prazna izjava', lines: ['Izjava o akademskoj čestitosti', 'Uvod', 'Ovo je uvod.'], ok: false },
  { id: 'par-diplomski', key: 'declaration', label: 'inačica naziva', lines: ['Izjava o akademijskoj čestitosti', 'Sintetički odlomak izjave.'], ok: true },
  { id: 'dizajn-diplomski', key: 'projektni', label: 'prazan projekt', lines: ['1. Projektni dio', '2. Literatura'], ok: false },
  { id: 'dizajn-diplomski', key: 'projektni', label: 'rečenica', lines: ['Projekt se obrađuje u nastavku.', 'Tekst.'], ok: false },
  { id: 'umas-zavrsni', key: 'sazetak', label: 'samo hrvatski', lines: ['Sažetak: Ogledni tekst.', 'Abstract', 'Keywords: example'], ok: false },
  { id: 'umas-diplomski', key: 'sazetak', label: 'samo engleski', lines: ['Sažetak na engleskom jeziku: Sample.', 'Abstract: Example.'], ok: false },
  { id: 'umas-zavrsni', key: 'kljucne-rijeci', label: 'samo engleske', lines: ['Keywords: example'], ok: false },
  { id: 'umas-diplomski', key: 'kljucne-rijeci', label: 'par riječi', lines: ['Ključne riječi', 'primjer', 'Key words: example'], ok: true },
  { id: 'umas-diplomski', key: 'sazetak', label: 'kartice', lines: ['Temeljna dokumentacijska kartica', 'Umjetnička akademija u Splitu', 'Primjer sažetka.', 'Basic documentation card', 'The Arts Academy', 'A sample abstract (with a final note)'], ok: true },
  { id: 'umas-zavrsni', key: 'sazetak', label: 'prazna kartica', lines: ['Temeljna dokumentacijska kartica', 'Ime i prezime STUDENTA', '(tekst sažetka rada pisan u jednom odjeljku, max. 150 riječi)', 'Summary: Example.'], ok: false },
  { id: 'par-zavrsni', key: 'declaration', label: 'polje imena', lines: ['Izjava o akademskoj čestitosti', 'Ime i prezime: ____', 'Student/ica: ___'], ok: false },
  { id: 'umas-diplomski', key: 'kljucne-rijeci', label: 'podnožje', lines: ['Ključne riječi:', 'Rad je pohranjen u knjižnici.', 'Rad sadrži:', '[XX] stranica', 'Keywords:', 'Thesis deposited in the library.', 'Thesis consists of: [XX] pages', 'Reviewers: Primjer'], ok: false },
  { id: 'dizajn-diplomski', key: 'projektni', label: 'na naslovnici', lines: ['Projekt: Ime projekta', 'Ime Prezime'], ok: false },
  { id: 'drugi-profil', key: 'declaration', label: 'drugi profil', lines: ['Izjava o akademskoj čestitosti'], ok: true },
];

function evidenceProblems(detect: typeof detectScoredSections) {
  return evidenceCases.filter(({ id, key, label, lines, ok }) => {
    const paragraphs = lines.map((text, i) => ({ index: i + 1, text }));
    const entry = { label, key, terms: [lines[0]] };
    return detect(paragraphs, 'hr', [entry], [], false, id).required[0].found !== ok;
  }).map(c => c.label);
}

describe('DAN-6, opažanja u tekstu rada', () => {
  it('razdvaja uparene oznake i odlomke od praznih naslova', () => {
    expect(evidenceProblems(detectScoredSections)).toEqual([]);
  });
  it.each([
    ["result.set('declaration', found.has('declaration'))", "result.set('declaration', true)", ['prazna izjava', 'polje imena']],
    ["found.has('project')", 'true', ['prazan projekt', 'rečenica', 'na naslovnici']],
    ["result.set(key, hr && en)", "result.set(key, hr || en)", ['samo hrvatski', 'samo engleski', 'samo engleske', 'prazna kartica']],
    ["found.has('keywords-hr')", "true", ['samo engleske']],
    ["found.has('card-en')", 'false', ['kartice']],
  ] as const)('otkriva zaobilaženje uvjeta %s', async (from, to, expected) => {
    const errors = await withMutants([{
      relative: 'src/analysis/scored-sections.ts', mutate: s => once(s, from, to),
    }], m => evidenceProblems(m.detectScoredSections));
    expect(errors).toEqual(expected);
  });
});
