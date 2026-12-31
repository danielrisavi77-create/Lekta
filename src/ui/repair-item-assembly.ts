/**
 * JEDNO mjesto koje sastavlja PUN popis ponudjenih popravaka iz rezultata analize.
 *
 * Zasto postoji: sastavljanje je zivjelo samo u `src/ui/app.ts` kao dugacak inline izraz koji zove
 * dvadesetak graditelja stavki. Real-corpus harness (`tests/real-corpus/harness.ts`) je isti posao
 * radio NA SVOJ NACIN i zvao samo dva graditelja (`buildRepairableItems` + `universalRepairableItems`).
 *
 * Posljedica je bila mjerenje koje opisuje tok koji nitko ne izvodi: nakon sirenja korpusa s 12 na
 * 50 stvarnih radova pokrivenost je OSTALA na 4 fixera (font, margins, paper-size, alignment), jer
 * harness numeriranje, sadrzaj, naslovnicu, natpise, bibliografiju i sekcije nikad nije ni ponudio.
 * Korpus nije bio usko grlo, nego dvostruko vodjeno sastavljanje. Isti obrazac vec je zabiljezen u
 * CLAUDE.md kao razlog zbog kojeg `src/repair/default-selection.ts` postoji.
 *
 * Bez DOM-a i bez globalnog stanja, da ga harness moze zvati jednako kao UI.
 */
import { TITLE_PAGE_MAX_PARAGRAPHS } from '../shared/cover-section';
import type { TitlePageTemplate } from '../title-pages/template-schema';
import type { RepairableItem } from './repair-panel';
import {
  buildRepairableItems,
  asRecommendation,
  universalRepairableItems,
  paragraphSpacingRepairableItem,
  tableLayoutRepairableItem,
  pageNumberingRepairableItem,
  footnoteSpacingRepairableItem,
  pageNumberAlignmentRepairableItem,
  introSectionRepairableItem,
  pageNumberInsertItem,
  tocFieldRepairableItem,
  headingFormatRepairableItem,
  headingStructureRepairableItem,
  footnoteTypographyRepairableItem,
  footnoteFontSuggestionItem,
  headingCaseRepairableItem,
  titlePageRepairableItem,
  elementCaptionRepairableItem,
  bibliographyRepairableItem,
  citationBibliographySyncRepairableItem,
  legalFootnoteRepairableItem,
  finalDocumentInspectorRepairableItem,
  fieldIntegrityRepairableItem,
  croatianTypographyRepairableItem,
  consistencyRepairableItem,
  tableFigureRescueRepairableItem,
  sectionSurgeryRepairableItem,
  requiredSectionsRepairableItem,
  linkDoiRepairableItem,
  crossFileSubmissionRepairableItem,
} from './repair-items';
import { repairDisplayLabel } from './repair-label';
import type { RuleEntry } from '../profiles/profile-schema';

export interface RepairAssemblyInput {
  /** Rezultat analyzeDocx (checks, issues, details). */
  result: any;
  /** Hidrirani profil (currentProfile().p / resolveProfile). */
  profile: any;
  /** Pecena repair pravila profila (repairEntriesFor). */
  entries: RuleEntry[];
  /** Predlozak naslovnice, kad je poznat; bez njega se naslovnica ne nudi. */
  titleTemplate?: unknown;
  /**
   * `false` (default) = teaser: samo PREKRSENE dimenzije (Opcija A).
   * `true` = "uskladi cijeli dokument" (Feature B, placeno).
   */
  includeNonViolated?: boolean;
}

