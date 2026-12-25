// @vitest-environment node
/**
 * L10: brojke iz sazetka i novi izvori u zakljucku, mjereni nad izmisljenim radovima kroz cijeli put od .docx-a do
 * zapisa koji student vidi. Uz laznost i propuste ovdje su mjesto nalaza, ocjena i iskljucivanje.
 */
import { describe, expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { summaryFigures } from '../src/audits/summary-figures.ts';
import { sourceUse } from '../src/citations/source-use.ts';
import { coreDocFromParagraphs } from '../src/core/index.ts';
import { odlomci } from './fixtures/cjelina/rad';
import { superlinear } from './helpers/growth';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';
import * as sazetak from './fixtures/cjelina/sazetak';
import * as zakljucak from './fixtures/cjelina/zakljucak';

const NAJVISE_LAZNIH_NA_100 = 2;
const STYLES = '<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
  + [1, 2].map((n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/></w:style>`).join('') + '</w:styles>';
const PROFILI = { autor: 'fpzg-politologija-zavrsni', pravo: 'pravo-integrirani-diplomski', nepoznat: 'fpzg-politologija-zavrsni' } as const;
/** Granice postojecih citaca navoda: "&" uz drugog autora i vise brojeva u jednoj zagradi (drugi moze biti stranica). */
const POZNATI_PROPUSTI = ['zakljucak: ampersand -> ', 'zakljucak: brojevi u nizu -> '];
/** Isti broj vec javlja brojcana dosljednost, pa se ovdje namjerno ne ponavlja. */
const VEC_JAVLJENI = ['sazetak: N bez razmaka -> ', 'sazetak: strukturirani sazetak -> '];
type Rad = readonly string[] | zakljucak.RadZ;

function docx(retci: readonly string[]): File {
  const footnotes: string[] = [];
  const paragraphs: ParaSpec[] = [];
  const run = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
  retci.forEach((r, i) => {
    if (r.startsWith('[f] ')) return;
    const naslov = /^(#{1,2}) (.*)$/.exec(r);
    if (naslov) paragraphs.push({ text: naslov[2] as string, styleId: `Heading${(naslov[1] as string).length}` });
    else if (r.startsWith('| ')) paragraphs.push({ text: '', raw: `<w:tbl><w:tr><w:tc><w:p>${run(r.slice(2))}</w:p></w:tc></w:tr></w:tbl>` });
    else if (retci[i + 1]?.startsWith('[f] ')) {
      footnotes.push((retci[i + 1] as string).slice(4));
      paragraphs.push({ text: '', raw: `<w:p>${run(r)}<w:r><w:footnoteReference w:id="${footnotes.length}"/></w:r></w:p>` });
    } else paragraphs.push({ text: r });
  });
  return buildDocxFile({ stylesXml: STYLES, paragraphs, ...(footnotes.length ? { footnotes } : {}) } as never, 'izmisljen.docx');
}

async function analiza(r: Rad, settings = {}): Promise<any> {
  const { stil = 'autor', retci } = 'retci' in r ? r : { retci: r };
  const profile = { ...resolveProfile(PROFILI[stil]), ...(stil === 'nepoznat' ? { citationMode: 'custom' } : {}) };
  return analyzeFixture(docx(retci), { profileId: PROFILI[stil], profile, settings });
}

const PROVJERE = {
  sazetak: { id: 'structure.abstract.figures', off: { summaryFiguresCheck: false }, imena: /„([^”]+)” \(odlomak \d+\)/g },
  zakljucak: { id: 'citation.conclusion-new-source', off: { conclusionSourcesCheck: false }, imena: /(?:izvori?|,|\bi) ([^(),]+) \(odlomak \d+\)/g },
} as const;
type Ime = keyof typeof PROVJERE;

async function nalaz(ime: Ime, r: Rad): Promise<string[]> {
  const check = (await analiza(r)).checks.find((c: any) => c.id === PROVJERE[ime].id);
  return check ? [...String(check.issue.detail).matchAll(PROVJERE[ime].imena)].map((m) => m[1] as string).sort() : [];
}

async function izmjeri(citaj: (r: Rad) => Promise<string[]>, ispravni: readonly Rad[], pogresni: readonly (readonly [string, readonly string[], Rad])[]) {
  const lazni: string[] = [];
  const promaseni: string[] = [];
  // Analiza vecinu vremena ceka, pa se radovi citaju usporedno.
  const nalaziIspravnih = await Promise.all(ispravni.map(citaj));
  const nalaziPogresnih = await Promise.all(pogresni.map(([, , r]) => citaj(r)));
  ispravni.forEach((r, i) => {
    const n = nalaziIspravnih[i] as string[];
    if (n.length) lazni.push(`${('retci' in r ? r.retci : r).filter((x) => !/^(?:#|Ovaj odlomak|[\p{Lu}][\p{L} ]+, )/u.test(x)).slice(0, 5).join(' / ')} -> ${n.join(', ')}`);
  });
  pogresni.forEach(([opis, ocekivano], i) => {
    const n = nalaziPogresnih[i] as string[];
    if (n.join() !== [...ocekivano].sort().join()) promaseni.push(`${opis} -> ${n.join(', ')}`);
  });
  return { lazni, promaseni, lazniNa100: (lazni.length / ispravni.length) * 100 };
}

const SKUPOVI = [
  ['sazetak', 'prvi skup', sazetak.ISPRAVNI, sazetak.POGRESNI],
  ['zakljucak', 'prvi skup', zakljucak.ISPRAVNI, zakljucak.POGRESNI],
  ['sazetak', 'drugi skup', sazetak.DRUGI_ISPRAVNI, sazetak.DRUGI_POGRESNI],
  ['zakljucak', 'drugi skup', zakljucak.DRUGI_ISPRAVNI, zakljucak.DRUGI_POGRESNI],
  ['sazetak', 'treci skup', sazetak.TRECI_ISPRAVNI, sazetak.TRECI_POGRESNI],
  ['zakljucak', 'treci skup', zakljucak.TRECI_ISPRAVNI, zakljucak.TRECI_POGRESNI],
  ['sazetak', 'cetvrti skup', sazetak.CETVRTI_ISPRAVNI, sazetak.CETVRTI_POGRESNI],
  ['zakljucak', 'cetvrti skup', zakljucak.CETVRTI_ISPRAVNI, zakljucak.CETVRTI_POGRESNI],
] as const;

describe('sazetak i zakljucak: ogledni skup', () => {
  it('skupovi su dovoljno veliki i bez duplikata', () => {
    for (const [, , ispravni, pogresni] of SKUPOVI) {
      expect(ispravni.length).toBeGreaterThanOrEqual(40);
      expect(pogresni.length).toBeGreaterThanOrEqual(15);
      const svi = [...ispravni, ...pogresni.map(([, , r]) => r)].map((r) => JSON.stringify(r));
      expect(new Set(svi).size).toBe(svi.length);
    }
  });

  it.each(SKUPOVI)('%s, %s: bez laznog, propusti su samo poznati', async (ime, skup, ispravni, pogresni) => {
    const m = await izmjeri((r) => nalaz(ime, r), ispravni, pogresni);
    expect({ lazni: m.lazni, promaseni: m.promaseni.map((p) => `${ime}: ${p}`) }).toEqual({ lazni: [], promaseni: ime === 'zakljucak' ? (skup === 'cetvrti skup' ? POZNATI_PROPUSTI : []) : skup === 'treci skup' ? VEC_JAVLJENI : [] });
    expect(m.lazniNa100).toBeLessThanOrEqual(NAJVISE_LAZNIH_NA_100);
  }, 120_000);

  it('brojka koju sazetak ne ponavlja vec je nalaz brojcane dosljednosti', async () => {
    const radovi = sazetak.TRECI_POGRESNI.filter(([opis]) => VEC_JAVLJENI.includes(`sazetak: ${opis} -> `));
    expect(radovi).toHaveLength(VEC_JAVLJENI.length);
    for (const [, [oznaka], rad] of radovi) {
      const vrijednosti = (await analiza(rad)).details.numericConsistency.conflicts.flatMap((c: any) => c.occurrences.map((o: any) => o.value)).join(' ');
      expect(vrijednosti).toContain(parseInt(oznaka as string, 10).toString());
    }
  });

  it('negativna kontrola: mjera vidi provjeru koja javlja sve i provjeru koja suti', async () => {
    for (const [, , ispravni, pogresni] of SKUPOVI) {
      expect((await izmjeri(async () => ['x'], ispravni, pogresni)).lazniNa100).toBe(100);
      expect((await izmjeri(async () => [], ispravni, pogresni)).promaseni).toHaveLength(pogresni.length);
    }
  });
});

describe('sazetak i zakljucak: zapis koji student vidi', () => {
  const primjer = (ime: Ime): Rad => (ime === 'sazetak' ? sazetak.POGRESNI[0]![2] : zakljucak.POGRESNI[0]![2]);

  it.each(['sazetak', 'zakljucak'] as const)('%s: bez bodova, vodi na svoj odlomak, postavka ga iskljucuje, ocjena je ista', async (ime) => {
    const { id, off } = PROVJERE[ime];
    const on = await analiza(primjer(ime));
    const bez = await analiza(primjer(ime), off);
    const check = on.checks.find((c: any) => c.id === id);
    expect(check).toMatchObject({ status: 'informational', earned: 0, max: 0, scored: false });
    expect(check.issue.severity).toBe('info');
    expect(check.issue.paragraphs).toHaveLength(1);
    const mjesto = on.preview.paragraphs.find((p: any) => p.index === check.issue.paragraphs[0]).text;
    expect(mjesto).toContain(ime === 'sazetak' ? '120 ispitanika' : '(Horvat, 2021)');
    expect(check.issue.detail).toContain(`(odlomak ${check.issue.paragraphs[0]})`);
    expect(on.issues.filter((i: any) => i.title === check.issue.title)).toHaveLength(1);
    expect(bez.checks.some((c: any) => c.id === id)).toBe(false);
    expect([on.score, on.categories]).toEqual([bez.score, bez.categories]);
    expect(on.checks.filter((c: any) => c.id !== id)).toEqual(bez.checks);
  });

  it('tekst nalaza', async () => {
    const detail = async (ime: Ime, r: Rad) => (await analiza(r)).checks.find((c: any) => c.id === PROVJERE[ime].id).issue.detail;
    expect(await detail('sazetak', primjer('sazetak'))).toBe('U sažetku stoji „120 ispitanika” (odlomak 2), a te brojke nema u ostatku rada. Provjeri je li točna i treba li je navesti i u radu.');
    expect(await detail('zakljucak', primjer('zakljucak'))).toBe('U zaključku se prvi put navodi izvor Horvat 2021 (odlomak 9). Provjeri pripada li ranije u rad, jer zaključak obično sažima ono što je već izneseno.');
  });
});

describe('sazetak i zakljucak: trajanje', () => {
  const tijelo = 'Ovaj odlomak donosi izmišljen tekst koji popunjava poglavlje rada i dovoljno je dug da se ne može zamijeniti s naslovom.';

  it('raste linearno s velicinom rada, tablice i popisa literature', () => {
    const brojke = (n: number) => {
      const doc = coreDocFromParagraphs(odlomci(['# Sažetak', 'Sudjelovalo je 120 ispitanika, a 35,5 % čita. Visina je 2,5 m.', '# 1. Uvod', tijelo,
        ...Array.from({ length: n }, (_x, i) => (i % 2 ? `| ${1000 + 7 * i}` : `Broj je ${3000 + 11 * i}, a ${i} učenika bilo je ondje.`)), '# 2. Zaključak', tijelo]));
      const t = performance.now();
      summaryFigures(doc, [], []);
      return performance.now() - t;
    };
    const izvori = (n: number) => {
      const paragraphs = odlomci(['# 1. Uvod', ...Array.from({ length: n }, (_x, i) => `Prvi (Anić, 2019) i drugi (Babić, 2020) pišu o broju ${i}.`), '# 2. Zaključak', 'Treći (Horvat, 2021) dodaje.']);
      const doc = coreDocFromParagraphs(paragraphs);
      const refs = [['Anić', '2019'], ['Babić', '2020'], ['Horvat', '2021']].map(([author, year], i) => ({ text: `${author}, A. (${year}). Rad.`, author, year, p: n + 5 + i }));
      const citations = [...Array.from({ length: n }, (_x, i) => refs.slice(0, 2).map((r) => ({ author: r.author!, year: r.year!, p: i + 2 }))).flat(), { author: 'Horvat', year: '2021', p: n + 3 }];
      const t = performance.now();
      const use = sourceUse({ doc, body: paragraphs, paragraphs, refs, mode: 'author-year', citations, matches: (c, r) => c.author === r.author && c.year === r.year, footnotes: [], noteParagraphs: new Map() });
      const trajanje = performance.now() - t;
      expect(use?.sources).toEqual([{ id: '2', label: 'Horvat 2021' }]);
      return trajanje;
    };
    expect(superlinear(brojke, 2_000)).toBeNull();
    expect(superlinear(izvori, 2_000)).toBeNull();
  }, 120_000);

  it('raste linearno i na zlonamjernom sazetku i odlomku', () => {
    for (const o of ['1 ', '1.', '1,', '35 % ', 'sto ', 'dvadeset i ', '1 000 ', 'tisuću ', 'od 1 do ', '120 ispitanika ', 'a', ' ', 'str. 1-']) {
      const mjeri = (n: number) => {
        const doc = coreDocFromParagraphs(odlomci(['# Sažetak', 'Sudjelovalo je 120 ispitanika.', o.repeat(n), '# 1. Uvod', tijelo, tijelo, tijelo, tijelo, tijelo, o.repeat(n)]));
        const t = performance.now();
        summaryFigures(doc, [], []);
        return performance.now() - t;
      };
      expect(superlinear(mjeri, 4_000), o).toBeNull();
    }
  }, 120_000);
});
