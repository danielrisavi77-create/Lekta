/**
 * Popravak pravila s RASPONOM, popisom, minimumom ili maksimumom (2026-11-29).
 *
 * Kvar koji gard drzi zatvorenim: popravak je uzimao PRVU vrijednost popisa i zanemarivao
 * minimum. Rad od 14 pt pod "10, 11 ili 12 pt" (fbf-specijalisticki) dobivao je 10 pt, rad od 11 pt
 * pod fesb "12 ili 11 pt" u toku "uskladi sve" prebacivao se u 12 pt iako ga analiza prihvaca, a rub
 * od 3 cm pod "najmanje 2,5 cm" (forenzika-diplomski) spustao se na 2,5 cm.
 *
 * Svaki scenarij gradi stvarni .docx, salje ga kroz stvarni put zahtjeva (paramsForCheck ili stavku
 * fusnota iz src/ui/repair-items.ts) u stvarni applyFixers, a ishod mjeri STVARNA analiza
 * (analyzeFixture: dominantna velicina, font, velicina fusnota, margine sekcije). Ne cita izvor.
 * Vraca popis problema; prazan popis znaci cisto.
 */
import { analyzeFixture, resolveProfile } from '../../src/analysis/golden-entry';
import type { FixerRequest, ApplyFixersResult } from '../../src/repair/apply-fixers';
import { buildDocx, zipStore, type DocSpec, type ParaSpec } from './docx-builder';
import { readZip } from '../../src/repair/zip-codec';
import { ensureRepairMapHeavy, repairEntriesFor } from '../../src/profiles/profile-runtime-maps';

type Apply = (bytes: Uint8Array, requests: FixerRequest[]) => Promise<ApplyFixersResult>;

export interface RangeRepairDeps {
  applyFixers: Apply;
  paramsForCheck: (checkId: string, profile: any) => Record<string, unknown> | null;
  buildRepairableItems: (checks: any[], profile: any, ruleEntries: any[], opts?: { includeNonViolated?: boolean }) => Array<{ fixerId: string; ruleId: string; params: Record<string, unknown> }>;
  footnoteTypographyRepairableItem: (checks: any[], profile: any) => Array<{ fixerId: string; ruleId: string; params: Record<string, unknown> }>;
}

type Measure = 'size' | 'font' | 'footnote-size' | 'margins';
type Margins = { top: number; right: number; bottom: number; left: number };

export interface RangeScenario {
  id: string;
  profileId: string;
  /** Samo za scenarije ciji oblik pravila nijedan stvarni profil nema (npr. vise velicina fusnota). */
  profilePatch?: Record<string, unknown>;
  checkId: 'font-size' | 'font' | 'margins' | 'footnote-size';
  doc: DocSpec;
  /** Zamjena za word/footnotes.xml graditelja (fusnote sa stilom `FootnoteText`), upisuje se na mjesto postojeceg zapisa. */
  footnotesXml?: string;
  measure: Measure;
  /** `untouched`: analiza vrijednost vec prihvaca, pa dokument mora ostati bajt-identican. */
  expect: { untouched: true } | { value: number | string | Margins };
}

const SENTENCE = 'Ovo je recenica akademskog teksta koja nosi smislen sadrzaj rada. ';

function body(opts: { sizePt?: number; font?: string }): ParaSpec[] {
  return Array.from({ length: 10 }, () => ({ text: SENTENCE.repeat(6), sizePt: opts.sizePt, font: opts.font ?? 'Times New Roman', jc: 'both' as const, spacingLine: 360 }));
}

const M = (top: number, right: number, bottom: number, left: number): Margins => ({ top, right, bottom, left });

/** Zadani stilovi graditelja s velicinom docDefaults 11 pt umjesto 12 (velicina iz STILA, bez izravnih runova). */
function stylesWithDefaultSize(halfPoints: number): string {
  const base = defaultStylesXml();
  const out = base.replace('<w:sz w:val="24"/></w:rPr></w:rPrDefault>', `<w:sz w:val="${halfPoints}"/></w:rPr></w:rPrDefault>`);
  if (out === base) throw new Error('repair-range: sidro docDefaults velicine nije nadjeno u graditelju');
  return out;
}

