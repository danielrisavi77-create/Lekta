import { describe, it, expect } from 'vitest';
import {
  paramsForCheck,
  buildRepairableItems,
  universalRepairableItems,
  requiredSectionsRepairableItem,
  pickTargetItem,
  paragraphSpacingRepairableItem,
  footnoteSpacingRepairableItem,
  pageNumberAlignmentRepairableItem,
  introSectionItem,
  pageNumberInsertItem,
  sectionSurgeryRepairableItem,
  crossFileSubmissionRepairableItem,
  elementCaptionRepairableItem,
  asRecommendation,
  tableFigureRescueRepairableItem,
  type AnalyzedCheck,
} from './repair-items';
import { renderRepairOutcomeSummary, renderTableFigureRescueControls, skippedActionNotes, splitSkippedByReason, classifyRepairReport } from './repair-panel';
import { tableFigureRescueFixer, type TableFigureRescueParams } from '../repair/table-figure-rescue-fixer';
import { anchorFingerprintForXml } from '../analysis/element-structure';
import { detectIntegrityFailure } from '../repair/apply-fixers';
import type { RuleEntry } from '../profiles/profile-schema';
import type { Issue } from '../scoring/checks';

// Profil s ciljanim vrijednostima (kao currentProfile().p).
const PROFILE = {
  margins: { top: 2.5, right: 2.5, bottom: 2.5, left: 3 },
  font: ['Times New Roman', 'Arial'],
  size: [12, 11],
  spacing: 1.5,
  justify: true,
  paperSizes: ['A4'],
};

function entry(over: Partial<RuleEntry>): RuleEntry {
  return { ruleId: 'r', checkId: 'margins', value: null, status: 'verified', autoFixable: true, fixerId: 'margins-fixer', ...over };
}

const FAIL = (title: string): AnalyzedCheck => ({ title, status: 'fail', max: 6 });
const PASS = (title: string): AnalyzedCheck => ({ title, status: 'pass', max: 6 });

describe('paramsForCheck (params dolaze IZ PROFILA)', () => {
  it('margins iz profila, ne hardkodirano', () => {
    expect(paramsForCheck('margins', PROFILE)).toEqual({ top: 2.5, right: 2.5, bottom: 2.5, left: 3 });
    // drugaciji profil -> drugaciji params (dokaz da nije fiksna vrijednost)
    expect(paramsForCheck('margins', { margins: { top: 2, right: 2, bottom: 2, left: 2 } })).toEqual({
      top: 2, right: 2, bottom: 2, left: 2,
    });
  });
  it('font i font-size: prva dopustena vrijednost je cilj, a cijeli popis putuje uz nju (fixer ne dira clana popisa)', () => {
    expect(paramsForCheck('font', PROFILE)).toEqual({ fontName: 'Times New Roman', fontNameAllowed: ['Times New Roman', 'Arial'] });
    expect(paramsForCheck('font-size', PROFILE)).toEqual({ fontSizePt: 12, fontSizeAllowedPt: [12, 11] });
  });
  it('line-spacing iz profila', () => {
    expect(paramsForCheck('line-spacing', PROFILE)).toEqual({ multiplier: 1.5 });
    expect(paramsForCheck('line-spacing', { spacing: 2 })).toEqual({ multiplier: 2 });
  });
  it('justify -> both kad profil trazi poravnanje, left kad izrijekom ne, null kad ne propisuje', () => {
    expect(paramsForCheck('justify', PROFILE)).toEqual({ val: 'both' });
    expect(paramsForCheck('justify', { justify: false })).toEqual({ val: 'left' });
    // undefined = profil ne propisuje poravnanje -> ne nudi popravak (inace bi u
    // "uskladi sve" lijevo poravnao ispravan rad).
    expect(paramsForCheck('justify', {})).toBeNull();
  });
  it('paper-size iz imena u profilu (A4 -> 21x29.7)', () => {
    expect(paramsForCheck('paper-size', PROFILE)).toEqual({ w: 21, h: 29.7 });
    expect(paramsForCheck('paper-size', { requireA4: true })).toEqual({ w: 21, h: 29.7 });
    expect(paramsForCheck('paper-size', { paperSizes: ['A3'] })).toEqual({ w: 29.7, h: 42 });
  });
  it('null kad profil nema ciljanu vrijednost', () => {
    expect(paramsForCheck('margins', {})).toBeNull();
    expect(paramsForCheck('font', {})).toBeNull();
    expect(paramsForCheck('paper-size', {})).toBeNull();
  });
});

describe('buildRepairableItems (Opcija A: samo prekrseno)', () => {
  it('prazno kad nijedno pravilo nije autoFixable', () => {
    const entries = [entry({ autoFixable: false })];
    expect(buildRepairableItems([FAIL('Margine dokumenta')], PROFILE, entries)).toEqual([]);
  });

  it('ukljuci prekrseno autoFixable+verified pravilo, params iz profila', () => {
    const items = buildRepairableItems([FAIL('Margine dokumenta')], PROFILE, [entry({ ruleId: 'margine', label: 'Margine' })]);
    expect(items).toEqual([
      { ruleId: 'margine', fixerId: 'margins-fixer', label: 'Margine', params: { top: 2.5, right: 2.5, bottom: 2.5, left: 3 }, violated: true, authority: 'faculty-rule', matchKeys: ['Margine dokumenta'] },
    ]);
  });

  it('NE nudi popravak kad dimenzija NIJE prekrsena (check je pass)', () => {
    const items = buildRepairableItems([PASS('Margine dokumenta')], PROFILE, [entry({})]);
    expect(items).toEqual([]);
  });

  it('NE nudi popravak za autoFixable pravilo koje nije status:verified', () => {
    const items = buildRepairableItems([FAIL('Margine dokumenta')], PROFILE, [entry({ status: 'draft' })]);
    expect(items).toEqual([]);
  });

  it('poravnanje (justify) je pokriveno preko postojeceg checka', () => {
    const items = buildRepairableItems(
      [FAIL('Poravnanje osnovnog teksta')],
      PROFILE,
      [entry({ ruleId: 'jc', checkId: 'justify', fixerId: 'alignment-fixer', label: 'Poravnanje' })],
    );
    expect(items).toEqual([{ ruleId: 'jc', fixerId: 'alignment-fixer', label: 'Poravnanje', params: { val: 'both' }, violated: true, authority: 'faculty-rule', matchKeys: ['Poravnanje osnovnog teksta'] }]);
  });

  it('paper-size prepoznaje dinamican naslov ("Format stranice (A4/A3)")', () => {
    const items = buildRepairableItems(
      [{ title: 'Format stranice (A4/A3)', status: 'warn', max: 3 }],
      PROFILE,
      [entry({ ruleId: 'ps', checkId: 'paper-size', fixerId: 'paper-size-fixer', label: 'Format' })],
    );
    expect(items).toEqual([{ ruleId: 'ps', fixerId: 'paper-size-fixer', label: 'Format', params: { w: 21, h: 29.7 }, violated: true, authority: 'faculty-rule', matchKeys: ['Format stranice (A4/A3)'] }]);
  });

  it('includeNonViolated (Feature B): vraca i neprekrsene s violated:false', () => {
    const items = buildRepairableItems(
      [PASS('Margine dokumenta'), FAIL('Dominantni font')],
      PROFILE,
      [
        entry({ ruleId: 'margine', label: 'Margine' }),
        entry({ ruleId: 'font', checkId: 'font', fixerId: 'font-fixer', label: 'Font' }),
      ],
      { includeNonViolated: true },
    );
    expect(items).toEqual([
      { ruleId: 'margine', fixerId: 'margins-fixer', label: 'Margine', params: { top: 2.5, right: 2.5, bottom: 2.5, left: 3 }, violated: false, authority: 'faculty-rule', matchKeys: ['Margine dokumenta'] },
      { ruleId: 'font', fixerId: 'font-fixer', label: 'Font', params: { fontName: 'Times New Roman', fontNameAllowed: ['Times New Roman', 'Arial'] }, violated: true, authority: 'faculty-rule', matchKeys: ['Dominantni font'] },
    ]);
  });

  it('bez includeNonViolated neprekrsene i dalje ispadaju (teaser ostaje Opcija A)', () => {
    const items = buildRepairableItems([PASS('Margine dokumenta')], PROFILE, [entry({})]);
    expect(items).toEqual([]);
  });
});

