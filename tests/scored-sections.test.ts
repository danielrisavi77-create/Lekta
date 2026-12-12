// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { detectScoredSections } from '../src/analysis/scored-sections';
import { allConformanceCases, buildComposedProfile } from './helpers/conformance';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';

const profileId = 'fpzg-politologija-zavrsni';
const heading = (text: string): ParaSpec => ({ text, styleId: 'Heading1' });
const labels = ['Uvod', 'Zaključak', 'Literatura', 'Sažetak', 'Ključne riječi'];

// Sadrzaj je sestim dijelom profila. Sam naslov vrijedi za naziv tog dijela,
// ali redci ispod njega nisu pet preostalih naslova. Ocjena polja je zasebna.
async function scores(paragraphs: ParaSpec[]) {
  const profile = buildComposedProfile({ id: profileId, profileId, workType: 'final' });
  const result = await analyzeDocx(
    buildDocxFile({ paragraphs: [heading('Sadržaj'), ...paragraphs] }),
    profile, { profileId, workType: 'final', language: 'hr', citationStyle: 'fpzg', strictness: 'standard', methodology: 'auto', selectionIds: {} },
    () => {}, { skipFinalDelay: true }
  );
  const check = (id: string) => {
    const matches = result.checks.filter((c: { id: string }) => c.id === id);
    expect(matches).toHaveLength(1);
    const [{ earned, max, status }] = matches;
    return [earned, max, status];
  };
  return [check('structure.sections.basic'), check('structure.sections.profile')];
}

const absent = [[1, 6, 'warn'], [2, 7, 'warn']];
const present = [[6, 6, 'pass'], [7, 7, 'pass']];
const styled = labels.map((text, i) => ({ text, styleId: 'TOC' + (i + 1) }));

describe('DAN-1616: poglavlja u dokumentu i njihove stavke u sadržaju', () => {
  it('provjerava izostanak na čistoj kontroli i kada naslovi postoje samo pod stilom TOC', async () => {
    expect(await scores([{ text: 'Tijelo rada.' }])).toEqual(absent);
    expect(await scores(styled)).toEqual(absent);
  });

  it('ručni sadržaj s Wordovim tabulatorom, vodilicama i brojem stranice nije naslov', async () => {
    const entries = labels.map((text, i) => ({
      text: '',
      raw: '<w:p><w:r><w:t>' + text + '</w:t>' + (i % 2 ? '<w:tab/>' : '<w:t>......</w:t>') + '<w:t>' + (i + 3) + '</w:t></w:r></w:p>',
    }));
    expect(await scores(entries)).toEqual(absent);
    expect(await scores([...entries, heading('1. Uvod')])).toEqual([[2, 6, 'warn'], [3, 7, 'warn']]);
  });

  it('ignorira rezultat zatvorenog TOC polja bez brojeva i stilova, i kad polje obuhvaća odlomke', async () => {
    const field = (type: string) => '<w:r><w:fldChar w:fldCharType="' + type + '"/></w:r>';
    const begin = (name: string) => field('begin') + '<w:r><w:instrText> ' + name + ' </w:instrText></w:r>' + field('separate');
    const end = field('end');
    const raw = (xml: string): ParaSpec => ({ text: '', raw: '<w:p>' + xml + '</w:p>' });
    const text = (value: string) => '<w:r><w:t>' + value + '</w:t></w:r>';
    // Ugnijezdena poveznica nije kraj vanjskog polja.
    const contents = [
      raw(begin('TOC') + text('Uvod')),
      raw(begin('HYPERLINK') + text('Zaključak') + end),
      raw(text('Literatura') + end),
      raw('<w:fldSimple w:instr=" TOC ">' + text('Sažetak') + '</w:fldSimple>'),
    ];
    expect(await scores(contents)).toEqual(absent);
    expect(await scores([
      raw(begin('TOC') + text('Literatura')), raw(end + text('Zaključak')),
      raw(begin('HYPERLINK') + text('Uvod') + end),
    ])).toEqual([[4, 6, 'warn'], [4, 7, 'warn']]);
  });

  it('sadržaj s razmacima, trotočkom i rimskim brojem nije dokaz poglavlja', async () => {
    expect(await scores(['Uvod 3', 'Zaključak 4', 'Literatura…6', 'Sažetak .... iv'].map(text => ({ text })))).toEqual(absent);
  });

  it('ne priznaje dio riječi ili obične rečenice s nazivom poglavlja na početku', async () => {
    expect(await scores([
      heading('Uvodnik'), { text: 'Zaključak nije naveden.' }, { text: 'Literatura nije priložena.' },
      { text: 'Sažetak nedostaje.' }, { text: 'Ključne riječi neće biti objavljene.' },
    ])).toEqual(absent);
  });

  it('provjerava sve nazive iz primijenjenih profila za pet vrsta rada', () => {
    const tested = new Set<string>();
    const failures: string[] = [];
    for (const c of allConformanceCases()) {
      if (!['final', 'graduate', 'seminar', 'doctoral', 'specialist'].includes(c.workType)) continue;
      const profile = buildComposedProfile(c);
      for (const requirement of profile.requiredSections ?? []) {
        for (const term of requirement.terms ?? []) {
          tested.add(c.workType);
          const title = { index: 1, text: '1.2. ' + term };
          const probes = [
            { ...title, headingLevel: 1 },
            { ...title, styleId: 'TOC1' },
            { ...title, text: title.text + '......4' },
          ];
          const outcomes = probes.map(p => detectScoredSections([p], profile.documentLanguage,
            [{ label: requirement.label, terms: [term] }]).required[0].found);
          if (outcomes[0] !== true || outcomes[1] !== false || outcomes[2] !== false) failures.push(c.id + ': ' + term + ' (' + outcomes + ')');
        }
      }
    }
    expect(tested.size).toBe(5);
    expect(failures).toEqual([]);
  });

  it('zadržava prava poglavlja poslije sadržaja, numeraciju, oznaku uz tekst i naslov bez stila', async () => {
    expect(await scores([
      ...styled, heading('1. UVOD'), heading('2.1. Zaključak'), { text: 'Popis literature' },
      { text: 'Sažetak: ' + 'Primjer teksta. '.repeat(9) }, { text: 'Ključne riječi: pravo, politika, društvo.' },
    ])).toEqual(present);
  });
});
