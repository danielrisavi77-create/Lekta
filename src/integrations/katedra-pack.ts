/**
 * Katedra coach-pack: kompaktna, informativna projekcija Lektinih verificiranih profila
 * za sestrinski proizvod Katedra (AI coach za pisanje). Vidi CLAUDE.md "Lekta nikad ne
 * generira niti ne prepravlja sadrzaj rada": ovo je JEDNOSMJERAN izvoz (Lekta -> Katedra),
 * cisto informativan, nikad autoritativan. Katedra ne smije tvrditi formalnu uskladenost
 * na temelju ovog paketa, mjerodavna provjera ostaje Lekta.
 *
 * Cista funkcija namjerno: koristi je i scripts/generate-katedra-pack.mts (pisanje na disk)
 * i tests/katedra-pack.test.ts (drift guard), bez duplicirane logike.
 */
import type { CatalogInstitution, VerifiedProfile } from '../profiles/profile-schema';
import { compileEffectiveRules } from '../profiles/rule-compiler';

export const KATEDRA_PACK_SCHEMA_VERSION = 1;

/** Profili u ovim statusima idu u pack; ostali (research/generic) nemaju dovoljno
 * potvrdenih pravila da vrijedi izvoziti ih kao coach-podatak. */
const PACK_STATUSES = new Set(['verified', 'partial']);

export interface KatedraPackProfile {
  id: string;
  unitId: string;
  label: string;
  status: string;
  workTypes: string[];
  verifiedAt?: string;
  citation?: unknown;
  wordMin?: number;
  wordMax?: number;
  pageMin?: number;
  pageMax?: number;
  /** Opseg u znakovima s razmacima (rules.charMin/charMax), kad ga profil navodi tako. */
  charMin?: number;
  charMax?: number;
  minReferences?: number;
  font?: unknown;
  size?: unknown;
  spacing?: unknown;
  /** Margine u cm iz rules.margins, samo kad su sve četiri strane broj. */
  margins?: { top: number; right: number; bottom: number; left: number };
  justify?: true;
  /** Shema brojeva stranica: od Uvoda, ili rimski prije Uvoda i arapski od Uvoda. */
  pageNumbering?: 'od-uvoda' | 'rimski-pa-arapski';
  /** Velicina slova fusnote u pt iz rules.footnoteSize. */
  footnoteSize?: number;
  /** Naslovnica: obvezni retci (rules.titlePageRequirements bez mjesta i godine), raspored i obvezan mentor. */
  titlePage?: { lines?: string[]; typography?: string; mentorRequired?: true };
  sections?: string[];
  /**
   * Pravila za pisanje sadrzaja iz profila (ne forma dokumenta): kljucne rijeci, sazetak, dubina numeracije
   * naslova, stranica uz citat, datum pristupa mreznom izvoru, izvor uz prikaz, jezik rada, pravne fusnote,
   * brojanje fusnota u opsegu i polozaj natpisa. Samo polja koja profil stvarno navodi.
   */
  writing?: KatedraPackWriting;
  /** Nepotpisani nacrti iz uputa fakulteta (samo kljucevi koje potpisani sloj nema); ne boduju se. */
  draft?: { citation?: string; wordMin?: number; wordMax?: number; pageMin?: number; pageMax?: number; charMin?: number; charMax?: number; minReferences?: number; sections?: string[]; writing?: Partial<KatedraPackWriting> };
  facts?: string[];
  manualChecks?: string[];
  submissionFacts?: string[];
  sources?: Array<{ t: string; u: string }>;
}

export interface KatedraPackWriting {
  keywords?: { min?: number; max?: number };
  abstractMaxWords?: { hr?: number; en?: number };
  bilingualAbstract?: true;
  headingMaxLevel?: number;
  quoteLocator?: true;
  accessDate?: true;
  displaySources?: true;
  language?: string;
  legalFootnotes?: true;
  footnotesInWordCount?: true;
  captions?: { table?: 'above' | 'below'; figure?: 'above' | 'below' };
}

export interface KatedraPackUnit {
  id: string;
  name: string;
  inst?: string;
  profiles: string[];
}

export interface KatedraPack {
  meta: {
    schemaVersion: number;
    source: string;
    counts: { units: number; profiles: number };
    statusLabels: Record<string, string>;
    note: string;
  };
  units: KatedraPackUnit[];
  profiles: KatedraPackProfile[];
}

function trim<T>(arr: T[] | undefined, n: number): T[] | undefined {
  return Array.isArray(arr) ? arr.slice(0, n) : undefined;
}

