/**
 * ODLUKE O NALAZIMA ("Označi kao provjereno", "Zanemari uz razlog") koje prezive osvjezavanje.
 *
 * Do 2026-12-22 su zivjele samo u mapi u memoriji, pa ih je brisalo osvjezavanje stranice i svako
 * ponovno ucitavanje istog rada.
 *
 * VEZANJE. Zapis se veze uz otisak dokumenta (isti `computeFingerprint` koji koristi povijest) i uz
 * IDENTITET nalaza: `check.id` plus otisak onoga sto je izmjereno. Kad se nalaz promijeni (druga
 * mjera, drugi profil, drugi opseg), otisak se ne poklapa i odluka se NE vraca: student je
 * potvrdio ono sto je vidio, a ne ono sto ce tek pisati.
 *
 * PRIVATNOST I BRISANJE. Pohrana je lokalna povijest (`safeStorageGet/Set`) i dijeli njezina
 * pravila: odluke postoje samo za dokument koji je u povijesti, pa ih brise brisanje zapisa,
 * brisanje cijele povijesti i isti limit zapisa (`pruneFindingDecisions`). Razlog je studentov
 * osobni tekst i ne ulazi ni u jedan izvoz, dogadjaj ni zahtjev. Naslov rada se ne sprema ponovno,
 * sprema se samo sazeti otisak.
 */
import { computeFingerprint } from '../fingerprint/fingerprint';
import { STORAGE_KEYS, safeStorageGet, safeStorageSet } from '../shared/browser-storage';
import { buildFindingViewModels, type FindingResultInput, type FindingSessionState, type FindingViewModel } from './finding-view-model';

export interface DecisionResult extends FindingResultInput {
  demo?: boolean;
  documentStructure?: { title?: string | null; author?: string | null; headings?: Array<{ level: number; text: string }> };
  preview?: { paragraphs?: Array<{ text?: string }> };
  details?: FindingResultInput['details'] & { profileDefinitionId?: string | null };
}

interface StoredDecision { status: 'confirmed' | 'ignored'; reason?: string }
type StoredDocuments = Record<string, Record<string, StoredDecision>>;

/** FNV-1a s dva sjemena (64 bita): dovoljno za razlikovanje, bez spremanja izvornog teksta. */
function digest(text: string): string {
  const krug = (seed: number): string => {
    let h = seed;
    for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(36);
  };
  return `${krug(0x811c9dc5)}${krug(0x9e3779b9)}`;
}

/**
 * Kljuc dokumenta, ili `null` kad se rad nema po cemu prepoznati (tada se odluke ne spremaju).
 * Bez naslova i s manje od dva naslova poglavlja strukturni otisak je isti za svaki takav rad, pa
 * bi odluka jednog rada zavrsila na drugome; tada se uzima otisak teksta iz pregleda.
 */
export function documentKey(result: DecisionResult | null | undefined): string | null {
  if (!result || result.demo) return null;
  const s = result.documentStructure;
  const headings = s?.headings ?? [];
  if (s?.title && headings.length >= 2) {
    return `s:${digest(JSON.stringify(computeFingerprint({ title: s.title, author: s.author ?? null, headings })))}`;
  }
  const tekst = (result.preview?.paragraphs ?? []).map((p) => p.text ?? '').join('\n');
  return tekst.trim() ? `t:${digest(tekst)}` : null;
}

/** Kljuc svakog nalaza u rezultatu; jednaki nalazi dobivaju redni broj da se ne pomijesaju. */
function findingKeys(result: DecisionResult, findings: readonly FindingViewModel[]): Map<string, string> {
  const vidjeno = new Map<string, number>();
  const out = new Map<string, string>();
  for (const f of findings) {
    const sto = digest(JSON.stringify([
      result.details?.profileDefinitionId ?? null, f.severity, f.explanation, f.measured ?? null, f.scope,
    ]));
    const base = `${f.checkId ?? f.id}|${sto}`;
    const n = vidjeno.get(base) ?? 0;
    vidjeno.set(base, n + 1);
    out.set(f.id, n ? `${base}|${n}` : base);
  }
  return out;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function readAll(): StoredDocuments {
  const raw: unknown = safeStorageGet(STORAGE_KEYS.findingDecisions, {});
  const out: StoredDocuments = {};
  if (!isRecord(raw)) return out;
  for (const [doc, zapisi] of Object.entries(raw)) {
    if (!isRecord(zapisi)) continue;
    const valjani: Record<string, StoredDecision> = {};
    for (const [key, d] of Object.entries(zapisi)) {
      if (!isRecord(d)) continue;
      if (d.status === 'confirmed') valjani[key] = { status: 'confirmed' };
      else if (d.status === 'ignored' && typeof d.reason === 'string' && d.reason) valjani[key] = { status: 'ignored', reason: d.reason };
    }
    if (Object.keys(valjani).length) out[doc] = valjani;
  }
  return out;
}

/** Puni mapu stanja iz pohrane za SVJEZ rezultat. Stanje prethodne analize se uvijek odbacuje. */
export function restoreFindingDecisions(states: Map<string, FindingSessionState>, result: DecisionResult): void {
  states.clear();
  const doc = documentKey(result);
  const zapisi = doc ? readAll()[doc] : undefined;
  if (!zapisi) return;
  for (const [id, key] of findingKeys(result, buildFindingViewModels(result))) {
    const d = zapisi[key];
    if (d) states.set(id, d.status === 'ignored' ? { status: 'ignored', ignoredReason: d.reason } : { status: 'confirmed' });
  }
}

/** Zapisuje odluku (`null` je povlaci) u mapu ekrana i u lokalnu povijest. */
export function decideFinding(
  states: Map<string, FindingSessionState>, result: DecisionResult, id: string, state: FindingSessionState | null,
): void {
  if (state) states.set(id, state); else states.delete(id);
  const doc = documentKey(result);
  const key = doc && findingKeys(result, buildFindingViewModels(result)).get(id);
  if (!doc || !key) return;
  const all = readAll();
  const zapisi = { ...all[doc] };
  if (state?.status === 'confirmed') zapisi[key] = { status: 'confirmed' };
  else if (state?.status === 'ignored' && state.ignoredReason) zapisi[key] = { status: 'ignored', reason: state.ignoredReason };
  else delete zapisi[key];
  if (Object.keys(zapisi).length) all[doc] = zapisi; else delete all[doc];
  safeStorageSet(STORAGE_KEYS.findingDecisions, all);
}

/** Odluke zive tocno dok zivi zapis u povijesti: brisanje, praznjenje i limit povijesti brisu i njih. */
export function pruneFindingDecisions(history: ReadonlyArray<{ documentKey?: string | null }>): void {
  const zadrzi = new Set(history.map((x) => x.documentKey).filter(Boolean));
  const all = readAll();
  const ostaje = Object.fromEntries(Object.entries(all).filter(([doc]) => zadrzi.has(doc)));
  if (Object.keys(ostaje).length !== Object.keys(all).length) safeStorageSet(STORAGE_KEYS.findingDecisions, ostaje);
}
