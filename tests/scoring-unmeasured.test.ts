// @vitest-environment node
/**
 * Ocjena ne smije davati bodove za ono sto nije izmjereno (2026-11-29).
 *
 * Tri zatecena kvara, svaki izmjeren na netaknutom kodu (base 2f5d0dbc):
 *
 * 1. Fusnote su se mjerile samo uz `legalFootnoteProfile`. 47 nepravnih slucajeva matrice s
 *    verificiranim pravilom za fusnote (font, velicina, prored, poravnanje) nije dobivalo nijednu
 *    provjeru, pa je fusnota u Comic Sans 14 pt prolazila bez traga. Unutar pravne grane je
 *    neocitana dimenzija bila prolaz (`!value || ...`), a nepostojece pravilo za prored izmisljalo
 *    se kao 1 (`footnoteSpacing||1`).
 * 2. `Citirano → literatura` (10/10), `Potpunost bibliografskih zapisa` (5/5) i `Datumi pristupa
 *    mreznim izvorima` (5/5) prolazili su s punim bodovima kad nije procitana nijedna citatnica,
 *    nijedan zapis ili nijedan URL. Na matrici: 141 od 141 autor-godina slucaja dobivao je 10/10
 *    bez ijedne citatnice, 41 od 41 profila koji traze datum pristupa dobivao je 5/5 bez ijednog URL-a.
 * 3. Dominantni font, velicina i prored nisu imali prag pokrivenosti: jedan oblikovan run medju
 *    neoblikovanim tekstom davao je 8/8 jer je "100 posto izmjerenog" bilo jedan run.
 */
import { describe, it, expect } from 'vitest';
import { buildDocxFile, type DocSpec, type ParaSpec, type FootnoteSpec } from './helpers/docx-builder.ts';
import { analyzeFixture } from '../src/analysis/golden-entry.ts';

async function analyze(spec: DocSpec, profileId: string) {
  return (await analyzeFixture(buildDocxFile(spec), { profileId })) as any;
}

function pick(result: any, title: string) {
  const all = (result.checks || []).filter((x: any) => x.title === title);
  expect(all.length, `provjera "${title}": ocekivana tocno jedna`).toBe(1);
  return all[0];
}

const BODY = 'Ovo je rečenica akademskog teksta koja nosi smislen sadržaj rada i dovoljno je duga. ';
const TNR = { font: 'Times New Roman', sizePt: 12, spacing15: true as const, jc: 'both' as const };
const para = (text: string, extra: Partial<ParaSpec> = TNR): ParaSpec => ({ text, ...extra });

/** Rad s uskladjenim tijelom; fusnote i literatura se zadaju po slucaju. */
function doc(footnotes?: (string | FootnoteSpec)[], refs: string[] = ['Prezime, I. (2020). Naslov knjige. Zagreb: Naklada.'], extraBody: ParaSpec[] = []): DocSpec {
  return {
    paragraphs: [
      para('Uvod', { styleId: 'Heading1' }),
      para(BODY.repeat(6)),
      ...extraBody,
      para('Zaključak', { styleId: 'Heading1' }),
      para(BODY.repeat(6)),
      ...(refs.length ? [para('Literatura', { styleId: 'Heading1' }), ...refs.map((r) => para(r))] : []),
    ],
    footnotes,
  };
}

const GOOD_FN: FootnoteSpec = { text: 'Bilješka uz tekst rada.', font: 'Times New Roman', sizePt: 10, spacingLine: 240, jc: 'both' };
const BAD_FN: FootnoteSpec = { text: 'Bilješka uz tekst rada.', font: 'Comic Sans MS', sizePt: 14, spacingLine: 480, jc: 'left' };