/**
 * Nalaz kakav zapise `issue()` u `src/scoring/evaluate/structure.ts`, PRIJE nego ga `makeCheck`
 * dotakne. Do 2026-08-29 je ovo bio JEDINI oblik koji je test provjeravao, pa je test prolazio
 * dok je produkcija bila mrtva: provjera "Prazni odlomci" je nebodovana (0/0), a `makeCheck` pri
 * `max === 0` naslov nalaza prepisuje u `Informativno: ...`. Usporedba po golom naslovu zato u
 * zivom toku nije pogadjala nikad, i `empty-paragraph-fixer` je bio ponudjen NULA puta na 116
 * stvarnih dokumenata. Ostaje kao ulaz, ali vise nije jedini.
 */
const EMPTY_PARAGRAPHS_ISSUE: Issue = {
  severity: 'info',
  category: 'elements',
  title: 'Dokument sadrži mnogo praznih odlomaka',
  detail: 'Za razmake koristi postavke odlomka umjesto višestrukog pritiskanja tipke Enter.',
  where: '',
};

/** Isti nalaz NAKON `makeCheck`, dakle oblik koji stavka doista dobije iz analize. */
const EMPTY_PARAGRAPHS_ISSUE_AS_DELIVERED: Issue = {
  ...EMPTY_PARAGRAPHS_ISSUE,
  title: `Informativno: ${EMPTY_PARAGRAPHS_ISSUE.title}`,
};

/**
 * Kljuc korelacije je SAMO naslov provjere.
 *
 * Nalaz nosi oba naslova (`[issue.title, check.title]`), pa `pickTargetItem` zatvara korelaciju i
 * bez naslova nalaza. Naslove nalaza `stableCheckId` ne prepoznaje, pa bi zavrsili u
 * `unmappedMatchKeys`: izmjereno 2026-08-30, dva takva kljuca na 14 od 54 rada, bez ikakve koristi.
 */
const EMPTY_PARAGRAPHS_MATCH_KEYS = ['Prazni odlomci'];

describe('universalRepairableItems (higijena dokumenta, bez ruleEntry gate-a)', () => {
  it('violated:true kad issues sadrzi goli "Prazni odlomci" nalaz', () => {
    const items = universalRepairableItems([EMPTY_PARAGRAPHS_ISSUE]);
    expect(items).toEqual([
      { ruleId: 'empty-paragraphs-universal', fixerId: 'empty-paragraph-fixer', label: 'Prazni odlomci', params: {}, violated: true, matchKeys: EMPTY_PARAGRAPHS_MATCH_KEYS },
    ]);
  });

  /**
   * KLJUCNA tvrdnja: nalaz kakav analiza DOISTA isporuci, s prefiksom koji dodaje `makeCheck`.
   * Bez nje je cijeli opis iznad prolazio na ulazu koji u proizvodu ne postoji.
   */
  it('violated:true i za isporuceni oblik s "Informativno: " prefiksom', () => {
    const items = universalRepairableItems([EMPTY_PARAGRAPHS_ISSUE_AS_DELIVERED]);
    expect(items[0].violated).toBe(true);
  });


  /**
   * Korelacija mora prezivjeti suzavanje kljuceva: nalaz nosi i naslov nalaza i naslov provjere,
   * pa `pickTargetItem` pogadja stavku preko naslova PROVJERE. Bez ove tvrdnje bi suzavanje
   * matchKeys tiho slomilo klik "Otvori mogucnost popravka" na kartici tog nalaza.
   */
  it('nalaz i dalje pogadja stavku preko naslova provjere', () => {
    const items = universalRepairableItems([EMPTY_PARAGRAPHS_ISSUE_AS_DELIVERED]);
    const findingKeys = [EMPTY_PARAGRAPHS_ISSUE_AS_DELIVERED.title, 'Prazni odlomci'];
    expect(pickTargetItem(findingKeys, items)?.fixerId).toBe('empty-paragraph-fixer');
  });

  it('violated:false kad issues nema taj nalaz (prazan niz)', () => {
    const items = universalRepairableItems([]);
    expect(items).toEqual([
      { ruleId: 'empty-paragraphs-universal', fixerId: 'empty-paragraph-fixer', label: 'Prazni odlomci', params: {}, violated: false, matchKeys: EMPTY_PARAGRAPHS_MATCH_KEYS },
    ]);
  });

  /**
   * Skidanje prefiksa NE SMIJE postati "podudaraj bilo sto sto zavrsava tim tekstom": prefiks je
   * zatvoren popis iz `makeCheck`, a ne proizvoljan prolog.
   */
  it('violated:false kad je prefiks izmisljen, ne onaj koji makeCheck dodaje', () => {
    const items = universalRepairableItems([
      { ...EMPTY_PARAGRAPHS_ISSUE, title: `Napomena: ${EMPTY_PARAGRAPHS_ISSUE.title}` },
    ]);
    expect(items[0].violated).toBe(false);
  });

  it('violated:false kad issues sadrzi samo nepovezane nalaze (druga kategorija ili naslov)', () => {
    const unrelated: Issue[] = [
      { severity: 'warning', category: 'citations', title: 'Mrežni izvori bez datuma pristupa', detail: '', where: '' },
      { severity: 'info', category: 'elements', title: 'Neki drugi naslov', detail: '', where: '' },
    ];
    const items = universalRepairableItems(unrelated);
    expect(items[0].violated).toBe(false);
  });

  it('uvijek vraca tocno jedan item ispravnog oblika', () => {
    const items = universalRepairableItems([EMPTY_PARAGRAPHS_ISSUE]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      ruleId: 'empty-paragraphs-universal',
      fixerId: 'empty-paragraph-fixer',
      label: 'Prazni odlomci',
      params: {},
    });
  });
});

