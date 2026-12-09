/**
 * T57: mjera brzine analize. Cista logika (percentili, kalibracija, ratchet) i mjerenje nad fiksnim
 * skupom sinteticki izradjenih fixtura (tests/fixtures/docx-authored, "synthetic": true; samo za
 * mjerenje, nikad izvor pravila). Ne mijenja analizator.
 *
 * Buka CI-ja: apsolutne milisekunde ovise o stroju, pa se ratchet mjeri RELATIVNO. U istom prolazu
 * mjeri se kalibracijski posao (fiksni CPU posao bez ikakvog Lekta koda), a gard usporeduje omjer
 * `p95 dokumenta / kalibracija`. Sporiji stroj usporava oba, pa omjer ostaje priblizno stalan.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Fiksni uzorak: neuredan i uskladjen rad, razni fakulteti i vrste rada (nakon sidecara s profilom). */
export const SPEED_FIXTURES = [
  'fsb--article--diplomski--neuredan',
  'fpzg--final--prijediplomski--uskladjen',
  'effectus--seminar--diplomski--neuredan',
  'ffzg--graduate--diplomski--neuredan',
  'algebra--specialist--poslijediplomski--uskladjen',
  'arh--doctoral--poslijediplomski--neuredan',
] as const;

export interface SpeedOptions {
  /** Ponavljanja po dokumentu (prvo, zagrijavajuce, se ne racuna). */
  runs: number;
  /** Umjetno usporenje u ms po analizi (negativna kontrola); 0 = bez. */
  slowMs?: number;
  /** Ogranici na ove fixture (zadano SPEED_FIXTURES). */
  only?: readonly string[];
}

export interface DocStats { id: string; samples: number; p50: number; p95: number; max: number; ratioP95: number }
export interface SpeedReport {
  runs: number;
  calibrationMs: number;
  docs: DocStats[];
  total: { samples: number; p50: number; p95: number; ratioP95: number };
}

/** Percentil metodom najblizeg ranga; prazan niz je greska (djelomican broj nije rezultat). */
export function percentile(values: readonly number[], p: number): number {
  if (!values.length) throw new Error('percentil praznog uzorka');
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Kalibracija: fiksni deterministicki CPU posao, najmanje od devet mjerenja (otpornost na buku). */
export function calibrate(): number {
  let best = Infinity;
  for (let k = 0; k < 9; k++) {
    const t0 = performance.now();
    const a: string[] = [];
    for (let i = 0; i < 60000; i++) a.push(`k${(i * 7919) % 60013}-${i}`);
    a.sort();
    const back = JSON.parse(JSON.stringify(a)) as string[];
    if (back.length !== a.length) throw new Error('kalibracija pokvarena');
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}

function busyWait(ms: number) {
  const end = performance.now() + ms;
  while (performance.now() < end) { /* namjerno usporenje */ }
}

export async function measureSpeed(root: string, opts: SpeedOptions): Promise<SpeedReport> {
  if (!Number.isInteger(opts.runs) || opts.runs < 2) throw new Error('runs mora biti cijeli broj >= 2');
  (await import('../src/docx/xml-dom-install.ts')).installXmlDomParser();
  const { analyzeFixture } = await import('../src/analysis/golden-entry.ts');
  const dir = join(root, 'tests', 'fixtures', 'docx-authored');
  const ids = opts.only ?? SPEED_FIXTURES;
  const calibrationMs = calibrate();
  const docs: DocStats[] = [];
  const all: number[] = [];
  for (const id of ids) {
    const bytes = readFileSync(join(dir, `${id}.docx`));
    const side = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8')) as { profileId?: string | null; synthetic?: boolean };
    if (side.synthetic !== true) throw new Error(`${id}: fixture nije sinteticki (samo sinteticki sluze mjerenju)`);
    const file = () => new File([bytes], `${id}.docx`);
    const run = async () => {
      const t0 = performance.now();
      const r = await analyzeFixture(file(), side.profileId ? { profileId: side.profileId } : {});
      if (opts.slowMs) busyWait(opts.slowMs);
      const dt = performance.now() - t0;
      if (!r || !Array.isArray(r.checks) || r.checks.length === 0) throw new Error(`${id}: analiza nije vratila provjere`);
      return dt;
    };
    await run(); // zagrijavanje (JIT, lazy moduli), ne racuna se
    const t: number[] = [];
    for (let i = 0; i < opts.runs; i++) t.push(await run());
    all.push(...t);
    const p95 = percentile(t, 95);
    docs.push({ id, samples: t.length, p50: round(percentile(t, 50)), p95: round(p95), max: round(Math.max(...t)), ratioP95: round(p95 / calibrationMs) });
  }
  const p95 = percentile(all, 95);
  return { runs: opts.runs, calibrationMs: round(calibrationMs), docs, total: { samples: all.length, p50: round(percentile(all, 50)), p95: round(p95), ratioP95: round(p95 / calibrationMs) } };
}

export interface SpeedBaseline { docs: Record<string, number>; total: number }
export interface SpeedTolerance { perDoc: number; total: number }
/** Tolerancije: pojedinacni dokument je bucniji od zbroja, pa mu je prag siri. */
export const DEFAULT_TOLERANCE: SpeedTolerance = { perDoc: 1.75, total: 1.5 };

/** Popis prekoracenja (prazan je cisto). Identitet je id dokumenta, ne zbroj. */
export function speedProblems(report: SpeedReport, baseline: SpeedBaseline, tol: SpeedTolerance = DEFAULT_TOLERANCE): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const d of report.docs) {
    seen.add(d.id);
    const b = baseline.docs[d.id];
    if (b === undefined) { out.push(`${d.id}: nema bazne vrijednosti`); continue; }
    if (d.ratioP95 > b * tol.perDoc) out.push(`${d.id}: omjer p95 ${d.ratioP95} > ${round(b * tol.perDoc)} (baza ${b} x ${tol.perDoc})`);
  }
  for (const id of Object.keys(baseline.docs)) if (!seen.has(id)) out.push(`${id}: nije izmjeren`);
  if (report.total.ratioP95 > baseline.total * tol.total) out.push(`ukupno: omjer p95 ${report.total.ratioP95} > ${round(baseline.total * tol.total)} (baza ${baseline.total} x ${tol.total})`);
  return out;
}

export function baselineFrom(report: SpeedReport): SpeedBaseline {
  return { docs: Object.fromEntries(report.docs.map((d) => [d.id, d.ratioP95])), total: report.total.ratioP95 };
}