/**
 * Fixeri koji mijenjaju AUTOROV TEKST i zato u sucelju NIKAD ne ulaze u "Popravi sve": sucelje ih
 * prikazuje u zasebnoj sekciji s vlastitom kvacicom (po zadanom iskljucenom) i opcijom "samo
 * prijedlog" (`renderTextItemsSection` u app.ts).
 *
 * Skup je namjerno OVDJE, a ne u app.ts: `buildAllRepairableItems` te stavke vraca zajedno s
 * ostalima (harness ih tako mjeri od uvodjenja modula), pa pozivatelj koji ih zeli odvojiti mora
 * znati koje su. Do E2 (2026-09-12) je app.ts to znao tako sto je `headingCaseRepairableItem`
 * zvao ZASEBNO i nikad ga nije stavljao u glavni popis; nakon E2 app.ts vise ne zove nijednog
 * graditelja izravno, pa razlikovanje mora doci iz istog modula koji popis slaze.
 *
 * NIJE isto sto i `TEXT_CHANGING_BY_DESIGN` u real-corpus harnessu: ondje su i popravci koji
 * smiju mijenjati vidljivi tekst FORME (tipografija, DOI, sadrzaj) a ne traze zasebnu sekciju.
 * Ovdje je samo ono sto dira recenice rada: velika slova naslova.
 */
export const SEPARATE_CONSENT_FIXER_IDS: ReadonlySet<string> = new Set(['heading-case-fixer']);

/**
 * Razdvaja pun popis na stavke za glavni panel i stavke koje traze zasebnu privolu.
 * Redoslijed unutar obje polovice je redoslijed iz `buildAllRepairableItems`.
 */
export function splitSeparateConsentItems<T extends { fixerId: string }>(all: readonly T[]): { items: T[]; textItems: T[] } {
  const items: T[] = [];
  const textItems: T[] = [];
  for (const item of all) (SEPARATE_CONSENT_FIXER_IDS.has(item.fixerId) ? textItems : items).push(item);
  return { items, textItems };
}

/**
 * Pun popis ponudjenih stavki, istim redoslijedom i istim pravilima kao sucelje.
 *
 * Filtriranje na `violated` NIJE ovdje: o tome sto je PREDODABRANO odlucuje
 * `src/repair/default-selection.ts` (`buildDefaultRepairRequests`), da postoji jedno mjesto
 * odluke i za UI checkbox i za testove.
 */