describe('kvar 1: fusnote se mjere za svaki profil s verificiranim pravilom', () => {
  // apuri-diplomski: nepravni profil, verificirano TNR 10 pt, prored 1.5 nije pravilo fusnota nego tijela.
  const NON_LEGAL = 'apuri-diplomski';
  const LEGAL = 'pravo-integrirani-diplomski';

  it('nepravni profil: krivo oblikovane fusnote obaraju provjeru', async () => {
    const c = pick(await analyze(doc([BAD_FN, BAD_FN]), NON_LEGAL), 'Oblikovanje fusnota');
    expect(c.status).toBe('warn');
    expect(c.max).toBeGreaterThan(0);
    expect(c.earned).toBeLessThan(c.max);
    expect(c.issue?.detail ?? '').toContain('10 pt');
    expect(c.issue?.detail ?? '').not.toContain('Times New Roman 10, prored 1, razmak');
  });

  it('nepravni profil: uskladjene fusnote prolaze, a rad bez fusnota je nemjerljiv', async () => {
    const ok = pick(await analyze(doc([GOOD_FN, GOOD_FN]), NON_LEGAL), 'Oblikovanje fusnota');
    expect(ok.status).toBe('pass');
    expect(ok.earned).toBe(ok.max);
    expect(ok.max).toBeGreaterThan(0);
    const none = pick(await analyze(doc(undefined), NON_LEGAL), 'Oblikovanje fusnota');
    expect(none.status).toBe('unmeasurable');
    expect(none.max).toBe(0);
    expect(none.detail).toContain('Nije moguće utvrditi');
  });

  it('pravni profil: neocitan prored fusnota izlazi iz nazivnika, ne daje bodove', async () => {
    // Fusnota bez w:spacing: prored nije zapisan nigdje u lancu, pa ga nije moguce izmjeriti.
    const noSpacing: FootnoteSpec = { text: 'Usp. čl. 3. Zakona o radu.', font: 'Times New Roman', sizePt: 10, jc: 'both' };
    const c = pick(await analyze(doc([noSpacing, noSpacing]), LEGAL), 'Oblikovanje fusnota');
    expect(c.status).toBe('pass');
    expect(c.max).toBe(4.5);
    expect(c.earned).toBe(4.5);
    expect(c.detail).toContain('nije izmjereno: prored');
    // Susjed: sve cetiri dimenzije zapisane i uskladjene i dalje daju punih 6/6.
    const full = pick(await analyze(doc([GOOD_FN, GOOD_FN]), LEGAL), 'Oblikovanje fusnota');
    expect([full.status, full.earned, full.max]).toEqual(['pass', 6, 6]);
    // Susjed: sve cetiri zapisane i krive i dalje daju 2/6.
    const bad = pick(await analyze(doc([BAD_FN, BAD_FN]), LEGAL), 'Oblikovanje fusnota');
    expect([bad.status, bad.earned, bad.max]).toEqual(['warn', 2, 6]);
  });
});

