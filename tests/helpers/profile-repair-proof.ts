/**
 * Strogo mjerenje sest automatskih profilnih osi oblikovanja. Samo njih odabiremo, pa u ovom
 * pokusu NEMA iznimaka od ocuvanja teksta. Strukturni i asistirani zahvati, Word i mrezna
 * isporuka nisu dio dokaza. Ne citamo ruleEntries nacrta umjesto posluzene projekcije.
 */
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { analyzeDocx } from '../../src/analysis/analyze-docx';
import { attachHeadingStructure, type HeadingStructureRules } from '../../src/analysis/heading-structure';
import { AUTO_CHECK_FIXER, dimensionForCheckId } from '../../src/analysis/check-fixer-map';
import { detectPassRegressions } from '../../src/analysis/repair-regression';
import { composeAnalysisProfile } from '../../src/profiles/compose-profile';
import { VERIFIED_PROFILE_REGISTRY } from '../../src/profiles/profile-registry';
import type { RuleEntry, WorkType } from '../../src/profiles/profile-schema';
import type { ProfileRulesServerArtifact } from '../../src/profiles/profile-rules-contract';
import { applyFixers } from '../../src/repair/apply-fixers';
import { defaultSelectedItems } from '../../src/repair/default-selection';
import { checkPackageStructure, inspectDocxParts } from '../../src/repair/package-integrity';
import { resolveRequestParams } from '../../src/repair/param-authority';
import { readZip } from '../../src/repair/zip-codec';
import { buildAllRepairableItems } from '../../src/ui/repair-item-assembly';
import { serverRepairRequest } from '../../src/ui/server-repair-request';
import { repairProofStatus, type ProofScore } from './repair-proof-status';
import { buildViolatingDocx, VIOLATABLE_CHECK_IDS, type ViolatableCheckId } from './violating-docx';
import { visibleParagraphs } from './visible-text-contract';

const served: ProfileRulesServerArtifact = JSON.parse(readFileSync('data/generated/profile-rules-server.json', 'utf8'));
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

type Check = ProofScore & { title: string };
type Result = { checks: Check[] };
function score(checks: Check[], axis: ViolatableCheckId): ProofScore | null {
  const matches = checks.filter((check) => dimensionForCheckId(check.id) === axis);
  if (matches.length > 1) throw new Error('Dvosmislena provjera: ' + axis);
  if (!matches.length) return null;
  const { id, status, earned, max } = matches[0];
  return { id, status, earned, max };
}

async function paragraphs(bytes: Uint8Array) {
  const entries = await readZip(bytes);
  if (checkPackageStructure(entries).length || inspectDocxParts(entries).some((part) => !part.ok)) {
    throw new Error('Neispravan DOCX paket');
  }
  const doc = entries.find((entry) => entry.name === 'word/document.xml');
  if (!doc) throw new Error('Nedostaje word/document.xml');
  const text = visibleParagraphs(new TextDecoder().decode(doc.data));
  if (!text.some((p) => p.trim())) throw new Error('Nedostaje vidljivi tekst');
  return text;
}

