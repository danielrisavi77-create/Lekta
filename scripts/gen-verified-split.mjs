/**
 * Build-time generator SPLITA verificiranih profila (perf: skini ~90 KB gzip s landinga).
 *
 * verified-profiles.json (~1 MB raw / ~99 KB gzip nakon strip publicSources) je najveci
 * pojedinacni teret glavnog entry chunka, a teska polja (rules, fieldValidation, sources,
 * facts, scopes...) trebaju TEK nakon odabira profila. Ova skripta dijeli izvor na:
 *   - data/profiles/verified-profiles-index.json : LAGANI indeks (id, unitId, programs,
 *       workTypes, status, variant + fieldValidation.sample + rules.recommendedCitation/
 *       citationLocked/documentLanguage/languageLocked) koji picker/hero citaju PRIJE odabira. ~8 KB gzip, eager.
 *   - data/profiles/verified-profiles-heavy.json : { id -> PUN profil (bez publicSources) }.
 *       Dinamicki (lazy) chunk; profile-registry ga spoji u registry na prvu interakciju.
 *
 * Izvor istine ostaje verified-profiles.json. Drift + korektnost (heavy === strip(original),
 * index === projekcija) hvata tests/verified-split.test.ts (regeneriraj pa commitaj).
 *
 * Pokreni:  node scripts/gen-verified-split.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tsImport } from 'tsx/esm/api';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = JSON.parse(readFileSync(join(root, 'data/profiles/verified-profiles.json'), 'utf8'));

/** publicSources (PID+sha256 provenijencija) je mrtvo u runtimeu; ne ide ni u jedan izlaz. */
function stripPublicSources(profile) {
  if (!profile.fieldValidation || !('publicSources' in profile.fieldValidation)) return profile;
  const { publicSources, ...fvRest } = profile.fieldValidation;
  return { ...profile, fieldValidation: fvRest };
}

/** Lagani indeks: samo polja koja dropdowni/hero/coverage i citation-picker citaju prije odabira. */
function lightEntry(profile) {
  const light = {
    id: profile.id,
    unitId: profile.unitId,
    programs: profile.programs,
    workTypes: profile.workTypes,
    status: profile.status,
  };
  if (profile.variant != null) light.variant = profile.variant;
  if (profile.variantLabel != null) light.variantLabel = profile.variantLabel;
  const sample = profile.fieldValidation && profile.fieldValidation.sample;
  if (sample != null) light.fieldValidation = { sample };
  // Picker cita rules.recommendedCitation (citationForDefinition) i rules.citationLocked (isCitationLocked).
  const rules = profile.rules || {};
  const rulesLite = {};
  if (rules.recommendedCitation != null) rulesLite.recommendedCitation = rules.recommendedCitation;
  if (rules.citationLocked != null) rulesLite.citationLocked = rules.citationLocked;
  // Jezik rada cita syncProfileContext u istom picker-trenutku kao citatni stil (PRIJE lazy heavy
  // chunka), pa documentLanguage/languageLocked moraju u light index, inace bi zivi #docLanguage
  // ostao nepostavljen za profile koji propisuju jezik (npr. Algebrin diplomski na engleskom).
  if (rules.documentLanguage != null) rulesLite.documentLanguage = rules.documentLanguage;
  if (rules.languageLocked != null) rulesLite.languageLocked = rules.languageLocked;
  if (Object.keys(rulesLite).length) light.rules = rulesLite;
  return light;
}

const index = src.map(lightEntry);
// Malen javni izvadak za birač i naslovnicu. Jednak redoslijed kao u katalogu,
// bez ponavljanja naziva i uključivanja cijelog registra na svakoj stranici.
// Jedan niz znakova po jedinici, studiji odvojeni zarezom, slovo po vrsti rada (popis se
// skida s izbornikom profila, koji ima strogu granicu veličine).
// "-" skriva suvišnu krovnu opciju, prazno zadržava trenutnu vrstu.
// Inače je prvo slovo zadana vrsta, a ostala su dopuštene zatečene vrste.
const { WORK_TYPE_BY_LETTER } = await tsImport('../src/catalog/work-type-letters.ts', import.meta.url);
const letterOf = Object.fromEntries(Object.entries(WORK_TYPE_BY_LETTER).map(([letter, type]) => [type, letter]));
const lettersOf = types => types.map(type => {
  if (!letterOf[type]) throw new Error(`vrsta rada bez slova u work-type-letters.ts: ${type}`);
  return letterOf[type];
}).join('');
const { visibleProgramsForUnit, workTypesForSelection, defaultWorkTypeForProgram, WORK_TYPE_PRIORITY, FALLBACK_PROGRAM }
  = await tsImport('../src/ui/work-selection.ts', import.meta.url);
const catalog = JSON.parse(readFileSync(join(root, 'data/catalog/zagreb-catalog.json'), 'utf8'));
const choices = catalog.flatMap(i => i.units).map(unit => {
  const visible = new Set(visibleProgramsForUnit(index, unit));
  const names = unit.programs?.length ? unit.programs : [FALLBACK_PROGRAM];
  return names.map(name => {
    if (!visible.has(name)) return '-';
    const exact = workTypesForSelection(index, unit.id, name);
    const select = current => defaultWorkTypeForProgram(name, exact, current);
    const first = select('');
    if (!first) return '';
    return lettersOf([first, ...WORK_TYPE_PRIORITY.filter(type => type !== first && select(type) === type)]);
  }).join(',');
});
const lines = choices.map(unit => '  ' + JSON.stringify(unit));
writeFileSync(join(root, 'data/catalog/program-selection.json'), '[\n' + lines.join(',\n') + '\n]\n');
const heavy = {};
for (const profile of src) heavy[profile.id] = stripPublicSources(profile);

writeFileSync(join(root, 'data/profiles/verified-profiles-index.json'), JSON.stringify(index, null, 2) + '\n');
writeFileSync(join(root, 'data/profiles/verified-profiles-heavy.json'), JSON.stringify(heavy, null, 2) + '\n');
console.log(`verified-profiles-index.json: ${index.length} profila (light); verified-profiles-heavy.json: ${Object.keys(heavy).length} profila (heavy).`);
