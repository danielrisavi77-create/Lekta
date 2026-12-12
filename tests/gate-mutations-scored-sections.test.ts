// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { detectScoredSections } from '../src/analysis/scored-sections';
import { scoredSectionProblems } from './helpers/scored-section-problems';

async function problems(from: string, to: string) {
  const src = fileURLToPath(new URL('../src/analysis/scored-sections.ts', import.meta.url));
  const code = readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
  expect(code.split(from)).toHaveLength(2);
  const copy = code.replace(from, () => to).replace(/from '(\.{1,2}\/[^']+)'/g,
    (_, spec: string) => "from '" + pathToFileURL(resolve(dirname(src), spec)).href + "'");
  const dir = mkdtempSync(join(tmpdir(), 'lekta-scored-sections-'));
  try {
    const file = join(dir, 'mutant.ts');
    writeFileSync(file, copy);
    const mod = await import(/* @vite-ignore */ pathToFileURL(file).href);
    return scoredSectionProblems(mod.detectScoredSections);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('DAN-1616: mutacije bodovanja strukture', () => {
  it('čista kontrola', () => expect(scoredSectionProblems(detectScoredSections)).toEqual([]));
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