function packMargins(m: unknown): KatedraPackProfile['margins'] {
  if (!m || typeof m !== 'object') return undefined;
  const r = m as Record<string, unknown>;
  const sides = ['top', 'right', 'bottom', 'left'] as const;
  if (!sides.every((s) => typeof r[s] === 'number' && Number.isFinite(r[s]))) return undefined;
  return { top: r.top as number, right: r.right as number, bottom: r.bottom as number, left: r.left as number };
}

function packPageNumbering(r: Record<string, any>): KatedraPackProfile['pageNumbering'] {
  if (r.checkPageNumberScheme === true) return 'rimski-pa-arapski';
  if (r.checkPageNumberStartAtIntro === true) return 'od-uvoda';
  return undefined;
}

function packFootnoteSize(v: unknown): number | undefined {
  const n = Array.isArray(v) ? v[0] : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

/** Retci naslovnice koje profil trazi, bez "mjesto i godina" (to Katedra slaze sama). */
function packTitlePage(r: Record<string, any>): KatedraPackProfile['titlePage'] {
  const lines = (Array.isArray(r.titlePageRequirements) ? r.titlePageRequirements : [])
    .map((req: any) => (typeof req?.label === 'string' ? req.label.trim() : ''))
    .filter((label: string) => label && !/\bi godin/i.test(label));
  const out = clean({
    lines: lines.length ? lines : undefined,
    typography: typeof r.titlePageTypography === 'string' ? r.titlePageTypography : undefined,
    mentorRequired: r.titleMentorRequired === true ? (true as const) : undefined,
  });
  return Object.keys(out).length ? out : undefined;
}

const posInt = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined);
const position = (v: unknown): 'above' | 'below' | undefined => (v === 'above' || v === 'below' ? v : undefined);

/** Pravila za pisanje sadrzaja (vidi KatedraPackProfile.writing); undefined kad profil nijedno ne navodi. */
export function packWriting(r: Record<string, any>): KatedraPackWriting | undefined {
  const keywords = clean({ min: posInt(r.keywordMin), max: posInt(r.keywordMax) });
  const abstract = clean({ hr: posInt(r.abstractMaxWordsHr ?? r.abstractMaxWords), en: posInt(r.abstractMaxWordsEn) });
  const captionRules = r.elementCaptionRules?.captionPosition ?? {};
  const captions = clean({ table: position(captionRules.table), figure: position(captionRules.figure) });
  const headingMax = posInt(r.maxDecimalLevels) ?? posInt(r.headingRules?.maxLevel);
  const out = clean({
    keywords: Object.keys(keywords).length ? keywords : undefined,
    abstractMaxWords: Object.keys(abstract).length ? abstract : undefined,
    bilingualAbstract: r.requireBilingualAbstracts === true ? (true as const) : undefined,
    headingMaxLevel: headingMax,
    quoteLocator: r.quoteLocatorRequired === true ? (true as const) : undefined,
    accessDate: r.accessDate === true ? (true as const) : undefined,
    displaySources: r.requireElementSources === true ? (true as const) : undefined,
    language: typeof r.documentLanguage === 'string' && r.documentLanguage ? r.documentLanguage : undefined,
    legalFootnotes: r.legalFootnoteProfile === true ? (true as const) : undefined,
    footnotesInWordCount: typeof r.wordCountMode === 'string' && /footnote/.test(r.wordCountMode) ? (true as const) : undefined,
    captions: Object.keys(captions).length ? captions : undefined,
  });
  return Object.keys(out).length ? (out as KatedraPackWriting) : undefined;
}

/**
 * Nacrti pravila (status `draft`) koje jos nitko nije potpisao. Analiza ih ne cita i ne boduju se;
 * paket ih nosi odvojeno kao `draft`, samo za kljuceve koje potpisani sloj nema, da Katedra moze
 * pisati prema uputama fakulteta uz jasnu oznaku da pravilo nije potvrdeno.
 */
