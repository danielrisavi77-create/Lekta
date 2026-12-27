import { isRuleScored } from '../verification/verification-gate';
import { mergeDraftSources, type AggregatedDraftFile, type FanoutDraftFile } from './drafts-merge';
import type { SourceIndex, ServedEvidenceEntry } from './profile-rules-contract.ts';

/**
 * PROJEKCIJA DOKAZA IZ AUTORSKIH DRAFTOVA U ISPORUCIVI OBLIK.
 *
 * Do sada je vrijedila odredba zapisana u `supabase/functions/profile-rules/index.ts`:
 * "Evidence (drafts/ledger) NIKAD nije u artefaktu". Vlasnik ju je 2026-09-03 izricito promijenio,
 * nakon sto su mu iznesene brojke i protuargumenti; ovaj modul je jedini put kroz koji dokaz sada
 * smije izaci, i namjerno je uzak.
 *
 * DOPUSNI POPIS, NE ZABRANA. Draft unos nosi i modalitet, opseg, autoritet, potpise verifikatora
 * (`verifiedBy`, `reviewedBy`, `confirmedVia`) i kanarince. Zabrana bi propustila svako NOVO polje
 * koje netko sutra doda u draft, i to tiho. Zato se gradi nov objekt sa SEST poznatih polja, a sve
 * ostalo se ne kopira nego ne postoji.
 *
 * STO SE NE ISPORUCUJE I ZASTO:
 *   verifiedBy/reviewedBy/confirmedVia   potpis verifikatora ne mora biti javan; uz to su
 *                                        never-markeri koje klasifikacijski gard trazi u bundleu
 *   kanarinac                            sluzi da se procurio sadrzaj prepozna; isporucen bi
 *                                        prestao biti kanarinac
 *   modality/scope/authority             interna prosudba, ne dokaz; korisniku ne govori nista
 *
 * DOKAZ BEZ ATRIBUCIJE SE ODBACUJE. Citat bez razrijesenog izvora tvrdi vise nego sto zna: pokazao
 * bi doslovan navod a ne bi mogao reci iz kojeg dokumenta dolazi. Takav unos ne izlazi.
 */

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Projiciraj JEDAN draft unos. Vraca `null` kad unos ne nosi potpun dokaz.
 *
 * Potpun znaci: doslovan citat, identitet izvora i izvor razrjesiv u registru. Bilo koje od to
 * troje da nedostaje, dokaz se ne isporucuje; bolje nista nego navod bez uporista.
 */
export function projectEvidenceEntry(entry: unknown, sourceIndex: SourceIndex): ServedEvidenceEntry | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const row = entry as Record<string, unknown>;

  if (row.status !== 'verified' || row.scored === false) return null;
  const quote = text(row.quote);
  if (!quote) return null;

  const ruleId = text(row.ruleId);
  const checkId = text(row.checkId);
  if (!ruleId || !checkId) return null;

  const sourceId = text(row.sourceId);
  const hit = sourceId ? sourceIndex[sourceId] : undefined;
  const title = text(hit?.title);
  const url = text(hit?.url);
  if (!sourceId || !title || !url) return null;

  // Nov objekt, ne `{...row}`: kopiranje sirenja bi vratilo tocno onu klasu curenja koju ovaj
  // modul postoji da sprijeci.
  return {
    ruleId,
    checkId,
    quote,
    sourcePage: text(row.sourcePage) || null,
    sourceId,
    source: { id: sourceId, title, url },
  };
}

/**
 * Slozi mapu `profileId -> dokazi` iz ucitanih draft datoteka.
 *
 * Jednaki prioriteti kao pri sastavljanju pravila. Samostalni zapis samo
 * popunjava prazninu, nikada ne nadjačava skupni zapis iste jedinice.
 */
export function buildEvidenceIndex(
  draftFiles: Array<Record<string, unknown>>,
  sourceIndex: SourceIndex,
  snapshotHashes: ReadonlyMap<string, readonly string[]>,
): Record<string, ServedEvidenceEntry[]> {
  const aggregate: AggregatedDraftFile[] = [];
  const single: FanoutDraftFile[] = [];
  for (const file of draftFiles) {
    if (file?.profiles && typeof file.profiles === 'object' && !Array.isArray(file.profiles)) {
      aggregate.push({ profiles: file.profiles as AggregatedDraftFile['profiles'] });
    } else if (typeof file?.profileId === 'string' && Array.isArray(file.entries)) {
      single.push({ profileId: file.profileId, entries: file.entries });
    }
  }
  const { profiles } = mergeDraftSources(aggregate, single);
  const out: Record<string, ServedEvidenceEntry[]> = {};
  for (const [id, entries] of Object.entries(profiles)) {
    if (!Array.isArray(entries)) continue;
    // Isti odlomak može sadržavati više odredbi. Ne izlaži sporni prored
    // kroz dokaz za font dok se čeka odluka o primjenjivosti.
    const disputed = new Set(entries.filter((e) => e?.status === 'needs-recheck').map((e) => text(e.quote)));
    for (const entry of entries) {
      if (!entry || !isRuleScored(entry) || !text(entry.sourcePage) || disputed.has(text(entry.quote))) continue;
      // Snimka i, kad je ona samo tekst dokumenta, original iz kojeg je izvucena.
      if (!snapshotHashes.get(text(entry.sourceId))?.includes(text(entry.verifiedHash))) continue;
      const row = projectEvidenceEntry(entry, sourceIndex);
      if (row) (out[id] ??= []).push(row);
    }
  }
  return out;
}
