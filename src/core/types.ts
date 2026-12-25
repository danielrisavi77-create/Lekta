// L1 (DAN-1629): javni ugovor zajednicke jezgre. Model dokumenta neovisan o Wordu: Lekta ga gradi iz .docx
// odlomaka (from-paragraphs.ts), Ductura iz editora. Provjere u ovom direktoriju citaju samo ovaj model i ne
// znaju za OOXML, DOM, workere ni Supabase (gard: tests/l1-core-granica.test.ts, tsconfig.core.json).

export type CoreBlockKind = 'heading' | 'paragraph' | 'list' | 'quote' | 'table' | 'figure';

export type CoreBlock = {
  /** Polozaj medju blokovima dokumenta. Stabilan za jedno citanje; njime nalaz pokazuje na tekst. */
  readonly index: number;
  readonly kind: CoreBlockKind;
  readonly text: string;
  /** Razina naslova, od 1 navise. Samo na `heading`. */
  readonly level?: number;
  /** Word sam ispisuje broj ispred bloka; u `text` ga tada nema. */
  readonly numbered?: boolean;
};

/** Navod: izvor na koji pokazuje, u bloku koji ga sadrzi. */
export type CoreCitation = { readonly block: number; readonly sourceId: string };
/** Jedan izvor s popisa literature, s oznakom koju sucelje prikazuje. */
export type CoreSource = { readonly id: string; readonly label: string };

/** `citations` i `sources` izostaju kad ih citac nije skupio; tada se citaju kao prazni. */
export type CoreDoc = {
  readonly blocks: readonly CoreBlock[];
  readonly citations?: readonly CoreCitation[];
  readonly sources?: readonly CoreSource[];
};

/** Sto fakultet trazi. `null` ili prazno znaci "nije trazeno", nikad "u redu". */
export type CoreRules = {
  readonly wordMin: number | null;
  readonly wordMax: number | null;
  readonly requiredSections: readonly string[];
  /** Najdublja dopustena razina naslova; Lektin zadani je 3. */
  readonly maxHeadingLevel?: number;
  /** Provjere cjeline rada (L10); `false` iskljucuje provjeru. */
  readonly announcements?: boolean;
  readonly unreferencedElements?: boolean;
  readonly elementNumbering?: boolean;
  readonly conclusionSources?: boolean;
};

export type CoreArea = 'headings' | 'sections' | 'scope' | 'contents' | 'elements' | 'consistency' | 'references' | 'announcements';
export type CoreStatus = 'ok' | 'deviation' | 'info' | 'none';

/** Jedan nalaz. `id` imenuje slucaj, `values` pune recenicu u sucelju, `block` pokazuje na tekst. */
export type CoreFinding = {
  readonly area: CoreArea;
  readonly id: string;
  readonly status: CoreStatus;
  readonly values: Readonly<Record<string, string | number>>;
  readonly block?: number;
};

export type CoreReport = {
  readonly findings: readonly CoreFinding[];
  readonly deviations: number;
};
