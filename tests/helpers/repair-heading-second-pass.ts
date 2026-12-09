/**
 * Drugi prolaz `heading-style-fixer`a nakon ponovne analize (audit placenog popravka, 2026-12-09).
 *
 * Pravi put kao u aplikaciji: analiza, zadani zahtjevi, puni `applyFixers`, ponovna analiza
 * popravljenog dokumenta, novi zadani zahtjevi i drugi `applyFixers`. Ugovor: drugi prolaz ne
 * mijenja naslove, a nijedna meta prvog prolaza nije zapis literature.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeFixture, resolveProfile } from '../../src/analysis/golden-entry';
import { buildAllRepairableItems } from '../../src/ui/repair-item-assembly';
import { buildDefaultRepairRequests } from '../../src/repair/default-selection';
import { ensureRepairMapHeavy, repairEntriesFor } from '../../src/profiles/profile-runtime-maps';
import { looksLikeAuthorFirstEntry } from '../../src/repair/heading-style-fixer-guard';
import type { FixerRequest } from '../../src/repair/apply-fixers';

const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export type ApplyFixers = (bytes: Uint8Array, requests: FixerRequest[]) => Promise<{ docxBytes: Uint8Array; changelog: Array<{ fixerId: string }> }>;

export interface SecondPassCase { fixture: string; profileId: string }

async function requestsFor(bytes: Uint8Array, profileId: string, name: string): Promise<FixerRequest[]> {
  const result: any = await analyzeFixture(new File([bytes], name, { type: MIME }), { profileId } as never);
  const items = buildAllRepairableItems({ result, profile: resolveProfile(profileId), entries: repairEntriesFor(profileId), titleTemplate: null } as never);
  return buildDefaultRepairRequests(items);
}

const headingTargets = (requests: FixerRequest[]): Array<{ anchorText?: string }> =>
  ((requests.find((q) => q.fixerId === 'heading-style-fixer')?.params as { targets?: Array<{ anchorText?: string }> } | undefined)?.targets ?? []);

/** Popis problema za jedan fixture; prazan je cisto. */
export async function headingSecondPassProblems(applyFixers: ApplyFixers, c: SecondPassCase): Promise<string[]> {
  await ensureRepairMapHeavy();
  const name = c.fixture.split('/').pop()!;
  const bytes = new Uint8Array(readFileSync(join(ROOT, c.fixture)));
  const first = await requestsFor(bytes, c.profileId, name);
  const problems = headingTargets(first)
    .filter((t) => looksLikeAuthorFirstEntry(String(t.anchorText ?? '')))
    .map((t) => `${name}: zapis literature je meta naslova: ${String(t.anchorText).slice(0, 40)}`);
  const once = await applyFixers(bytes, first);
  const second = await requestsFor(once.docxBytes, c.profileId, `r-${name}`);
  const twice = await applyFixers(once.docxBytes, second);
  if (twice.changelog.some((e) => e.fixerId === 'heading-style-fixer')) {
    problems.push(`${name}: drugi prolaz mijenja naslove (${headingTargets(second).map((t) => String(t.anchorText ?? '').slice(0, 30)).join(' | ')})`);
  }
  return problems;
}
