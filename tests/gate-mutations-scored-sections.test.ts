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
    const mutant = await withMutants([{ relative: 'src/analysis/scored-sections.ts' }, {
      relative: 'src/analysis/section-terms.ts',
      mutate: (source) => once(source, 'return prefix === term ? end : null;', 'return end;'),
    }], (mod) => scoredSectionProblems(mod.detectScoredSections));
    expect(mutant).toEqual(['prefiks (profilna)']);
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