export function buildAllRepairableItems(input: RepairAssemblyInput): RepairableItem[] {
  const { result: r, profile: rawProfile, entries, titleTemplate, includeNonViolated = false } = input;
  // .docx iz PDF-a nije vjeran izvorniku (nema slika, razmaka ni crta tablica), pa se popravak ne nudi.
  if (r?.details?.importSource?.kind === 'pdf') return [];
  /**
   * SEDAM asistiranih graditelja (element-caption, bibliography, citation-sync, legal-footnote,
   * table-figure-rescue, section-surgery, required-sections) ne citaju `entries` nego
   * `profile.ruleEntries`. `resolveProfile()` to polje NEMA, a app.ts ga postavlja rucno prije
   * poziva; sastavljac to nije radio, pa je za svakog pozivatelja koji se na njega osloni (npr.
   * real-corpus harness) tih sedam fixera bilo mrtvo, bez ijedne poruke.
   *
   * Radi se na KOPIJI profila: mutiranje tudjeg objekta bi se prelilo na pozivatelja i na sljedeci
   * dokument u istom prolazu.
   */
  const profile = entries?.length ? { ...rawProfile, ruleEntries: entries } : rawProfile;
  const only = <T extends { violated?: boolean }>(items: T[]): T[] =>
    includeNonViolated ? items : items.filter((item) => item.violated !== false);

  const template = titleTemplate as TitlePageTemplate | null;
  const unit = r?.settings?.selectionIds?.unit || r?.selection?.unit || profile?.unitId;
  const level = r?.settings?.workType || r?.selection?.workType || profile?.selection?.workType;
  const sections = r?.details?.sections;
  const end = sections?.[0]?.paragraphIndex;
  // Kod posebnih službenih rubova bez razdvojene naslovnice nema sigurnog zajedničkog zahvata.
  const sameTemplate = template?.status === 'verified' && template.provenance?.status === 'official'
    && template.unitId === unit && (template.level === null || template.level === level);
  // Sastavljeni profil nosi iznimku i kada predložak još nije učitan.
  const profileMargins: Record<string, number> | undefined = !profile?.selection?.workType || profile.selection.workType === level ? profile?.coverMarginsCm : undefined;
  const officialMargins: Record<string, number> | undefined = (sameTemplate ? template.marginsCm : undefined) ?? profileMargins;
  // Dulju naslovnicu popravak preskače samo kad ju je analiza prepoznala (`titlePages`, `keepTitlePages`).
  const separated = sections?.length > 1 && (!!sections[0].titlePages || (end > 0 && end <= TITLE_PAGE_MAX_PARAGRAPHS));
  const protectShared = !!officialMargins && !separated;
  // Oznaka iz repair-mape ispravlja se samo za prikaz (`repair-label.ts`); recept i podaci ostaju isti.
  const items = buildRepairableItems(r?.checks || [], profile, entries, includeNonViolated ? { includeNonViolated: true } : {})
    .map((item) => ({ ...item, label: repairDisplayLabel(item.label) }));
  return [
    ...items.filter((item) => item.fixerId !== 'margins-fixer' || !protectShared ||
      !Object.entries(officialMargins ?? {}).some(([side, target]) => {
        const value = item.params[side];
        return typeof value === 'number' && (item.params.minimum === true
          ? target < value || (typeof item.params.maximum === 'number' && target > item.params.maximum)
          : target !== value);
      })),
    ...only(universalRepairableItems(r?.issues || [])),
    ...only(tableLayoutRepairableItem(r)),
    ...only(paragraphSpacingRepairableItem(r?.checks || [], profile, r)),
    ...only(pageNumberingRepairableItem(r, profile)),
    ...only(footnoteSpacingRepairableItem(r?.checks || [], profile)),
    ...only(pageNumberAlignmentRepairableItem(r?.checks || [], profile)),
    ...only(introSectionRepairableItem(r, profile)),
    ...only(pageNumberInsertItem(r, profile)),
    ...only(tocFieldRepairableItem(r, profile)),
    ...only(headingFormatRepairableItem(r?.checks || [], profile)),
    ...only(headingStructureRepairableItem(r, profile)),
    ...only(footnoteTypographyRepairableItem(r?.checks || [], profile)),
    ...only(footnoteFontSuggestionItem(r, profile)),
    ...only(headingCaseRepairableItem(r?.checks || [], profile)),
    ...(titleTemplate ? only(titlePageRepairableItem(r, profile, titleTemplate as any)) : []),
    ...only(asRecommendation(profile, 'element-caption-rules', elementCaptionRepairableItem(r, profile))),
    ...only(asRecommendation(profile, 'bibliography-rules', bibliographyRepairableItem(r, profile))),
    ...only(asRecommendation(profile, 'citation-sync-rules', citationBibliographySyncRepairableItem(r, profile))),
    ...only(asRecommendation(profile, 'legal-footnote-repair-rules', legalFootnoteRepairableItem(r, profile))),
    ...only(finalDocumentInspectorRepairableItem(r)),
    ...only(fieldIntegrityRepairableItem(r)),
    ...only(croatianTypographyRepairableItem(r)),
    ...only(consistencyRepairableItem(r)),
    ...only(asRecommendation(profile, 'table-figure-rescue-rules', tableFigureRescueRepairableItem(r, profile))),
    ...only(asRecommendation(profile, 'section-surgery-rules', sectionSurgeryRepairableItem(r, profile))),
    ...only(asRecommendation(profile, 'required-section-rules', requiredSectionsRepairableItem(r, profile))),
    ...only(linkDoiRepairableItem(r, profile)),
    ...only(crossFileSubmissionRepairableItem(r, profile)),
  ];
}