describe('kvar 2: citati i literatura bez ijednog procitanog elementa su nemjerljivi', () => {
  const AY_ACCESS = 'agr-diplomski'; // autor-godina, trazi datum pristupa
  const AY_NO_ACCESS = 'bak-diplomski'; // autor-godina, ne trazi datum pristupa

  it('bez ijedne citatnice podudaranje s literaturom nije prolaz', async () => {
    const r = await analyze(doc(undefined), AY_ACCESS);
    const c = pick(r, 'Citirano → literatura');
    expect(c.status).toBe('unmeasurable');
    expect(c.max).toBe(0);
  });

  it('bez popisa literature potpunost i pokrivenost literature nisu prolaz', async () => {
    const r = await analyze(doc(undefined, []), AY_ACCESS);
    expect(pick(r, 'Potpunost bibliografskih zapisa').status).toBe('unmeasurable');
    expect(pick(r, 'Literatura → citirano').status).toBe('unmeasurable');
    expect(pick(r, 'Datumi pristupa mrežnim izvorima').status).toBe('unmeasurable');
  });

  it('bez ijednog URL-a datum pristupa nije izmjeren; profil koji ga ne trazi ga ne boduje', async () => {
    const need = pick(await analyze(doc(undefined), AY_ACCESS), 'Datumi pristupa mrežnim izvorima');
    expect([need.status, need.max]).toEqual(['unmeasurable', 0]);
    const free = pick(await analyze(doc(undefined), AY_NO_ACCESS), 'Datumi pristupa mrežnim izvorima');
    expect([free.status, free.max]).toEqual(['informational', 0]);
  });

  it('susjedi: izmjereni slucajevi zadrzavaju bodove', async () => {
    const cited = doc(undefined, ['Prezime, I. (2020). Naslov knjige. Zagreb: Naklada.', 'Drugić, A. (2019). Mrežni izvor. https://primjer.hr/izvor (pristupljeno 1. 3. 2024.)'],
      [para('Kako navodi Prezime (2020), ovo vrijedi, a potvrđuje i Drugić (2019). ' + BODY)]);
    const r = await analyze(cited, AY_ACCESS);
    expect(pick(r, 'Citirano → literatura')).toMatchObject({ status: 'pass', earned: 10, max: 10 });
    expect(pick(r, 'Literatura → citirano')).toMatchObject({ status: 'pass', earned: 7, max: 7 });
    expect(pick(r, 'Potpunost bibliografskih zapisa').max).toBe(5);
    expect(pick(r, 'Datumi pristupa mrežnim izvorima')).toMatchObject({ status: 'pass', earned: 5, max: 5 });
    const missing = doc(undefined, ['Prezime, I. (2020). Naslov knjige. Zagreb: Naklada.'], [para('Kako navodi Nepostojić (2011), ovo vrijedi. ' + BODY)]);
    expect(pick(await analyze(missing, AY_ACCESS), 'Citirano → literatura').status).toBe('fail');
  });
});

describe('kvar 3: dominantna vrijednost mora pokriti dovoljno teksta', () => {
  const PROFILE = 'fpzg-politologija-diplomski';
  /** Bez docDefaults: neoblikovan run nema ni font ni velicinu, pa ostaje neizmjeren. */
  const NO_STYLES =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"></w:styles>';
  const bare = (n: number): ParaSpec[] => Array.from({ length: n }, () => ({ text: BODY.repeat(4) }));

  it('jedan oblikovan odlomak medju neoblikovanima ne dokazuje font, velicinu ni prored', async () => {
    const r = await analyze({ paragraphs: [para('Kratko.'), ...bare(6)], stylesXml: NO_STYLES }, PROFILE);
    for (const title of ['Dominantni font', 'Veličina osnovnog teksta', 'Prored osnovnog teksta']) {
      const c = pick(r, title);
      expect(c.status, title).toBe('unmeasurable');
      expect(c.detail, title).toMatch(/pokriva|zapisan/);
    }
  });

  it('uskladjena vrijednost bez vecine teksta nije prolaz, a kriva dominanta i dalje pada', async () => {
    const mixed = (main: string) => ({
      paragraphs: [
        para(BODY.repeat(4), { ...TNR, font: main }),
        para(BODY.repeat(3), { ...TNR, font: 'Arial' }),
        para(BODY.repeat(3), { ...TNR, font: 'Calibri' }),
      ],
    });
    const c = pick(await analyze(mixed('Times New Roman'), PROFILE), 'Dominantni font');
    expect(c.status).toBe('unmeasurable');
    expect(c.detail).toContain('40%');
    const bad = pick(await analyze(mixed('Comic Sans MS'), PROFILE), 'Dominantni font');
    expect(bad.status).toBe('fail');
    // Susjed: uskladjena vecina uz potpunu pokrivenost i dalje prolazi punim bodovima.
    const ok = pick(await analyze({ paragraphs: [para(BODY.repeat(6)), para(BODY, { ...TNR, font: 'Arial' })] }, PROFILE), 'Dominantni font');
    expect([ok.status, ok.earned, ok.max]).toEqual(['pass', 8, 8]);
  });
});