describe('paragraphSpacingRepairableItem (razmak prije/poslije, ovisi o profilu)', () => {
  it('prazno kad profil ne provjerava razmak prije/poslije (checkParagraphSpacingZero nije true)', () => {
    expect(paragraphSpacingRepairableItem([FAIL('Razmak prije i poslije odlomka')], {})).toEqual([]);
    expect(
      paragraphSpacingRepairableItem([FAIL('Razmak prije i poslije odlomka')], { checkParagraphSpacingZero: false }),
    ).toEqual([]);
  });

  it('profil provjerava razmak, check prolazi -> violated:false', () => {
    const items = paragraphSpacingRepairableItem(
      [PASS('Razmak prije i poslije odlomka')],
      { checkParagraphSpacingZero: true },
    );
    expect(items).toEqual([
      { ruleId: 'paragraph-spacing-universal', fixerId: 'paragraph-spacing-fixer', label: 'Razmak prije i poslije odlomka', params: {}, violated: false, matchKeys: ['Razmak prije i poslije odlomka'] },
    ]);
  });

  it('profil provjerava razmak, check ne prolazi -> violated:true', () => {
    const items = paragraphSpacingRepairableItem(
      [FAIL('Razmak prije i poslije odlomka')],
      { checkParagraphSpacingZero: true },
    );
    expect(items).toEqual([
      { ruleId: 'paragraph-spacing-universal', fixerId: 'paragraph-spacing-fixer', label: 'Razmak prije i poslije odlomka', params: {}, violated: true, matchKeys: ['Razmak prije i poslije odlomka'] },
    ]);
  });

  it('profilna pravila grade parametre uvlake i ciljane odlomke iz analize', () => {
    const items = paragraphSpacingRepairableItem(
      [FAIL('Razmak prije i poslije odlomka')],
      {
        checkParagraphSpacingZero: true,
        paragraphRules: {
          styles: { Normal: { firstLineCm: 1.25, widowControl: true }, Bibliography: { hangingCm: 0.5 } },
          firstParagraphAfterHeading: { firstLineCm: 0 },
          keepLinesShortBlocks: true,
          removeFakeIndent: true,
        },
      },
      { details: { paragraphFormatting: { candidates: [{ paragraphIndex: 4, firstAfterHeading: true, shortBlock: true, fakeIndent: true }] } } },
    );
    expect(items[0].params).toEqual({
      styleRules: [
        { styleId: 'Normal', beforeTwentieths: undefined, afterTwentieths: undefined, firstLineTwips: 709, hangingTwips: undefined, keepLines: false, keepNext: false, widowControl: true },
        { styleId: 'Bibliography', beforeTwentieths: undefined, afterTwentieths: undefined, firstLineTwips: undefined, hangingTwips: 283, keepLines: false, keepNext: false, widowControl: false },
      ],
      targets: [{ paragraphIndex: 4, firstLineTwips: 0, keepLines: true, removeFakeIndent: true }],
    });
  });
});

describe('footnoteSpacingRepairableItem (razmak prije/poslije fusnota, ovisi o profilu)', () => {
  it('prazno kad profil ne provjerava razmak prije/poslije fusnota (checkFootnoteParagraphSpacingZero nije true)', () => {
    expect(footnoteSpacingRepairableItem([FAIL('Razmak prije i poslije fusnota')], {})).toEqual([]);
    expect(
      footnoteSpacingRepairableItem([FAIL('Razmak prije i poslije fusnota')], { checkFootnoteParagraphSpacingZero: false }),
    ).toEqual([]);
  });

  it('profil provjerava razmak fusnota, check prolazi -> violated:false', () => {
    const items = footnoteSpacingRepairableItem(
      [PASS('Razmak prije i poslije fusnota')],
      { checkFootnoteParagraphSpacingZero: true },
    );
    expect(items).toEqual([
      { ruleId: 'footnote-spacing-universal', fixerId: 'footnote-spacing-fixer', label: 'Razmak prije i poslije fusnota', params: {}, violated: false, matchKeys: ['Razmak prije i poslije fusnota'] },
    ]);
  });

  it('profil provjerava razmak fusnota, check ne prolazi -> violated:true', () => {
    const items = footnoteSpacingRepairableItem(
      [FAIL('Razmak prije i poslije fusnota')],
      { checkFootnoteParagraphSpacingZero: true },
    );
    expect(items).toEqual([
      { ruleId: 'footnote-spacing-universal', fixerId: 'footnote-spacing-fixer', label: 'Razmak prije i poslije fusnota', params: {}, violated: true, matchKeys: ['Razmak prije i poslije fusnota'] },
    ]);
  });
});

describe('pageNumberAlignmentRepairableItem (poravnanje broja stranice, ovisi o profilu)', () => {
  it('prazno kad profil ne provjerava poravnanje broja stranice (pageNumberAlignment falsy)', () => {
    expect(pageNumberAlignmentRepairableItem([FAIL('Položaj broja stranice')], {})).toEqual([]);
    expect(
      pageNumberAlignmentRepairableItem([FAIL('Položaj broja stranice')], { pageNumberAlignment: false }),
    ).toEqual([]);
  });

  // RE-04: svi profili u data/ nose STRING "right" (ne boolean true); gate koji trazi doslovni
  // `=== true` je bio MRTAV za svaki stvarni profil. Gate je sada na truthy, a STRING vrijednost
  // ide u params.align (fixer ju je dosad ignorirao i imao tvrdo upisano 'right').
  it('profil provjerava poravnanje u STVARNOM obliku iz data/ (string "right"), check prolazi -> violated:false, align u params', () => {
    const items = pageNumberAlignmentRepairableItem(
      [PASS('Položaj broja stranice')],
      { pageNumberAlignment: 'right' },
    );
    expect(items).toEqual([
      { ruleId: 'page-number-alignment-universal', fixerId: 'page-number-alignment-fixer', label: 'Položaj broja stranice', params: { align: 'right' }, violated: false, matchKeys: ['Položaj broja stranice'] },
    ]);
  });

  it('profil provjerava poravnanje (string "right"), check ne prolazi -> violated:true', () => {
    const items = pageNumberAlignmentRepairableItem(
      [FAIL('Položaj broja stranice')],
      { pageNumberAlignment: 'right' },
    );
    expect(items).toEqual([
      { ruleId: 'page-number-alignment-universal', fixerId: 'page-number-alignment-fixer', label: 'Položaj broja stranice', params: { align: 'right' }, violated: true, matchKeys: ['Položaj broja stranice'] },
    ]);
  });

  it('legacy boolean true (bez konkretne vrijednosti u profilu) i dalje radi, align defaultira na "right"', () => {
    const items = pageNumberAlignmentRepairableItem(
      [FAIL('Položaj broja stranice')],
      { pageNumberAlignment: true },
    );
    expect(items).toEqual([
      { ruleId: 'page-number-alignment-universal', fixerId: 'page-number-alignment-fixer', label: 'Položaj broja stranice', params: { align: 'right' }, violated: true, matchKeys: ['Položaj broja stranice'] },
    ]);
  });
});

