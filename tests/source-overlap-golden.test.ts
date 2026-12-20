// @vitest-environment node
/**
 * Golden: biljezi ZATECENO ponasanje detektora preklapanja na realnim hrvatskim primjerima
 * (prije stop fraza i winnowinga). Vrijednosti su izmjerene na nepromijenjenom kodu.
 * Namjerne promjene kasnijih koraka dokumentirane su u komentarima uz pojedini slucaj.
 */
import { describe, it, expect } from 'vitest';
import { buildSourceOverlapReport } from '../src/analysis/source-overlap';

const IZVOR_KOPIJA =
  'Pametni gradovi koriste senzore i digitalne platforme kako bi nadzirali promet, potrošnju energije i kvalitetu zraka te na temelju prikupljenih podataka planirali ulaganja u komunalnu infrastrukturu.';

const IZVOR_FORMULE =
  'Cilj ovog rada je opisati organizaciju gradskih službi. U ovom radu na temelju provedenog istraživanja može se zaključiti da rezultati istraživanja pokazuju da su službe slabo povezane i da je potrebna bolja koordinacija između odjela.';

const sources = [
  { fileName: 'studija-gradovi.docx', paragraphs: [IZVOR_KOPIJA] },
  { fileName: 'izvjesce-sluzbe.docx', paragraphs: [IZVOR_FORMULE] },
];

// Zatecno ponasanje (prije stop fraza i winnowinga): svi osmograme, bez maskiranja.
const LEGACY = { ignoreStopPhrases: false, winnowWindow: 1 } as const;
const runLegacy = (text: string) => buildSourceOverlapReport([{ index: 7, text }], sources, LEGACY);
// Zadane postavke (stop fraze + winnowing).
const run = (text: string) => buildSourceOverlapReport([{ index: 7, text }], sources);

describe('golden: source-overlap (zatecno ponasanje)', () => {
  it('kopiran odlomak: flagiran, najbolji izvor je studija', () => {
    const r = runLegacy(IZVOR_KOPIJA);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ looksMarked: false, flagged: true });
    expect(r.findings[0].bestMatch?.sourceFileName).toBe('studija-gradovi.docx');
    expect(r.findings[0].bestMatch?.overlapCount).toBe(19); // 26 rijeci => 19 osmograma
    expect(r.flaggedCount).toBe(1);
  });

  // NAMJERNA PROMJENA (korak 2): zadano brojimo winnowing otiske, ne sve osmograme (19 -> 7).
  it('kopiran odlomak sa zadanim postavkama: i dalje flagiran, manje otisaka od osmograma', () => {
    const r = run(IZVOR_KOPIJA);
    expect(r.findings[0]).toMatchObject({ looksMarked: false, flagged: true });
    expect(r.findings[0].bestMatch?.sourceFileName).toBe('studija-gradovi.docx');
    expect(r.findings[0].bestMatch?.overlapCount).toBe(OTISAKA_KOPIJA);
    expect(r.findings[0].bestMatch?.sampleNgram.split(' ')).toHaveLength(8);
  });

  it('kopiran odlomak u navodnicima s referencom: nalaz postoji ali nije flagiran', () => {
    const r = run(`Autori navode: „${IZVOR_KOPIJA}” (Horvat i Kovač, 2021).`);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ looksMarked: true, flagged: false });
    expect(r.flaggedCount).toBe(0);
  });

  it('parafraza: nema nalaza', () => {
    const r = run(
      'Suvremeni urbani sustavi oslanjaju se na mrežu mjernih uređaja kojima se u stvarnom vremenu prate gužve u prometu, utrošak električne energije i čistoća zraka, a rezultati služe donošenju odluka o gradnji komunalnih objekata.',
    );
    expect(r.paragraphsScanned).toBe(1);
    expect(r.findings).toHaveLength(0);
  });

  it('nepovezan tekst: nema nalaza', () => {
    const r = run(
      'Jadransko more obilježava razvedena obala s više od tisuću otoka, hridi i grebena, a ljeti temperatura mora u plićacima često prelazi dvadeset i osam stupnjeva, što privlači brojne turiste iz srednje Europe.',
    );
    expect(r.paragraphsScanned).toBe(1);
    expect(r.findings).toHaveLength(0);
  });

  const FORMULE_TEKST =
    'Cilj ovog rada je analizirati cijene stanova u Splitu. U ovom radu na temelju provedenog istraživanja može se zaključiti da rezultati istraživanja pokazuju da potražnja nadmašuje ponudu u svim gradskim četvrtima.';

  it('odlomak koji dijeli s izvorom SAMO lanac formulaicnih fraza: bez stop fraza (zatecno) JEST flagiran', () => {
    const r = buildSourceOverlapReport([{ index: 7, text: FORMULE_TEKST }], sources, LEGACY);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ flagged: true });
    expect(r.findings[0].bestMatch?.sourceFileName).toBe('izvjesce-sluzbe.docx');
    expect(r.findings[0].bestMatch?.overlapCount).toBe(OCEKIVANO_FORMULE);
  });

  // NAMJERNA PROMJENA GOLDENA (korak 1): isti ulaz sa zadanim stop frazama vise nije nalaz.
  it('isti odlomak sa zadanim stop frazama: NIJE nalaz', () => {
    const r = run(FORMULE_TEKST);
    expect(r.findings).toHaveLength(0);
  });

  it('pojedinacna formulaicna fraza (kraca od n) sama ne stvara preklapanje', () => {
    const r = run(
      'Cilj ovog rada je ispitati utjecaj turizma na zaposlenost u priobalnim županijama tijekom posljednjeg desetljeća, uz poseban osvrt na sezonski rad mladih.',
    );
    expect(r.findings).toHaveLength(0);
  });
});
const OTISAKA_KOPIJA = 12; // 19 osmograma, prozor 2
const OCEKIVANO_FORMULE = 8; // lanac "u ovom radu ... pokazuju da" = 15 rijeci => 8 osmograma
