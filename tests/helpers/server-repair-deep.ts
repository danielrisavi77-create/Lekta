/**
 * SERVERSKI PUT POPRAVKA S `deep` (nalaz 1 empirijske revizije, 2026-11-29).
 *
 * Zadani popravak ide preko Edge funkcije `repair-docx`, koja klijentove parametre zamjenjuje
 * pecenima kroz `resolveParams` (src/repair/param-authority.ts). Peceni zapisi za font, velicinu,
 * prored i poravnanje nemaju `deep`, pa je zamjena brisala i opseg: stil se zakrpao, a izravno
 * oblikovanje u odlomcima (ono koje Word pise) ostalo je i nadjacalo ga.
 *
 * Helper vrti isti tok kao Edge funkcija, ali bez mreze: analiza, zadani zahtjevi kakve salje
 * klijent (`buildDefaultRepairRequests`, deep ukljucen kao preklopnik u sucelju), razrjesavanje
 * kroz PRIMLJENU funkciju `resolve` (prava ili mutant), `applyFixers` i ponovna analiza. Vraca
 * popis problema; prazan znaci cisto.
 */
import { analyzeFixture } from '../../src/analysis/golden-entry';
import { applyFixers, type FixerRequest } from '../../src/repair/apply-fixers';
import { buildDefaultRepairRequests } from '../../src/repair/default-selection';
import { buildRepairableItems } from '../../src/ui/repair-items';
import { draftRuleEntriesFor } from '../../src/profiles/drafts-runtime';
import { VERIFIED_PROFILE_REGISTRY } from '../../src/profiles/profile-registry';
import { readZip } from '../../src/repair/zip-codec';
import { buildComposedProfile } from './conformance';
import { buildViolatingDocx } from './violating-docx';
import { documentText } from './closed-loop-runner';

export type Resolve = (
  profileRef: string | null | undefined,
  ruleId: string,
  fixerId: string,
  clientParams: Record<string, unknown>,
) => { params: Record<string, unknown>; source: string };

/**
 * Profili s pecenim zapisom za SVE cetiri osi (font, velicina, prored, poravnanje) i s
 * generatorom koji svaku os stvarno prekrsi (efzg-diplomski otpada: njegov font generator ne kvari).
 */
export const SERVER_DEEP_PROFILES = [
  'fpzg-politologija-diplomski',
  'ffzg-filozofija-diplomski',
  'pravo-integrirani-diplomski',
] as const;

/** Bodovane provjere koje deep mora stvarno popraviti, s kratkim imenom osi za poruke. */
const SERVER_DEEP_AXES: Readonly<Record<string, string>> = {
  'format.font.dominant': 'font',
  'format.size.body': 'velicina',
  'format.spacing.body': 'prored',
  'format.justify.body': 'poravnanje',
};

/** Fixeri tih osi; njihov zahtjev MORA ici profilnim putem, inace test ne mjeri autoritet. */
const AXIS_FIXERS = new Set(['font-fixer', 'line-spacing-fixer', 'alignment-fixer']);

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PART_NAMES = ['word/document.xml', 'word/styles.xml', 'word/settings.xml', 'word/footnotes.xml'];

interface Check { id?: string; title: string; earned?: number; max?: number }

const penalized = (c: Check | undefined): boolean => !!c && (c.max ?? 0) > 0 && (c.earned ?? 0) < (c.max ?? 0);

async function partsOf(bytes: Uint8Array): Promise<string[]> {
  const entries = await readZip(bytes);
  return PART_NAMES.map((n) => {
    const e = entries.find((x) => x.name === n);
    return e ? new TextDecoder().decode(e.data) : '';
  });
}

export async function serverDeepProblems(
  resolve: Resolve,
  profileIds: readonly string[] = SERVER_DEEP_PROFILES,
): Promise<string[]> {
  const problems: string[] = [];
  for (const profileId of profileIds) {
    const entry = VERIFIED_PROFILE_REGISTRY.find((p) => p.id === profileId) as { workTypes?: string[] } | undefined;
    if (!entry) { problems.push(`${profileId}: profil ne postoji`); continue; }
    const workType = entry.workTypes?.[0] ?? 'final';
    const profile = buildComposedProfile({ id: `server-deep:${profileId}`, profileId, workType });
    const { bytes } = await buildViolatingDocx(profile);
    const before = await analyzeFixture(new File([bytes], `${profileId}.docx`, { type: DOCX_MIME }), { profileId, profile });
    const beforeChecks = (before.checks ?? []) as Check[];
    // Gard nije vakuumski: svaka os mora biti PREKRSENA prije popravka.
    for (const [id, axis] of Object.entries(SERVER_DEEP_AXES)) {
      if (!penalized(beforeChecks.find((c) => c.id === id))) problems.push(`${profileId}: ${axis} nije prekrsen prije popravka`);
    }
    const items = buildRepairableItems(before.checks ?? [], profile, draftRuleEntriesFor(profileId));
    const client = buildDefaultRepairRequests(items as never);
    // Isto sto Edge funkcija radi s meta.requests (supabase/functions/repair-docx/index.ts).
    const requests: FixerRequest[] = client.map((r) => {
      const ruleId = String(r.ruleId ?? r.fixerId);
      const resolved = resolve(profileId, ruleId, r.fixerId, (r.params ?? {}) as Record<string, unknown>);
      if (AXIS_FIXERS.has(r.fixerId) && resolved.source !== 'profile') problems.push(`${profileId}: ${ruleId} nije razrijesen profilom`);
      return { fixerId: r.fixerId, ruleId, params: resolved.params } as FixerRequest;
    });
    for (const f of AXIS_FIXERS) {
      if (!requests.some((r) => r.fixerId === f)) problems.push(`${profileId}: nema zahtjeva za ${f}`);
    }
    const applied = await applyFixers(bytes, requests);
    if (applied.integrityFailure != null) { problems.push(`${profileId}: integrityFailure ${String(applied.integrityFailure)}`); continue; }
    if ((await documentText(applied.docxBytes)) !== (await documentText(bytes))) problems.push(`${profileId}: promijenjen tekst rada`);
    const after = await analyzeFixture(new File([applied.docxBytes], `${profileId}-fixed.docx`, { type: DOCX_MIME }), { profileId, profile });
    const afterChecks = (after.checks ?? []) as Check[];
    for (const [id, axis] of Object.entries(SERVER_DEEP_AXES)) {
      if (penalized(afterChecks.find((c) => c.id === id))) problems.push(`${profileId}: ${axis} ostaje nakon serverskog popravka`);
    }
    // Idempotencija: isti zahtjevi nad popravljenim dokumentom su no-op.
    const again = await applyFixers(applied.docxBytes, requests);
    const [p1, p2] = [await partsOf(applied.docxBytes), await partsOf(again.docxBytes)];
    PART_NAMES.forEach((n, i) => { if (p1[i] !== p2[i]) problems.push(`${profileId}: drugi prolaz mijenja ${n}`); });
  }
  return problems;
}
