/**
 * TEHNICKA SPREMNOST ZA PREDAJU: tri kartice (dokument, datoteke, postupak) i ukupna ocjena.
 *
 * U nacinu "Samo dokument" postupak nema nijedne stavke, pa je prazan popis nepotvrdjenih obveza
 * do 2026-12-22 davao "Postupak: SPREMNO, sve ručno potvrđeno", iako nitko nista nije potvrdio.
 * Prazan popis nije potvrda: takav postupak je `unchecked` i ekran to kaze.
 */
import { escapeHtml } from '../utils/helpers';

export type GateStatus = 'ready' | 'conditional' | 'blocked' | 'unchecked';

export interface GateAssessment {
  overall: GateStatus;
  blueprint: { phase: string };
  document: { status: GateStatus; errors: number };
  files: { status: GateStatus; blockers: readonly string[]; warnings: readonly string[] };
  procedure: { status: GateStatus; incomplete: readonly unknown[] };
}

export function statusLabel(status: GateStatus): string {
  return status === 'ready' ? 'SPREMNO' : status === 'conditional' ? 'TREBA POTVRDITI'
    : status === 'unchecked' ? 'NIJE PROVJERENO' : 'NIJE SPREMNO';
}

/** Postupak je spreman samo kad ima obveza i sve su potvrdjene. */
export function procedureStatus(items: readonly unknown[], incomplete: readonly unknown[]): GateStatus {
  return !items.length ? 'unchecked' : incomplete.length ? 'conditional' : 'ready';
}

const FAZE: Record<string, string> = { document: 'dokument', before: 'prije obrane', after: 'nakon obrane', full: 'cijeli paket' };

function overallText(a: GateAssessment): string {
  if (a.overall === 'blocked') return 'Postoji barem jedan blokirajući problem u dokumentu ili paketu datoteka.';
  if (a.procedure.status === 'unchecked') return 'Provjeren je samo dokument. Datoteke za predaju i postupak nisu provjereni; za njih odaberi fazu predaje.';
  if (a.overall === 'conditional') return 'Dokument ili datoteke nemaju blokirajuću pogrešku, ali ostaju ručne ili neizvjesne stavke.';
  return 'Svi provjerljivi tehnički uvjeti prolaze, a ručne obveze su označene kao ispunjene. Ovo nije potvrda prihvaćanja rada, ocjene ni odluke mentora.';
}

export function submissionGateHtml(a: GateAssessment): string {
  const samoDokument = a.procedure.status === 'unchecked';
  const kartica = (naziv: string, status: GateStatus, opis: string): string =>
    `<article class="gate-card ${status}"><span>${naziv}</span><b>${statusLabel(status)}</b><small>${opis}</small></article>`;
  const datoteke = a.files.blockers.length ? `${a.files.blockers.length} blokirajućih stavki`
    : a.files.warnings.length ? `${a.files.warnings.length} neizvjesnih stavki`
      : samoDokument ? 'provjeren je samo Word dokument' : 'paket datoteka prolazi';
  const postupak = samoDokument ? 'postupak predaje nije dio ove provjere'
    : a.procedure.incomplete.length ? `${a.procedure.incomplete.length} nepotvrđenih obveza` : 'sve ručno potvrđeno';
  return `<div class="gate-hero ${a.overall}"><div><h3>Tehnička spremnost ${samoDokument ? 'dokumenta' : 'za predaju'}: ${statusLabel(a.overall)}</h3><p>${escapeHtml(overallText(a))}</p></div>`
    + `<span class="gate-badge">Faza: ${escapeHtml(FAZE[a.blueprint.phase] ?? a.blueprint.phase)}</span></div><div class="gate-grid">`
    + kartica('Dokument', a.document.status, a.document.errors ? `${a.document.errors} kritičnih upozorenja` : 'bez kritičnih upozorenja')
    + kartica('Datoteke', a.files.status, datoteke)
    + kartica('Postupak', a.procedure.status, postupak)
    + '</div>';
}