// RE-05: section-insert (numeriranje od Uvoda) je umetao podnozje s CENTRIRANIM brojem
// (align:'center' hardkodiran), dok SVI profili koji ovu stavku nude (checkPageNumberStartAtIntro)
// istodobno traze broj DESNO (pageNumberAlignment "right"): popravak je sam sebi proizvodio novi
// prekrsaj na recheku. align se sada izvodi iz profila (isti pageNumberAlignment kao gore).
describe('introSectionItem (numeriranje od Uvoda: umetni prijelom sekcije)', () => {
  const RESULT = (introParagraphIndex: number, sections: unknown[], checks: AnalyzedCheck[] = []) => ({
    details: { introParagraphIndex, sections },
    checks,
  });

  it('prazno kad profil ne trazi checkPageNumberStartAtIntro', () => {
    expect(introSectionItem(RESULT(3, [{}]), { pageNumberAlignment: 'right' })).toEqual([]);
  });

  it('shema numeriranja bez zasebnog pravila o Uvodu nudi zahvat samo kad brojeva nema', () => {
    const profile = { requirePageNumbers: true, checkPageNumberScheme: true };
    const provjera = (status: string) => [{ title: 'Brojevi stranica', status }] as AnalyzedCheck[];
    const [stavka] = introSectionItem(RESULT(3, [{}], provjera('fail')), profile);
    expect(stavka).toMatchObject({ violated: true, requiresConfirmation: true });
    expect(stavka.matchKeys).toContain('Brojevi stranica');
    expect(introSectionItem(RESULT(3, [{}], provjera('pass')), profile)[0].violated).toBe(false);
    expect(introSectionItem(RESULT(3, [{}], provjera('fail')), { requirePageNumbers: true })).toEqual([]);
  });

  it('nudi se samo ono sto fixer moze izvesti (introNumbering iz analize)', () => {
    const profile = { checkPageNumberStartAtIntro: true, pageNumberAlignment: 'right' };
    expect(introSectionItem(RESULT(3, [{}, {}]), profile)).toEqual([]);
    const bezBrojeva = RESULT(3, [{}, {}], [{ title: 'Brojevi stranica', status: 'fail' }] as AnalyzedCheck[]);
    expect(introSectionItem(bezBrojeva, profile)).toHaveLength(1);
    const uz = (introNumbering: string) => introSectionItem({ ...bezBrojeva, details: { ...bezBrojeva.details, sectionStructure: { introNumbering } } }, profile);
    expect([uz('ready').length, uz('blocked').length, uz('done').length]).toEqual([1, 0, 0]);
  });

  it('popravak sekcija ne vraca brojanje na 1 na vodoravnoj stranici ni ne daje rimske brojeve cijelom radu', () => {
    const value = { frontMatter: { numbering: 'roman' }, mainMatter: { numbering: 'decimal', startAt: 1 } };
    const profile = { ruleEntries: [{ checkId: 'section-surgery-rules', status: 'verified', sourceId: 's', sourcePage: '1', quote: 'q', value }] };
    const brojevi = (krajevi: number[]) => {
      const sections = krajevi.map((paragraphIndex, ordinal) => ({ id: `s${ordinal}`, ordinal, anchorFingerprint: 'a', paragraphIndex }));
      const [stavka] = sectionSurgeryRepairableItem({ details: { introParagraphIndex: 3, sections, sectionStructure: { sections } } }, profile);
      return ((stavka?.params as { operations?: { numbering: unknown }[] })?.operations ?? []).map((o) => o.numbering);
    };
    expect(brojevi([2, 8, 9])).toEqual([{ format: 'lowerRoman', start: 1 }, { format: 'decimal', start: 1 }, { format: 'decimal' }]);
    expect(brojevi([9])).toEqual([]);
    expect(brojevi([5, 9])).toEqual([]);
    // Sekcija u Wordovu sadrzaju vidi se samo u `details.sections`: glavni dio ne smije dobiti rimske brojeve.
    const [razlika] = [[1, 2, 9].map((paragraphIndex, ordinal) => ({ id: `s${ordinal}`, ordinal, paragraphIndex, anchorFingerprint: 'x' }))];
    const bezSadrzaja = [razlika[0], { ...razlika[2], ordinal: 1 }];
    expect(sectionSurgeryRepairableItem({ details: { introParagraphIndex: 3, sections: razlika, sectionStructure: { sections: bezSadrzaja } } }, profile)).toEqual([]);
    // Raspored koji je autor vec slozio se ne mijenja.
    const slozeno = razlika.slice(1).map((s, ordinal) => ({ ...s, ordinal }));
    expect(sectionSurgeryRepairableItem({ details: { introParagraphIndex: 3, sections: slozeno, sectionStructure: { sections: slozeno, introNumbering: 'done' } } }, profile)).toEqual([]);
  });

  it('align u params.target dolazi IZ PROFILA (pageNumberAlignment "right"), ne hardkodiran "center"', () => {
    const profile = { checkPageNumberStartAtIntro: true, pageNumberAlignment: 'right' };
    const items = introSectionItem(RESULT(3, [{}]), profile);
    expect(items).toHaveLength(1);
    expect(items[0].params).toEqual({ target: { introParagraphIndex: 3, align: 'right' } });
  });

  it('bez konkretne vrijednosti u profilu (nepoznat/nedostajuci pageNumberAlignment): align defaultira na "right"', () => {
    const profile = { checkPageNumberStartAtIntro: true };
    const items = introSectionItem(RESULT(3, [{}]), profile);
    expect(items[0].params).toEqual({ target: { introParagraphIndex: 3, align: 'right' } });
  });
});

describe('crossFileSubmissionRepairableItem (usporedba predajnog paketa)', () => {
  it('prikazuje neslaganje i gradi samo potvrđeni metadata plan', () => {
    const items = crossFileSubmissionRepairableItem({
      details: {
        crossFileSubmissionConsistency: {
          files: [{ name: 'rad.docx', type: 'docx', fingerprint: 'file-1' }],
          issues: [{
            id: 'title-1',
            field: 'title',
            status: 'mismatch',
            severity: 'warning',
            reason: 'Naslov se razlikuje između izvora.',
            suggestedCanonical: 'Novi naslov',
            values: [
              { value: 'Stari naslov', source: 'docx-metadata', fingerprint: 'value-1' },
              { value: 'Novi naslov', source: 'pdf-metadata', fingerprint: 'value-2' },
            ],
          }],
          summary: { text: '1 neslaganje' },
        },
      },
    }, {});
    expect(items).toHaveLength(1);
    expect(items[0].fixerId).toBe('submission-metadata-fixer');
    const form = items[0].crossFileSubmissionForm!;
    expect(form.issues[0].selected).toBe(false);
    form.issues[0].selected = true;
    form.issues[0].selectedCanonical = 'Novi naslov';
    expect(form.buildParams(form)).toEqual({
      version: 1,
      fields: [{
        field: 'title',
        part: 'docProps/core.xml',
        before: 'Stari naslov',
        replacementText: 'Novi naslov',
        fingerprint: expect.any(String),
        confirmed: true,
      }],
    });
  });
});