export async function proveProfileRepair(profileId: string, workType: WorkType) {
  const row = VERIFIED_PROFILE_REGISTRY.find((p) => p.id === profileId);
  const servedRow = served.profiles[profileId];
  if (!row?.workTypes.includes(workType) || !servedRow?.profile?.rules || !Array.isArray(servedRow.repairEntries)) {
    throw new Error('Nedostaje profil za odabranu vrstu rada: ' + profileId);
  }
  const rules = servedRow.profile.rules as Record<string, unknown>;
  const citationStyle = String(rules.recommendedCitation || 'fpzg');
  const definition = { id: profileId, rules };
  const profile = {
    ...composeAnalysisProfile({ definition, unitId: row.unitId, workType, citationStyle }),
    selection: { workType }, definitionId: profileId, statusKey: row.status, verified: row.status === 'verified',
  } as Record<string, unknown>;
  const entries = servedRow.repairEntries as RuleEntry[];
  const required = new Map<ViolatableCheckId, RuleEntry>();
  for (const axis of VIOLATABLE_CHECK_IDS) {
    const matches = entries.filter((e) => e.checkId === axis && e.status === 'verified' && e.autoFixable && !e.recommended);
    if (matches.length > 1) throw new Error('Dvosmisleno pravilo: ' + axis);
    if (matches.length) required.set(axis, matches[0]);
  }
  // Nepostojeci unos u mapi popravka ne smije sakriti os koju analiza stvarno boduje.
  const enabled: Record<ViolatableCheckId, boolean> = {
    font: profile.checkFont === true,
    'font-size': profile.checkSize === true,
    'line-spacing': profile.checkSpacing === true,
    justify: profile.checkJustify === true && profile.justify === true,
    margins: profile.checkMargins === true,
    'paper-size': profile.requireA4 === true || (Array.isArray(profile.paperSizes) && profile.paperSizes.length > 0),
  };
  const { bytes } = await buildViolatingDocx(profile, { strictTargets: true });
  const settings = {
    profileId, workType, citationStyle, language: String(profile.documentLanguage || 'hr'),
    strictness: 'standard', methodology: 'auto', selectionIds: {},
  };
  const analyze = async (data: Uint8Array): Promise<Result> => {
    const file = new File([Uint8Array.from(data)], profileId + '.docx', { type: DOCX });
    const result = await analyzeDocx(file, profile, settings, () => {}, { skipFinalDelay: true });
    return attachHeadingStructure(result, profile.headingRules as HeadingStructureRules | undefined);
  };
  const before = await analyze(bytes);
  const items = buildAllRepairableItems({ result: before, profile, entries });
  const allowed = new Set([...required.values()].map((e) => e.ruleId));
  const requests = defaultSelectedItems(items).filter((item) => allowed.has(item.ruleId)).map((item) => {
    const r = serverRepairRequest(item, true);
    if (r.fixerId !== item.fixerId) throw new Error('Promijenjen fixer: ' + item.ruleId);
    const resolved = resolveRequestParams(profileId, r.ruleId, r.fixerId, r.params, r.mentorOverride);
    if (resolved.source !== 'profile') throw new Error('Nema potvrde poslužitelja za ' + r.ruleId);
    return { ruleId: r.ruleId, fixerId: item.fixerId, params: resolved.params };
  });
  const input = await paragraphs(bytes);
  const applied = requests.length ? await applyFixers(bytes, requests) : null;
  if (applied?.integrityFailure) throw new Error('Paket odbijen: ' + applied.integrityFailure.problem);
  const after = applied ? await analyze(applied.docxBytes) : null;
  const textPreserved = applied ? isDeepStrictEqual(input, await paragraphs(applied.docxBytes)) : null;
  const second = applied ? await applyFixers(applied.docxBytes, requests) : null;
  const idempotent = second && applied
    ? !second.integrityFailure && !second.changelog.length && isDeepStrictEqual(second.docxBytes, applied.docxBytes)
    : null;
  const regressions = after ? detectPassRegressions(before.checks, after.checks).map((check) => check.id ?? check.title) : [];
  const evidence = VIOLATABLE_CHECK_IDS.map((axis) => {
    const rule = required.get(axis);
    const prior = score(before.checks, axis);
    const next = after && score(after.checks, axis);
    const changed = Boolean(rule && rule.fixerId === AUTO_CHECK_FIXER[axis] && applied?.changelog.some(
      (c) => c.ruleId === rule.ruleId && c.fixerId === rule.fixerId,
    ));
    const status = rule ? repairProofStatus(prior, next, changed) : enabled[axis] ? 'missing-rule' : 'not-assessed';
    return { axis, ruleId: rule?.ruleId ?? null, before: prior, after: next, changed, status };
  });
  const axesResolved = evidence.filter((e) => e.status === 'resolved').map((e) => e.axis);
  const axesRemaining = evidence.filter((e) => e.status !== 'resolved' && e.status !== 'not-assessed').map((e) => e.axis);
  const notAssessed = evidence.filter((e) => e.status === 'not-assessed').map((e) => e.axis);
  const remainingChecks = (after ?? before).checks.filter((c) => c.max > 0 && c.earned < c.max).map((c) => c.id ?? c.title);
  const outcome = regressions.length || textPreserved === false || idempotent === false ? 'regression'
    : axesRemaining.length ? 'incomplete' : axesResolved.length ? 'pass' : 'no-profile-targets';
  return { profileId, unitId: row.unitId, workType, settings, outcome, axesResolved, axesRemaining, notAssessed,
    evidence, remainingChecks, regressions, textPreserved, idempotent };
}

export async function proveCatalogRepairs() {
  const rows = [];
  const seen = new Set<string>();
  for (const { id, unitId, workTypes } of VERIFIED_PROFILE_REGISTRY) {
    if (seen.has(id) || new Set(workTypes).size !== workTypes.length) throw new Error('Dupliciran profil ili vrsta: ' + id);
    seen.add(id);
    if (!workTypes.length) rows.push({ profileId: id, unitId, workType: null, outcome: 'no-work-type' });
    for (const workType of workTypes) {
      try {
        rows.push(await proveProfileRepair(id, workType));
      } catch (error) {
        rows.push({ profileId: id, unitId, workType, outcome: 'error', note: String(error).slice(0, 160) });
      }
    }
  }
  const byOutcome: Record<string, number> = {};
  for (const { outcome } of rows) byOutcome[outcome] = (byOutcome[outcome] ?? 0) + 1;
  if (!seen.size || !byOutcome.pass) throw new Error('Nedostaje dokaz mjerljivog popravka');
  return { schemaVersion: 1, datasetVersion: served.datasetVersion, axes: VIOLATABLE_CHECK_IDS, profileCount: seen.size, byOutcome, rows };
}
