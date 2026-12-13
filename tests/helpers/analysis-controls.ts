import { footnoteRules } from '../../src/scoring/evaluate/footnote-format';
import type { Check } from '../../src/scoring/checks';
import { analyzeWith, deriveComposedPlan, type ComposedCase } from './conformance';
import { buildDocxFile, type DocSpec } from './docx-builder';

/** Isti profil i isti check.id na dva sintetička DOCX-a. Mijenja se samo ispitano svojstvo. */
interface Control {
  id: string;
  valid: DocSpec;
  invalid: DocSpec;
  max: number;
  earnedOnWarning: number;
  unchanged?: { id: string; max: number };
}

export function analysisControls(c: ComposedCase) {
  const { profile, assertions, compliantSpec: doc } = deriveComposedPlan(c);
  const controls: Control[] = [];

  // Kad glavni plan nema cilj ili ispituje samo opću strukturu, zadržavamo
  // prepoznatljiv bibliografski zapis i uklanjamo mu naslov i izdavača.
  // Potpunost zapisa je opća provjera, ne dokaz pravila pojedinog fakulteta.
  if (assertions.every(a => a.dim === 'struktura')) {
    const last = doc.paragraphs.at(-1)!;
    const refs = (...texts: string[]): DocSpec => ({
      ...doc, paragraphs: [...doc.paragraphs.slice(0, -1), ...texts.map(text => ({ ...last, text }))],
    });
    controls.push({
      id: 'reference.completeness', max: 5, earnedOnWarning: 4,
      valid: doc, invalid: refs('Prezime, I. (2020).'),
    });

    // Ove provjere postoje samo kad ih uključuje sastavljeni profil.
    if (profile.checkAlphabeticalRefs) {
      const sorted = ['Alfa', 'Beta', 'Gama'].map(author => last.text.replace('Prezime', author));
      controls.push({
        id: 'reference.alphabetical', max: 4, earnedOnWarning: 2,
        valid: refs(...sorted), invalid: refs(...[...sorted].reverse()),
        unchanged: { id: 'reference.completeness', max: 5 },
      });
    }

    if (profile.headingRules?.levels?.[1]?.bold) {
      const paragraphs = doc.paragraphs.map(p => p.styleId === 'Heading1'
        ? { ...p, text: p.text.toUpperCase(), bold: true } : p);
      const valid = { ...doc, paragraphs };
      const invalid = { ...doc, paragraphs: paragraphs.map(p =>
        p.styleId === 'Heading1' && p.text.startsWith('2. ') ? { ...p, bold: false } : p) };
      controls.push({
        id: 'structure.heading.format', max: 6, earnedOnWarning: 5, valid, invalid,
        unchanged: { id: 'structure.sections.basic', max: 6 },
      });
    }
  }

  // Glavni negativni primjer pravnog profila je bez fusnota. Ovdje ostaju i tekst
  // i obje automatske fusnote, ali je veličina veća od svih dopuštenih.
  const { sizes } = footnoteRules(profile);
  if (profile.legalFootnoteProfile && sizes.length) {
    const sizePt = Math.max(...sizes) + 5;
    const footnotes = doc.footnotes?.map(note => {
      if (typeof note === 'string' || !note.sizePt || !sizes.includes(note.sizePt)) {
        throw new Error(c.id + ': očekivana je fusnota propisane veličine');
      }
      return { ...note, sizePt };
    });
    if (!footnotes?.length) throw new Error(c.id + ': nedostaju fusnote');
    controls.push({
      id: 'footnote.format', max: 6, earnedOnWarning: 2, valid: doc, invalid: { ...doc, footnotes },
      unchanged: { id: 'footnote.present', max: 4 },
    });
  }
  return controls.map(control => ({ ...control, profile }));
}

export async function controlProblems(control: ReturnType<typeof analysisControls>[number]): Promise<string[]> {
  const { profile, valid, invalid, id, max, earnedOnWarning, unchanged } = control;
  const problems: string[] = [];
  for (const [label, spec] of [['ispravno', valid], ['odstupanje', invalid]] as const) {
    const result = await analyzeWith(profile, buildDocxFile(spec, label + '.docx'));
    const verify = (checkId: string, earned: number, maximum: number) => {
      const matches = result.checks.filter((c: Check) => c.id === checkId);
      const status = earned === maximum ? 'pass' : 'warn';
      const [check] = matches;
      if (matches.length !== 1 || !check.scored || check.status !== status || check.earned !== earned || check.max !== maximum) {
        const found = matches.map((c: Check) => `${c.status} ${c.earned}/${c.max}`).join(', ');
        problems.push(`${checkId} (${label}): ${found || 'nedostaje'} umjesto ${status} ${earned}/${maximum}`);
      }
    };
    verify(id, label === 'ispravno' ? max : earnedOnWarning, max);
    if (unchanged) verify(unchanged.id, unchanged.max, unchanged.max);
  }
  return problems;
}