describe('elementCaptionRepairableItem: preporuka bez profilnog pravila (RE-59)', () => {
  /**
   * `element-caption-rules` danas nema NIJEDAN od 368 profila, pa je popravak bio mrtav bez obzira
   * na dokument. Unakrsne upute su tehnicka ispravnost Word dokumenta, ne fakultetsko pravilo, pa
   * se nude i bez pravila, ali kao PREPORUKA.
   *
   * Granica prema tvrdom pravilu (CLAUDE.md): izmisljeno pravilo bilo bi ono koje OCJENJUJE.
   * Ova stavka se ne vezuje ni na jedan bodovan check (nema matchKeys) i nije prekrsaj
   * (violated:false), pa ne moze pomaknuti ocjenu. Test to drzi zakljucanim.
   */
  const structure = {
    candidates: [{
      id: 'element-table-1-abcd1234', kind: 'table', ordinal: 1,
      anchor: { bodyChildIndex: 1, tableIndex: 0 }, anchorFingerprint: 'abcd1234',
      existingCaption: { paragraphIndex: 1, position: 'above', rawText: 'Tablica 1. Pregled', label: 'Tablica', description: 'Pregled' },
      confidence: 'high', evidence: [],
    }],
    references: [{ paragraphIndex: 2, start: 10, end: 11, rawText: '1', contextText: 'Tablici 1', elementId: 'element-table-1-abcd1234', confidence: 'high', evidence: [] }],
    lists: {},
  };

  it('nudi se bez pravila, ali izvan bodovanja', () => {
    const items = elementCaptionRepairableItem({ details: { elementStructure: structure } }, { ruleEntries: [] });
    expect(items).toHaveLength(1);
    expect(items[0].violated, 'preporuka nije prekrsaj').toBe(false);
    expect(items[0].recommended, 'mora ici u skupinu preporuka (opt-in)').toBe(true);
    expect(items[0].matchKeys, 'ne smije se vezati na bodovan check').toBeUndefined();
    expect(items[0].requiresConfirmation).toBe(true);
    expect(String(items[0].confirmationText)).toContain('Ocjena se ne mijenja');
    // Bez profila se ne nude popisi tablica ni slika: to je profilna odluka, ne tehnicka.
    expect(items[0].elementCaptionForm?.lists).toEqual([]);
  });

  it('s verificiranim pravilom ostaje prekrsaj i vezan na bodovane checkove', () => {
    const ruleEntries = [{
      checkId: 'element-caption-rules', status: 'verified', sourceId: 'izvor', sourcePage: 'str. 4', quote: 'citat',
      value: { labels: { table: 'Tablica', figure: 'Slika', chart: 'Grafikon' }, captionPosition: { table: 'above', figure: 'below', chart: 'below' } },
    }];
    const items = elementCaptionRepairableItem({ details: { elementStructure: structure } }, { ruleEntries });
    expect(items).toHaveLength(1);
    expect(items[0].violated).toBe(true);
    expect(items[0].recommended).toBeUndefined();
    expect(items[0].matchKeys?.length).toBeGreaterThan(0);
  });
});

describe('asRecommendation: strojno provjereno pravilo se nudi, ali ne boduje', () => {
  /**
   * Pilot za cetiri ustanove unio je 47 pravila cije je uporiste u izvoru STROJNO dokazano
   * (citat stoji u snapshotiranom PDF-u, vrijednost iz njega slijedi), ali koja nisu prosla ljudski
   * pass, a izvori se redom sami nazivaju preporukom ("Predstavljaju samo jednu od vise
   * mogucnosti"). Takva pravila ulaze kao `status: 'advisory'` + `scored: false`.
   *
   * Ovaj test drzi zakljucanom granicu iz CLAUDE.md: pravilo koje nije obvezujuce smije se NUDITI,
   * ali ne smije bodovati. Bez `matchKeys` stavka se ne vezuje ni na jedan bodovan check, pa ne
   * moze pomaknuti ocjenu. Da se advisory jednog dana tiho pocne bodovati, ovaj test pada.
   */
  const structure = {
    candidates: [{
      id: 'element-table-1-abcd1234', kind: 'table', ordinal: 1,
      anchor: { bodyChildIndex: 1, tableIndex: 0 }, anchorFingerprint: 'abcd1234',
      existingCaption: { paragraphIndex: 1, position: 'above', rawText: 'Tablica 1. Pregled', label: 'Tablica', description: 'Pregled' },
      confidence: 'high', evidence: [],
    }],
    references: [],
    lists: {},
  };
  const value = { labels: { table: 'Tablica', figure: 'Slika', chart: 'Grafikon' }, captionPosition: { table: 'above', figure: 'below', chart: 'below' } };
  const entry = (status: string) => [{ checkId: 'element-caption-rules', status, sourceId: 'izvor', sourcePage: 'str. 4', quote: 'citat', value }];

  it('advisory pravilo daje stavku IZVAN bodovanja', () => {
    const profile = { ruleEntries: entry('advisory') };
    const raw = elementCaptionRepairableItem({ details: { elementStructure: structure } }, profile);
    // Gate propusta advisory (inace bi pravilo bilo mrtvo i korisnik ga nikad ne bi vidio).
    expect(raw, 'advisory pravilo mora doci do stavke').toHaveLength(1);
    const items = asRecommendation(profile, 'element-caption-rules', raw);
    expect(items[0].violated, 'preporuka nije prekrsaj').toBe(false);
    expect(items[0].recommended).toBe(true);
    expect(items[0].matchKeys, 'ne smije se vezati na bodovan check').toBeUndefined();
  });

  it('verified pravilo ostaje obveza i nakon prolaska kroz asRecommendation', () => {
    const profile = { ruleEntries: entry('verified') };
    const items = asRecommendation(profile, 'element-caption-rules', elementCaptionRepairableItem({ details: { elementStructure: structure } }, profile));
    expect(items[0].violated).toBe(true);
    expect(items[0].recommended).toBeUndefined();
    expect(items[0].matchKeys?.length, 'verified pravilo se i dalje boduje').toBeGreaterThan(0);
  });

  it('ne dira stavke kad profil nema pravilo za taj checkId', () => {
    const items = [{ ruleId: 'x', fixerId: 'y', label: 'z', params: {}, violated: true, matchKeys: ['A'] }] as any;
    expect(asRecommendation({ ruleEntries: [] }, 'element-caption-rules', items)).toBe(items);
  });
});

