/** Nalazi "citirano, a nema ga" i "u literaturi, a nije citirano" istim putem kao analiza dokumenta. */
import * as autori from '../../src/citations/author-year';
import * as kontekst from '../../src/citations/reference-context';

interface Nalazi { missing: string[]; uncited: string[] }

/** Podudaranje po autoru i godini; sklonidbu pokriva `croatianSurnameStems`, kao u `analyze-docx.ts`. */
export function lazniNalazi(tekst: string, literatura: string[], a: typeof autori = autori, k: typeof kontekst = kontekst): Nalazi {
  const tijelo = tekst.split('\n').map((text) => ({ text }));
  const refs = a.extractReferences([{ text: 'Literatura' }, ...literatura.map((text) => ({ text }))], 'hr').entries;
  const isti = (c: { author: string; year: string }, r: { author: string; year: string }) =>
    c.year === r.year && (c.author === r.author || a.croatianSurnameStems(c.author).includes(r.author.toLowerCase()));
  const procitani = a.extractCitations(tijelo, { puniDatumi: true }).filter((c) => !c.datum || refs.some((r) => isti(c, r)));
  const citati = k.contextualCitations(tijelo, refs, procitani);
  const oznaka = (x: { author: string; year: string }) => `${x.author} ${x.year}`;
  return {
    missing: [...new Set(citati.filter((c) => !refs.some((r) => isti(c, r))).map(oznaka))],
    uncited: refs.filter((r) => r.author && r.year && !citati.some((c) => isti(c, r))).map(oznaka),
  };
}