let cachedStyles: string | null = null;
function defaultStylesXml(): string {
  if (cachedStyles) return cachedStyles;
  // Stilovi iz samog graditelja (isti paket koji svi ostali testovi grade), ne prepisani rucno.
  const zip = buildDocx({ paragraphs: [{ text: 'x' }] });
  const text = new TextDecoder().decode(zip);
  const start = text.indexOf('<w:styles');
  const end = text.indexOf('</w:styles>');
  if (start < 0 || end < 0) throw new Error('repair-range: graditelj ne emitira word/styles.xml nekomprimiran');
  cachedStyles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + text.slice(start, end + '</w:styles>'.length);
  return cachedStyles;
}

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/**
 * Fusnote kakve Word pise: odlomak sa stilom `FootnoteText` koji nosi velicinu fusnota.
 * Graditeljeve fusnote nemaju `w:pStyle`, a popravak fusnota bez stila `FootnoteText` po
 * dizajnu nema sto patchati, pa bi scenarij mjerio odsutnost stila umjesto pravila.
 */
function footnoteDoc(sizePt: number): Pick<RangeScenario, 'doc' | 'footnotesXml'> {
  const notes = [1, 2, 3].map((id) => `<w:footnote w:id="${id}"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:t xml:space="preserve">Fusnota broj ${id} s izvorom i stranicom.</w:t></w:r></w:p></w:footnote>`).join('');
  const styles = defaultStylesXml().replace('</w:styles>', `<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:rPr><w:sz w:val="${sizePt * 2}"/></w:rPr></w:style></w:styles>`);
  return {
    doc: { paragraphs: body({ sizePt: 12 }), stylesXml: styles, footnotes: ['1', '2', '3'] },
    footnotesXml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes ${W_NS}>${notes}</w:footnotes>`,
  };
}

export const RANGE_SCENARIOS: RangeScenario[] = [
  // Popis velicina [10, 11, 12]: izvan ide na NAJBLIZU granicu, unutar se ne dira.
  { id: 'fbf 14 pt pod 10-12', profileId: 'fbf-specijalisticki', checkId: 'font-size', doc: { paragraphs: body({ sizePt: 14 }) }, measure: 'size', expect: { value: 12 } },
  { id: 'fbf 9 pt pod 10-12', profileId: 'fbf-specijalisticki', checkId: 'font-size', doc: { paragraphs: body({ sizePt: 9 }) }, measure: 'size', expect: { value: 10 } },
  { id: 'fbf 11 pt pod 10-12', profileId: 'fbf-specijalisticki', checkId: 'font-size', doc: { paragraphs: body({ sizePt: 11 }) }, measure: 'size', expect: { untouched: true } },
  { id: 'fbf 11 pt iz stila pod 10-12', profileId: 'fbf-specijalisticki', checkId: 'font-size', doc: { paragraphs: body({}), stylesXml: stylesWithDefaultSize(22) }, measure: 'size', expect: { untouched: true } },
  // Popis kojem prva vrijednost NIJE najmanja (fesb "12 ili 11"): 11 je dopusten i ostaje.
  { id: 'fesb 11 pt pod 12 ili 11', profileId: 'fesb-zavrsni', checkId: 'font-size', doc: { paragraphs: body({ sizePt: 11 }) }, measure: 'size', expect: { untouched: true } },
  { id: 'fesb 10 pt pod 12 ili 11', profileId: 'fesb-zavrsni', checkId: 'font-size', doc: { paragraphs: body({ sizePt: 10 }) }, measure: 'size', expect: { value: 11 } },
  // Mijesano tijelo (nalaz pregleda PR-a #403): 14 pt iz stila (3 odlomka) + 14 pt izravno (3) + 11 pt
  // izravno (4). Analiza mjeri djelotvornih 14 pt (60 posto), pa 11 pt NIJE dominanta i popravak mora raditi.
  { id: 'fesb mijesano 14 iz stila i izravno, 11 izravno pod 12 ili 11', profileId: 'fesb-zavrsni', checkId: 'font-size', doc: { paragraphs: [...body({}).slice(0, 3), ...body({ sizePt: 14 }).slice(0, 3), ...body({ sizePt: 11 }).slice(0, 4)], stylesXml: stylesWithDefaultSize(28) }, measure: 'size', expect: { value: 12 } },
  // Tocno pravilo ostaje tocno.
  { id: 'forenzika 14 pt pod tocno 12', profileId: 'forenzika-diplomski', checkId: 'font-size', doc: { paragraphs: body({ sizePt: 14 }) }, measure: 'size', expect: { value: 12 } },
  // Tocno pravilo zadrzava dosadasnje ponasanje (uskladjuje stil i izravne runove), a vrijednost ostaje ista.
  { id: 'forenzika 12 pt pod tocno 12', profileId: 'forenzika-diplomski', checkId: 'font-size', doc: { paragraphs: body({ sizePt: 12 }) }, measure: 'size', expect: { value: 12 } },
  // Popis fontova: font s popisa ostaje, ostali idu na prvi.
  { id: 'efzg Arial pod TNR ili Arial', profileId: 'efzg-zavrsni', checkId: 'font', doc: { paragraphs: body({ sizePt: 12, font: 'Arial' }) }, measure: 'font', expect: { untouched: true } },
  { id: 'efzg Calibri pod TNR ili Arial', profileId: 'efzg-zavrsni', checkId: 'font', doc: { paragraphs: body({ sizePt: 12, font: 'Calibri' }) }, measure: 'font', expect: { value: 'Times New Roman' } },
  // Minimum margina: dize samo stranu ispod, sire ne spusta.
  { id: 'forenzika margine 3/3/2/3 pod najmanje 2,5', profileId: 'forenzika-diplomski', checkId: 'margins', doc: { paragraphs: body({ sizePt: 12 }), marginsCm: M(3, 3, 2, 3) }, measure: 'margins', expect: { value: M(3, 3, 2.5, 3) } },
  { id: 'forenzika margine 3 pod najmanje 2,5', profileId: 'forenzika-diplomski', checkId: 'margins', doc: { paragraphs: body({ sizePt: 12 }), marginsCm: M(3, 3, 3, 3) }, measure: 'margins', expect: { untouched: true } },
  // Tocne margine (bez zastavice minimuma) ostaju tocne.
  { id: 'efzg margine 3 pod tocno 2,5', profileId: 'efzg-zavrsni', checkId: 'margins', doc: { paragraphs: body({ sizePt: 12 }), marginsCm: M(3, 3, 3, 3) }, measure: 'margins', expect: { value: M(2.5, 2.5, 2.5, 2.5) } },
  // Vise velicina fusnota: nijedan stvarni profil danas, pa je oblik zadan zakrpom profila.
  { id: 'fusnote 12 pt pod 10 ili 12', profileId: 'fesb-zavrsni', profilePatch: { footnoteSize: [10, 12] }, checkId: 'footnote-size', ...footnoteDoc(12), measure: 'footnote-size', expect: { untouched: true } },
  { id: 'fusnote 14 pt pod 10 ili 12', profileId: 'fesb-zavrsni', profilePatch: { footnoteSize: [10, 12] }, checkId: 'footnote-size', ...footnoteDoc(14), measure: 'footnote-size', expect: { value: 12 } },
];

const FIXER_FOR: Record<RangeScenario['checkId'], string> = {
  'font-size': 'font-fixer', font: 'font-fixer', margins: 'margins-fixer', 'footnote-size': 'footnote-typography-fixer',
};

/**
 * Zahtjev kakav stvarno nastaje: za profil sa zapisom pravila (`ruleEntries`) stavku gradi
 * buildRepairableItems iz zapisa (isti put pece serverski autoritet, data/generated/
 * repair-params-by-profile.json), a paramsForCheck samo kad zapisa nema. Do 2026-11-29 scenarij je
 * zvao paramsForCheck izravno i nije vidio da zapis fesb-zavrsni nosi samo `[12]` dok analiza
 * prihvaca "12 ili 11".
 */
function requestFor(s: RangeScenario, profile: any, deps: RangeRepairDeps): FixerRequest | null {
  if (s.checkId === 'footnote-size') {
    const item = deps.footnoteTypographyRepairableItem([], profile)[0];
    return item ? { fixerId: item.fixerId as FixerRequest['fixerId'], ruleId: item.ruleId, params: item.params } : null;
  }
  const entries = repairEntriesFor(s.profileId).filter((e) => e.checkId === s.checkId && e.fixerId === FIXER_FOR[s.checkId]);
  const fromEntry = entries.length ? deps.buildRepairableItems([], profile, entries, { includeNonViolated: true })[0] : undefined;
  const params = fromEntry ? fromEntry.params : deps.paramsForCheck(s.checkId, profile);
  if (!params) return null;
  // `deep` je zadano ukljucen preklopnik panela (DEEP_TOGGLE_HTML je `checked`) i za font-fixer ga app salje.
  const withDeep = FIXER_FOR[s.checkId] === 'font-fixer' ? { ...params, deep: true } : params;
  return { fixerId: FIXER_FOR[s.checkId] as FixerRequest['fixerId'], ruleId: fromEntry?.ruleId ?? `${s.profileId}--${s.checkId}`, params: withDeep };
}

const round2 = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 100) / 100 : n);

async function measured(bytes: Uint8Array, s: RangeScenario, profile: any): Promise<unknown> {
  const file = new File([bytes], 'raspon.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const result: any = await analyzeFixture(file, { profileId: s.profileId, profile });
  if (s.measure === 'size') return round2(result.stats?.dominantSize);
  if (s.measure === 'font') return result.stats?.dominantFont ?? null;
  if (s.measure === 'footnote-size') return round2(result.stats?.dominantFootnoteSize);
  const m = (result.details?.sections ?? [])[0]?.margins;
  return m ? { top: round2(m.top), right: round2(m.right), bottom: round2(m.bottom), left: round2(m.left) } : null;
}

/**
 * Paket scenarija. Zamjena fusnota ide NA MJESTO postojeceg zapisa, ne kao dodatni zapis: s dva
 * zapisa istog imena analiza i popravak citaju razlicite (prvi naspram zadnji), pa bi scenarij
 * mjerio dvoznacan paket umjesto pravila.
 */
async function buildInput(s: RangeScenario): Promise<Uint8Array> {
  const bytes = buildDocx(s.doc);
  if (s.footnotesXml === undefined) return bytes;
  const entries = await readZip(bytes);
  if (!entries.some((e) => e.name === 'word/footnotes.xml')) throw new Error(`${s.id}: graditelj nije emitirao word/footnotes.xml`);
  const data = new TextEncoder().encode(s.footnotesXml);
  return zipStore(entries.map((e) => ({ name: e.name, data: e.name === 'word/footnotes.xml' ? data : e.data })));
}

const show = (v: unknown) => (typeof v === 'object' ? JSON.stringify(v) : String(v));

export async function rangeRepairProblems(deps: RangeRepairDeps, scenarios: RangeScenario[] = RANGE_SCENARIOS): Promise<string[]> {
  await ensureRepairMapHeavy();
  const problems: string[] = [];
  for (const s of scenarios) {
    const profile: any = { ...resolveProfile(s.profileId), ...(s.profilePatch ?? {}) };
    const request = requestFor(s, profile, deps);
    if (!request) { problems.push(`${s.id}: nema zahtjeva popravka`); continue; }
    const input = await buildInput(s);
    const before = await measured(input, s, profile);
    const out = await deps.applyFixers(input, [request]);
    if (out.integrityFailure) { problems.push(`${s.id}: vrata integriteta odbila isporuku`); continue; }
    if ('untouched' in s.expect) {
      if (out.docxBytes !== input || out.changelog.length) {
        problems.push(`${s.id}: dokument koji analiza prihvaca je promijenjen (${show(before)} -> ${show(await measured(out.docxBytes, s, profile))})`);
      }
      continue;
    }
    const after = await measured(out.docxBytes, s, profile);
    if (show(after) !== show(s.expect.value)) problems.push(`${s.id}: ocekivano ${show(s.expect.value)}, dobiveno ${show(after)}`);
    const second = await deps.applyFixers(out.docxBytes, [request]);
    if (second.changelog.length || second.docxBytes !== out.docxBytes) problems.push(`${s.id}: drugi prolaz nije no-op`);
  }
  return problems;
}