describe('tableFigureRescueRepairableItem: preporuka bez profilnog pravila (RE-61)', () => {
  /**
   * Isti obrazac kao RE-59, i prolazi isti test vidljivog teksta: svi zahvati su geometrijski
   * (sirina, zaglavlje, centriranje, orijentacija), nijedan ne dira autorov tekst. Alt tekst se
   * ne izmislja: polje je prazno i u params ide samo ako ga korisnik upise.
   */
  const structure = {
    tables: [{ id: 't1', bodyChildIndex: 3, anchorFingerprint: 'aaaa1111', rowCount: 4, columnCount: 5, wide: true, confidence: 'high', rowsWithCantSplit: 0, hasHeader: false, evidence: [] }],
    figures: [{ id: 'f1', paragraphIndex: 7, drawingIndex: 0, anchorFingerprint: 'bbbb2222', widthEmu: 5400000, dpiX: 120, confidence: 'high', wrapsText: false, evidence: [] }],
  };

  it('nudi se bez pravila, izvan bodovanja, i ne izmislja alt tekst', () => {
    const items = tableFigureRescueRepairableItem({ details: { tableFigureRescue: structure } }, { ruleEntries: [] });
    expect(items).toHaveLength(1);
    expect(items[0].violated).toBe(false);
    expect(items[0].recommended).toBe(true);
    expect(items[0].matchKeys, 'ne smije se vezati na bodovan check').toBeUndefined();
    expect(String(items[0].confirmationText)).toContain('Ocjena se ne mijenja');
    const params = items[0].params as { figures?: Array<Record<string, unknown>> };
    expect(params.figures?.every((figure) => figure.altText === undefined), 'alt tekst se ne smije slati').toBe(true);
  });

  it('T65: tablica sa spojenim celijama nema predodabran equalColumns, ostale akcije iste', () => {
    const merged = { ...structure, tables: [{ ...structure.tables[0], mergedCells: true }] };
    const plainTable = tableFigureRescueRepairableItem({ details: { tableFigureRescue: structure } }, { ruleEntries: [] })[0].tableFigureRescueForm!.tables[0];
    const mergedTable = tableFigureRescueRepairableItem({ details: { tableFigureRescue: merged } }, { ruleEntries: [] })[0].tableFigureRescueForm!.tables[0];
    expect(plainTable.actions.equalColumns).toBe(true);
    expect(mergedTable.actions.equalColumns).toBe(false);
    expect({ ...mergedTable.actions, equalColumns: true }).toEqual(plainTable.actions);
    expect(mergedTable.selected).toBe(plainTable.selected);
  });

  it('s verificiranim pravilom ostaje prekrsaj', () => {
    const ruleEntries = [{
      checkId: 'table-figure-rescue-rules', status: 'verified', sourceId: 'izvor', sourcePage: 'str. 7', quote: 'citat',
      value: { figure: { minDpi: 150 } },
    }];
    const items = tableFigureRescueRepairableItem({ details: { tableFigureRescue: structure } }, { ruleEntries });
    expect(items[0].violated).toBe(true);
    expect(items[0].recommended).toBeUndefined();
    expect(items[0].matchKeys?.length).toBeGreaterThan(0);
  });
});

/**
 * PREDODABIR OBVEZNIH DIJELOVA (2026-08-29).
 *
 * Uvjet je do tog dana glasio `confidence === 'high' && insertionAnchor`, a stavka gleda iskljucivo
 * NEDOSTAJUCE dijelove, koje analiza po konstrukciji nikad ne oznaci kao `high`
 * (`confidence = present ? 'high' : 'medium'`). Fixer je zato na 116 stvarnih dokumenata ponudjen
 * 49 puta i nijednom nista nije promijenio: `params.sections` su uvijek bili prazni.
 */
describe('requiredSectionsRepairableItem: predodabir nedostajucih dijelova', () => {
  const RULE_ENTRY = {
    checkId: 'required-section-rules',
    status: 'verified',
    sourceId: 'izvor-1',
    sourcePage: 'str. 4',
    quote: 'Rad mora sadrzavati sazetak i kljucne rijeci.',
    value: {},
  } as unknown as RuleEntry;

  const candidate = (over: Record<string, unknown>) => ({
    id: 'c1', kind: 'abstract', label: 'Abstract', confidence: 'medium', present: false,
    headingLevel: 1, numbered: false, contentPolicy: 'none', evidence: [], warnings: [],
    insertionAnchor: { paragraphIndex: 3, anchorFingerprint: 'fp-1', position: 'before' },
    ...over,
  });

  const build = (candidates: unknown[]) => requiredSectionsRepairableItem(
    { details: { requiredSectionsStructure: { candidates, summary: { text: 'nedostaje 1' } } } },
    { ruleEntries: [RULE_ENTRY] },
  );

  it('medium sa sidrom SE predodabire i salje nepraznu sekciju', () => {
    const items = build([candidate({})]);
    expect(items).toHaveLength(1);
    expect((items[0].params as any).sections).toHaveLength(1);
    expect((items[0].params as any).sections[0].kind).toBe('abstract');
    // Nista se ne umece bez izricite potvrde, i to mora ostati tako.
    expect(items[0].requiresConfirmation).toBe(true);
  });

  it('NEGATIVNA KONTROLA: low ili bez sidra se NE predodabire', () => {
    expect(((build([candidate({ confidence: 'low' })])[0].params as any).sections)).toHaveLength(0);
    expect(((build([candidate({ insertionAnchor: undefined })])[0].params as any).sections)).toHaveLength(0);
  });

  it('bez verificiranog pravila profila stavke uopce nema', () => {
    const items = requiredSectionsRepairableItem(
      { details: { requiredSectionsStructure: { candidates: [candidate({})], summary: { text: 'x' } } } },
      { ruleEntries: [] },
    );
    expect(items).toEqual([]);
  });
});

/**
 * Velicina fusnote kao PREPORUKA. Motor je fixer imao cijelo vrijeme (`footnoteTypographyFixer`
 * prima `fontSizePt`), ali ga tvrdnja nije dosezala: nedostajao joj je `recommendedFixerId`, pa
 * nijedan od 368 profila u `repair-map.json` nije nudio taj popravak. Klasican mrtav mehanizam:
 * kod postoji, ponuda ne.
 */
describe('velicina fusnote: vrijednost dolazi u dva oblika i oba moraju raditi', () => {
  const params = (value: unknown) => {
    // PECENI oblik: projekcija (`gen-profile-runtime-maps`) pretvara `recommendedFixerId` u
    // `fixerId` + `recommended: true`. Test namjerno koristi taj oblik, jer ga runtime i cita.
    const entries = [{
      ruleId: 'x--footnote-size', checkId: 'footnote-size', status: 'advisory',
      sourceId: 'izvor', sourcePage: 'str. 1', quote: 'preporucuje se velicina slova 10',
      value, fixerId: 'footnote-typography-fixer', recommended: true,
    }];
    const items = buildRepairableItems([], {}, entries as any);
    return items.find((i) => String(i.ruleId).includes('footnote-size'))?.params;
  };

  it('niz [10] daje fontSizePt 10', () => {
    expect(params([10])).toMatchObject({ fontSizePt: 10 });
  });

  it('goli broj 10 daje isto (46 tvrdnji nosi niz, 9 goli broj)', () => {
    expect(params(10)).toMatchObject({ fontSizePt: 10 });
  });

  it('besmislena vrijednost ne proizvodi ponudu', () => {
    expect(params(0)).toBeUndefined();
    expect(params('deset')).toBeUndefined();
  });
});

/**
 * T65 krug 2 (M2, M3). Potvrdni tekst popravka tablica tvrdio je bezuvjetno da se "siroka tablica
 * skuplja na sirinu teksta". UI ne salje textWidthEmu, pa fitToTextWidth pise samo
 * <w:tblLayout w:type="fixed"/>, a na tablici sa spojenim celijama fixer ne dira ni tblGrid ni tcW.
 * Odluka (opcija A): tekst se sastavlja iz STVARNO odabranih akcija i tvrdi samo ono sto fixer pise.
 * textWidthEmu se svjesno ne salje (vidi komentar u repair-items.ts).
 */
