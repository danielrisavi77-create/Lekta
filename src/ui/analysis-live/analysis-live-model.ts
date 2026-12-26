/**
 * ANALIZA UZIVO (ALIGNMENT Z33, varijanta A): MODEL, bez DOM-a.
 *
 * Predlozak (`design/templates/analysis/Analysis.dc.html`) vrti izmisljen rad s izmisljenih sest
 * nalaza na tajmeru. Ovdje ne smije nista od toga. Ekran postoji SAMO dok analiza stvarno traje i
 * crta ono sto motor tada zna: prag faze i recenicu (osam `onProgress` poziva u
 * `src/analysis/analyze-docx.ts`). Redak provjere postaje ● kad motor UDJE u fazu u kojoj se ta
 * provjera racuna, i ostaje ● dok rezultat ne stigne: dok rezultata nema, nitko ne zna je li ✓ ili
 * ✗. Nalaza, brojki, ocjene i presude ovdje nema.
 *
 * OTKRIVANJE REZULTATA JE UKLONJENO (vlasnik 2026-12-24, ima prednost pred F31 a): cim analiza
 * zavrsi, ekran rezultata preuzima odmah. Rezultat vise nikad ne ceka na animaciju.
 *
 * NEMA PROCJENE PREOSTALOG VREMENA. Motor je ne daje (pragovi faza nisu mjera vremena, vidi
 * `progress-scan.ts`), pa se umjesto "još oko N s" ispisuje motorova recenica faze. Odstupanje je
 * zapisano kao F stavka u `docs/agents/orchestrator-backlog.md`.
 */
import { buildVisualResultModel, type VisualResultInput } from '../results/visual-result-model';
import { pluralHr } from '../../shared/plural-hr';

/** Osam redaka provjere, doslovno iz predloska, i prag faze motora u kojoj se racunaju. */
const ROWS = [
  { label: 'Font i veličina', pct: 35 },
  { label: 'Margine', pct: 35 },
  { label: 'Prored', pct: 35 },
  { label: 'Uvlaka i poravnanje', pct: 35 },
  { label: 'Brojevi stranica', pct: 52 },
  { label: 'Naslovi i sadržaj', pct: 52 },
  { label: 'Citati i literatura', pct: 68 },
  { label: 'Opseg', pct: 52 },
] as const;

export interface LiveFrame {
  statusLine: string;
  rows: Array<{ label: string; icon: '○' | '●'; state: 'pending' | 'active' }>;
}

/** Stanje dok analiza traje: samo prag faze motora. */
export function readingFrame(pct: number): LiveFrame {
  const value = Number.isFinite(pct) ? pct : 0;
  return {
    statusLine: `PROVJERA 0 / ${ROWS.length}`,
    rows: ROWS.map((r) => (value >= r.pct ? { label: r.label, icon: '●', state: 'active' } : { label: r.label, icon: '○', state: 'pending' })),
  };
}

/** Tijelo obavijesti "Provjera je gotova" iz stvarnog rezultata; nista se ne izmislja. */
export function doneText(result: unknown): string {
  const model = buildVisualResultModel((result && typeof result === 'object' ? result : {}) as VisualResultInput);
  const n = model.findings.document.filter((f) => f.status !== 'ignored').length;
  const score = model.score.kind === 'scored' ? `ocjena ${Math.round(model.score.value)}, ` : '';
  return `Provjera je gotova: ${score}${n} ${pluralHr(n, ['nalaz', 'nalaza', 'nalaza'])}.`;
}
