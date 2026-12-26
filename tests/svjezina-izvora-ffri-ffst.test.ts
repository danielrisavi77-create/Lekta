// @vitest-environment node
/**
 * Svježina izvora 2026-12-25: FFRI (Upute kulturalnih studija iz veljače 2026., Pravilnici 2026.) i
 * FFST (predložak koji sam kaže da oblikovanje nije propisano). Mjeri se složeni profil, isti koji
 * čita aplikacija, a ne sirovi `rules`. Tekst radova je izmišljen.
 */
import { describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { findVerifiedProfile } from '../src/profiles/profile-registry';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';

const RECENICA = 'Ovo je izmišljena rečenica o izmišljenom postupku i njegovu ishodu. '.repeat(6);
type Oblik = { font?: string; pt?: number; line?: number; jc?: ParaSpec['jc']; margina?: number; broj?: boolean };

function slozi(id: string) {
  const definition = findVerifiedProfile(id);
  if (!definition) throw new Error(`Nema profila ${id}`);
  const workType = definition.workTypes[0];
  return {
    ...composeAnalysisProfile({ definition, unitId: definition.unitId, workType, citationStyle: 'custom' }),
    definitionId: id,
    selection: { workType },
  } as Record<string, any>;
}

async function analiza(id: string, o: Oblik = {}) {
  const p = (text: string): ParaSpec => ({ text, font: o.font ?? 'Times New Roman', sizePt: o.pt ?? 12, jc: o.jc ?? 'both', spacingLine: o.line ?? 360 });
  const h = (text: string): ParaSpec => ({ text, font: o.font ?? 'Times New Roman', sizePt: 14, bold: true, styleId: 'Heading1' });
  const m = o.margina ?? 2.5;
  return analyzeFixture(buildDocxFile({
    paragraphs: [
      h('1. UVOD'), ...Array(12).fill(p(RECENICA)), h('2. ZAKLJUČAK'), p(RECENICA), h('LITERATURA'),
      ...Array.from({ length: 10 }, (_, i) => p(`Prezime${'abcdefghij'[i]}, I. (20${10 + i}). Izmišljena knjiga. Naklada.`)),
    ],
    marginsCm: { top: m, right: m, bottom: m, left: m },
    ...(o.broj === false ? {} : { footer: { page: true, align: 'right' as const } }),
  }, 'izmisljeno.docx'), { profileId: id, profile: slozi(id) }) as Promise<any>;
}
const provjera = (r: any, id: string) => r.checks.find((c: any) => c.id === id);
const nebodovano = (r: any, id: string) => expect(provjera(r, id)?.max ?? 0, id).toBe(0);
const gubi = (r: any, id: string) => expect(provjera(r, id).earned, id).toBeLessThan(provjera(r, id).max);
const punBod = (r: any, id: string) => {
  expect(provjera(r, id)?.max, id).toBeGreaterThan(0);
  expect(provjera(r, id).earned, id).toBe(provjera(r, id).max);
};

const TIJELO = ['format.font.dominant', 'format.size.body', 'format.spacing.body', 'format.justify.body', 'page.margins'];

describe('FFRI kulturalne studije, Upute iz veljače 2026.', () => {
  const id = 'ffri-kulturalni-diplomski';

  it('rad s 10 izvora ne gubi bodove: uvjet od 40 referenci više ne postoji', async () => {
    nebodovano(await analiza(id), 'reference.min-count');
    expect(slozi(id).minReferences ?? null).toBeNull();
  });

  it('oblikovanje iz novih Uputa i dalje se boduje', async () => {
    const r = await analiza(id);
    for (const c of TIJELO) punBod(r, c);
    const krivo = await analiza(id, { font: 'Arial', pt: 10, line: 240, jc: 'left', margina: 4 });
    for (const c of TIJELO) gubi(krivo, c);
  });
});

describe('FFRI, dva važeća dokumenta koja si proturječe ne boduju se', () => {
  it.each([12, 14])('kroatistika: tijelo od %i pt ne gubi bodove (Pravilnik 12, Upute odsjeka 14)', async (pt) => {
    const r = await analiza('ffri-kroatistika-zavrsni', { pt });
    nebodovano(r, 'format.size.body');
    for (const c of ['format.font.dominant', 'format.spacing.body', 'page.margins']) punBod(r, c);
  });

  it.each(['ffri-germanistika-zavrsni', 'ffri-germanistika-diplomski'])('%s: margine 2,5 cm iz Pravilnika ne gube bodove', async (id) => {
    const r = await analiza(id);
    nebodovano(r, 'page.margins');
    punBod(r, 'format.size.body');
    gubi(await analiza(id, { pt: 10 }), 'format.size.body');
  });

  it('povijest umjetnosti: 50 do 100 stranica iz starih Uputa više nije bodovani opseg', () => {
    const p = slozi('ffri-povum-diplomski');
    expect([p.pageMin ?? null, p.pageMax ?? null]).toEqual([null, null]);
  });
});

describe.each(['ffst-zavrsni', 'ffst-diplomski'])('FFST, predložak je preporuka: %s', (id) => {
  it('drukčije oblikovan rad ne gubi bodove, jer oblikovanje nije propisano', async () => {
    const poPredlosku = await analiza(id);
    const drukcije = await analiza(id, { font: 'Arial', pt: 11, line: 276, jc: 'left', margina: 3, broj: false });
    for (const c of [...TIJELO, 'page.numbers.present']) nebodovano(drukcije, c);
    expect(drukcije.score).toBe(poPredlosku.score);
  });

  it('dijelovi rada iz Pravilnika i dalje se boduju', async () => {
    expect(provjera(await analiza(id), 'structure.sections.profile').max).toBeGreaterThan(0);
  });
});