describe('tableFigureRescueRepairableItem: istinit tekst i onemogucen equalColumns (T65 krug 2)', () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const tc = (width: number, text: string, extra = '') => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${extra}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
  // Siroka tablica (12000 twipa, tekst je 9000): prva celija se proteze preko dva stupca.
  const wideMerged = `<w:tbl ${W}><w:tblPr><w:tblW w:w="12000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="4000"/><w:gridCol w:w="5000"/></w:tblGrid><w:tr>${tc(7000, 'Spojeno', '<w:gridSpan w:val="2"/>')}${tc(5000, 'Desno')}</w:tr><w:tr>${tc(3000, 'a')}${tc(4000, 'b')}${tc(5000, 'c')}</w:tr></w:tbl>`;
  const documentXml = `<w:document ${W}><w:body>${wideMerged}</w:body></w:document>`;
  const structureFor = (mergedCells: boolean) => ({
    tables: [{ id: 't1', bodyChildIndex: 0, anchorFingerprint: anchorFingerprintForXml('table', wideMerged), rowCount: 2, columnCount: 3, wide: true, mergedCells, confidence: 'medium', rowsWithCantSplit: 0, hasHeader: false, evidence: [] }],
    figures: [],
  });
  const itemFor = (mergedCells: boolean) => tableFigureRescueRepairableItem({ details: { tableFigureRescue: structureFor(mergedCells) } }, { ruleEntries: [] })[0];
  const widths = (xml: string) => [xml.match(/<w:tblW\b[^>]*>/)?.[0], xml.match(/<w:tblGrid\b[^>]*>[\s\S]*?<\/w:tblGrid>/)?.[0], ...[...xml.matchAll(/<w:tcW\b[^>]*>/g)].map((m) => m[0])];

  it('M2: siroka tablica sa spojenim celijama: tekst ne tvrdi skupljanje ni ujednacavanje, a fixer sirine stvarno ne dira', () => {
    const item = itemFor(true);
    const text = String(item.confirmationText);
    const params = item.params as unknown as TableFigureRescueParams;
    // Stvarni ucinak fixera nad ISTIM parametrima koje salje UI.
    const out = tableFigureRescueFixer({ documentXml, stylesXml: '' }, params);
    expect(out.applied).toBe(true);
    expect(widths(out.parts.documentXml)).toEqual(widths(documentXml));
    expect(params.tables[0].textWidthEmu).toBeUndefined();
    // Tekst ne smije tvrditi nista sto se nije dogodilo.
    expect(text).not.toMatch(/skuplja|sužava|smanjuje/i);
    expect(text).not.toContain('jednaku širinu');
    expect(text).toContain('spojenim ćelijama zadržava postojeće širine stupaca');
    expect(text).toContain('fiksni raspored stupaca');
    expect(text).toContain('Ocjena se ne mijenja');
  });

  it('M2: ni tablica bez spajanja ne dobiva tvrdnju o skupljanju, jer se textWidthEmu ne salje', () => {
    const item = itemFor(false);
    const text = String(item.confirmationText);
    expect((item.params as unknown as TableFigureRescueParams).tables[0].textWidthEmu).toBeUndefined();
    expect(text).not.toMatch(/skuplja|sužava|smanjuje/i);
    expect(text).toContain('stupci dobivaju jednaku širinu unutar postojeće ukupne širine');
  });

  it('M3: kucica "Ujednaci stupce" je za spojenu tablicu onemogucena s objasnjenjem i ne ulazi u params', () => {
    const item = itemFor(true);
    const form = item.tableFigureRescueForm!;
    expect(form.tables[0].disabledActions?.equalColumns).toContain('spojene ćelije');
    // I kad bi netko zaobisao kucicu, params ne nose equalColumns za spojenu tablicu.
    form.tables[0].actions.equalColumns = true;
    const params = form.buildParams(form) as unknown as TableFigureRescueParams;
    expect(params.tables[0].actions.equalColumns).toBeFalsy();
    form.tables[0].actions.equalColumns = false;
    const li = document.createElement('li');
    renderTableFigureRescueControls(li, item);
    const label = [...li.querySelectorAll('label')].find((node) => node.textContent?.includes('Ujednači stupce'));
    expect(label, 'kucica postoji i vidljiva je').toBeTruthy();
    const box = label!.querySelector('input') as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(box.checked).toBe(false);
    expect(label!.textContent).toContain('spojene ćelije');
    // Obicna tablica: kucica radi kao i prije.
    const plainItem = itemFor(false);
    const plainLi = document.createElement('li');
    renderTableFigureRescueControls(plainLi, plainItem);
    const plainBox = [...plainLi.querySelectorAll('label')].find((node) => node.textContent?.includes('Ujednači stupce'))!.querySelector('input') as HTMLInputElement;
    expect(plainBox.disabled).toBe(false);
    expect(plainBox.checked).toBe(true);
  });

  it('M2: potvrdni tekst prati promjenu odabira u obrascu', () => {
    const item = itemFor(false);
    const li = document.createElement('li');
    renderTableFigureRescueControls(li, item);
    expect(String(item.confirmationText)).toContain('zaglavlje se ponavlja kroz stranice');
    const header = [...li.querySelectorAll('label')].find((node) => node.textContent?.includes('Ponavljaj zaglavlje'))!.querySelector('input') as HTMLInputElement;
    header.checked = false;
    header.dispatchEvent(new Event('change'));
    expect(String(item.confirmationText)).not.toContain('zaglavlje se ponavlja');
    expect((item.params as unknown as TableFigureRescueParams).tables[0].actions.repeatHeader).toBeFalsy();
  });

  it('M3 (m): drugi prolaz nad vec popravljenom spojenom tablicom zavrsava u "vec uskladjeno", ne u "nije moguce"', () => {
    const params: TableFigureRescueParams = { version: 1, figures: [], tables: [{ id: 't1', bodyChildIndex: 0, anchorFingerprint: anchorFingerprintForXml('table', wideMerged), actions: { equalColumns: true, center: true, repeatHeader: true } }] };
    const first = tableFigureRescueFixer({ documentXml, stylesXml: '' }, params);
    expect(first.applied).toBe(true);
    const second = tableFigureRescueFixer(first.parts, params);
    expect(second.applied).toBe(false);
    const split = splitSkippedByReason(['table-figure-rescue-assisted'], { 'table-figure-rescue-assisted': second.reason! }, () => 'Prelamanje tablica i slika');
    expect(split).toEqual({ alreadyOk: ['Prelamanje tablica i slika'], cannotFix: [] });
  });

  /**
   * T65 krug 3 (pregled: M3 napola zatvoren). Spojena tablica kojoj su ostale akcije vec na cilju:
   * fixer u PRVOM prolazu vraca 'already-ok' i skippedActions. Izvjestaj ne smije reci samo
   * "Odabrano je već usklađeno": preskoceno ujednacavanje stupaca mora biti ispisano.
   */
  it('M3 (krug 3): izvjestaj bez primijenjenog popravka ispisuje preskoceno ujednacavanje stupaca', () => {
    const centered = wideMerged.replace('<w:tblPr>', '<w:tblPr><w:jc w:val="center"/>');
    const doc = `<w:document ${W}><w:body>${centered}</w:body></w:document>`;
    const params: TableFigureRescueParams = { version: 1, figures: [], tables: [{ id: 't1', bodyChildIndex: 0, anchorFingerprint: anchorFingerprintForXml('table', centered), actions: { equalColumns: true, center: true } }] };
    const out = tableFigureRescueFixer({ documentXml: doc, stylesXml: '' }, params);
    expect(out.applied).toBe(false);
    expect(out.reason).toBe('already-ok');
    const ruleId = 'table-figure-rescue-assisted';
    const labelOf = () => 'Prelamanje tablica i slika';
    // Isti oblik koji applyFixers vraca za taj ishod (dokazano u table-figure-rescue-fixer.test.ts).
    const summary = classifyRepairReport({ skipped: [ruleId], skippedReasons: { [ruleId]: out.reason! }, skippedActions: { [ruleId]: out.skippedActions ?? [] }, changelog: [] }, labelOf);
    // Pregled drugog alata (Codex, krug 3): stavka s preskocenom akcijom ne smije stajati pod "vec uskladjeno".
    expect(summary).toEqual({ alreadyOk: [], cannotFix: [], skippedNotes: ['Prelamanje tablica i slika: ujednačavanje stupaca preskočeno (spojene ćelije)'] });
    const el = document.createElement('div');
    renderRepairOutcomeSummary(el, [], summary.alreadyOk, summary.cannotFix, summary.skippedNotes);
    const text = el.textContent ?? '';
    expect(text).toContain('Nije provedeno: Prelamanje tablica i slika: ujednačavanje stupaca preskočeno (spojene ćelije).');
    expect(text).not.toContain('Već usklađeno');
    expect(text).not.toMatch(/nije (bilo potrebno|trebalo) (ništa )?mijenjati/i);
    expect(text).toContain('Dokument nije mijenjan.');
    // Bez preskoka isti razlog ostaje "vec uskladjeno" (RE-36 se ne mijenja).
    const plain = classifyRepairReport({ skipped: [ruleId], skippedReasons: { [ruleId]: 'already-ok' }, changelog: [] }, labelOf);
    expect(plain).toEqual({ alreadyOk: ['Prelamanje tablica i slika'], cannotFix: [], skippedNotes: [] });
    // 'unsupported-structure' s preskokom ostaje "nije moguce", uz napomenu zasto.
    const only = classifyRepairReport({ skipped: [ruleId], skippedReasons: { [ruleId]: 'unsupported-structure' }, skippedActions: { [ruleId]: out.skippedActions ?? [] }, changelog: [] }, labelOf);
    expect(only.cannotFix).toEqual(['Prelamanje tablica i slika']);
    expect(only.skippedNotes).toHaveLength(1);
  });

  it('M3 (krug 3): ista napomena se ne ispisuje dvaput', () => {
    const note = 'ujednačavanje stupaca preskočeno (spojene ćelije)';
    expect(skippedActionNotes({ r: [note, note] }, [], () => 'Prelamanje')).toEqual([`Prelamanje: ${note}`]);
  });

  it('M3 (krug 3): uz primijenjen popravak napomena se ne ponavlja ako je vec u changelogu', () => {
    const ruleId = 'table-figure-rescue-assisted';
    const note = 'ujednačavanje stupaca preskočeno (spojene ćelije)';
    const changelog = [{ ruleId, beforeLabel: 'tablice i slike', afterLabel: `spašene tablice i slike; ${note}` }];
    expect(skippedActionNotes({ [ruleId]: [note] }, changelog, () => 'Prelamanje')).toEqual([]);
    expect(skippedActionNotes({ [ruleId]: [note] }, [], () => 'Prelamanje')).toEqual([`Prelamanje: ${note}`]);
    expect(skippedActionNotes(undefined, changelog, () => 'Prelamanje')).toEqual([]);
    const el = document.createElement('div');
    renderRepairOutcomeSummary(el, changelog, [], [], []);
    expect(el.textContent).toContain(note);
    expect(el.textContent).toContain('Primijenjeno 1 popravak');
  });

  /**
   * T65 krug 2, pregled: potvrdni tekst je bio istinit, ali predoznacena kucica za fitToTextWidth
   * i dalje je glasila "Prilagodi širini teksta". Bez textWidthEmu fixer pise samo tblLayout fixed,
   * pa tblW, tblGrid i tcW ostaju isti i siroka tablica ostaje sira od teksta. Test usporeduje
   * ISCRTANE oznake kucica sa stvarnim izlazom fixera nad istim parametrima.
   */
  it('M2: oznaka kucice tvrdi samo ono sto fixer stvarno pise (fiksni raspored, sirina ista)', () => {
    for (const mergedCells of [true, false]) {
      const item = itemFor(mergedCells);
      const li = document.createElement('li');
      renderTableFigureRescueControls(li, item);
      const actionTexts = [...li.querySelectorAll('.lekta-repair-panel__rescue-actions label')].map((node) => node.textContent ?? '');
      const out = tableFigureRescueFixer({ documentXml, stylesXml: '' }, item.params as unknown as TableFigureRescueParams);
      expect(out.applied).toBe(true);
      expect(detectIntegrityFailure([{ name: 'word/document.xml', xml: out.parts.documentXml }], ['word/document.xml'], ['word/document.xml'], [], { 'word/document.xml': documentXml })).toBeNull();
      // Ono sto fixer stvarno napise: fiksni raspored stupaca, a tblW ostaje 12000 (sira od teksta).
      expect(out.parts.documentXml).toContain('<w:tblLayout w:type="fixed"/>');
      expect(out.parts.documentXml.match(/<w:tblW\b[^>]*>/)?.[0]).toBe('<w:tblW w:w="12000" w:type="dxa"/>');
      // Zato nijedna oznaka tablicne akcije ne smije obecavati prilagodbu sirini teksta.
      expect(actionTexts.filter((text) => /širin\w* teksta/i.test(text)), `mergedCells=${mergedCells}`).toEqual([]);
      const layoutLabel = actionTexts.find((text) => text.includes('Fiksni raspored stupaca'));
      expect(layoutLabel, 'kucica fitToTextWidth ima istinitu oznaku').toBeTruthy();
      expect(layoutLabel).toContain('širina tablice se ne mijenja');
      // Siroka tablica bez landscapea: tekst izricito kaze da ostaje siroka.
      expect(String(item.confirmationText)).toContain('široka tablica zadržava svoju širinu');
    }
  });
});

describe('dodavanje brojeva stranica bez propisanog rasporeda', () => {
  const result = (status: string, stanje = 'ready') => ({
    checks: [{ title: 'Brojevi stranica', status }],
    details: { introParagraphIndex: 9, sections: [{}], sectionStructure: { introNumbering: 'ready', pageNumberInsert: stanje } },
  });

  it('nudi se kad profil trazi brojeve a rad ih nema', () => {
    expect(pageNumberInsertItem(result('fail'), { requirePageNumbers: true })[0]).toMatchObject({
      fixerId: 'section-insert-fixer', requiresConfirmation: true, params: { target: { continuous: true } }, matchKeys: ['Brojevi stranica'],
    });
  });

  it.each([
    ['brojevi postoje', result('pass'), { requirePageNumbers: true }],
    ['profil ih ne trazi', result('fail'), {}],
    ['popravak nije izvediv', result('fail', 'blocked'), { requirePageNumbers: true }],
    ['profil propisuje raspored od Uvoda', result('fail'), { requirePageNumbers: true, checkPageNumberStartAtIntro: true }],
  ])('ne nudi se kad %s', (_ime, r, profile) => {
    expect(pageNumberInsertItem(r, profile)).toEqual([]);
  });
});