function packDraft(p: VerifiedProfile, signed: Record<string, unknown>): Record<string, unknown> | undefined {
  const drafts = ((p as { ruleEntries?: Array<Record<string, unknown>> }).ruleEntries ?? []).filter((e) => e.status === 'draft');
  if (!drafts.length) return undefined;
  const r = compileEffectiveRules({ id: p.id, rules: {}, ruleEntries: drafts.map((e) => ({ ...e, status: 'advisory' })) } as never) as Record<string, any>;
  const out: Record<string, unknown> = clean({
    citation: typeof r.recommendedCitation === 'string' ? r.recommendedCitation : undefined,
    wordMin: r.wordMin,
    wordMax: r.wordMax,
    pageMin: r.pageMin,
    pageMax: r.pageMax,
    charMin: r.charMin,
    charMax: r.charMax,
    minReferences: r.minReferences,
    sections: trim((r.requiredSections ?? []).map((s: any) => s.label), 12),
  });
  // Opseg je jedna cjelina: ako potpisani sloj ima bilo koju granicu, nacrt opsega se ne nosi.
  const signedScope = ['wordMin', 'wordMax', 'pageMin', 'pageMax', 'charMin', 'charMax'].some((k) => signed[k] != null);
  for (const k of Object.keys(out)) {
    if (signed[k] != null || (signedScope && /^(word|page|char)(Min|Max)$/.test(k))) delete out[k];
  }
  const writing = packWriting(r);
  const signedWriting = (signed.writing ?? {}) as Record<string, unknown>;
  if (writing) {
    const rest = Object.fromEntries(Object.entries(writing).filter(([k]) => signedWriting[k] == null));
    if (Object.keys(rest).length) out.writing = rest;
  }
  return Object.keys(out).length ? out : undefined;
}

function clean<T extends Record<string, unknown>>(o: T): T {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0)),
  ) as T;
}

export function buildKatedraPack(
  profiles: VerifiedProfile[],
  catalog: CatalogInstitution[],
  statusLabels: Record<string, { label: string }>,
): KatedraPack {
  const unitName = new Map<string, { name: string; inst: string }>();
  for (const inst of catalog) {
    for (const u of inst.units) unitName.set(u.id, { name: u.name, inst: inst.name });
  }

  const packProfiles: KatedraPackProfile[] = profiles
    .filter((p) => PACK_STATUSES.has(p.status))
    .map((p) => {
      // Slozena pravila (rules + potpisani ruleEntries), isto sto analiza dobiva; nacrti ostaju inertni.
      const r = compileEffectiveRules(p as never) as Record<string, any>;
      const base: Record<string, unknown> = clean({
        id: p.id,
        unitId: p.unitId,
        label: p.profileLabel,
        status: p.status,
        workTypes: p.workTypes,
        verifiedAt: p.verifiedAt,
        // Popis dopustenih stilova nije jedan stil: Katedra tada ne bira, pa ga paket ne nosi.
        citation: typeof r.recommendedCitation === 'string' ? r.recommendedCitation : undefined,
        wordMin: r.wordMin,
        wordMax: r.wordMax,
        pageMin: r.pageMin,
        pageMax: r.pageMax,
        charMin: r.charMin,
        charMax: r.charMax,
        minReferences: r.minReferences,
        font: Array.isArray(r.font) ? r.font[0] : r.font,
        size: Array.isArray(r.size) ? r.size[0] : r.size,
        spacing: r.spacing,
        margins: packMargins(r.margins),
        justify: r.justify === true ? true : undefined,
        pageNumbering: packPageNumbering(r),
        footnoteSize: packFootnoteSize(r.footnoteSize),
        titlePage: packTitlePage(r),
        sections: trim((r.requiredSections ?? []).map((s: any) => s.label), 12),
        writing: packWriting(r),
        facts: trim(p.facts, 8),
        manualChecks: trim(r.manualChecks, 8),
        submissionFacts: trim(p.submissionFacts, 4),
        sources: trim((p.sources ?? []).map((s) => ({ t: s.title, u: s.url })), 5),
      });
      const draft = packDraft(p, base);
      return (draft ? { ...base, draft } : base) as unknown as KatedraPackProfile;
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const unitsInPack = [...new Set(packProfiles.map((p) => p.unitId))].sort();
  const units: KatedraPackUnit[] = unitsInPack.map((id) =>
    clean({
      id,
      name: unitName.get(id)?.name ?? id.toUpperCase(),
      inst: unitName.get(id)?.inst,
      profiles: packProfiles.filter((p) => p.unitId === id).map((p) => p.id),
    }) as unknown as KatedraPackUnit,
  );

  return {
    meta: {
      schemaVersion: KATEDRA_PACK_SCHEMA_VERSION,
      source: 'lekta data/profiles/verified-profiles.json',
      counts: { units: units.length, profiles: packProfiles.length },
      statusLabels: Object.fromEntries(Object.entries(statusLabels).map(([k, v]) => [k, v.label])),
      note: 'Katedra coach-pack. Pravila su informativni sazetak, mjerodavna provjera je Lekta.',
    },
    units,
    profiles: packProfiles,
  };
}
