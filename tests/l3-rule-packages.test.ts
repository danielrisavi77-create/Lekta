// @vitest-environment node
/**
 * L3 (DAN-1630): test zanosenja paketa pravila. Generator (scripts/rule-packages.mjs) se vrti nad
 * TRENUTNIM stablom; gard (tests/helpers/rule-packages.ts) trazi paket za svaki profil s draftom,
 * pravila tocno iz ruleEntries, SHA-256 izvora jednak stvarnoj datoteci i manifest koji se slaze s
 * izlazom. Dva prolaza moraju biti bajt-identicna. Paketi se ne commitaju (objavljuju se uz izdanje).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CITATION_DIR, allProfileIds, buildAll, buildManifest, serialize } from '../scripts/rule-packages.mjs';
import { REPO_ROOT, rulePackageProblems } from './helpers/rule-packages';

const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const VERSION = '9.9.9';
const first = buildAll({ lektaDir: REPO_ROOT, commit: COMMIT, version: VERSION }) as { files: Map<string, string>; skipped: { profil: string; razlog: string }[] };
const manifest = buildManifest({ commit: COMMIT, version: VERSION, files: first.files, skipped: first.skipped });
const PROFILE = (allProfileIds(REPO_ROOT) as string[]).find((p) => first.files.has(`${p}.json`) && JSON.parse(first.files.get(`${p}.json`) as string).izvori.length > 1) as string;

function problems(files = first.files, man = manifest): string[] {
  return rulePackageProblems({ lektaDir: REPO_ROOT, files, skipped: first.skipped, manifest: man });
}

/** Kopija izlaza u kojoj je jedan paket zamijenjen `edit(paket)`; manifest se racuna iznova. */
function withPackage(edit: (pkg: Record<string, unknown> & { izvori: { sha256: string }[]; pravila: unknown[] }) => void): { files: Map<string, string>; man: ReturnType<typeof buildManifest> } {
  const files = new Map(first.files);
  const pkg = JSON.parse(files.get(`${PROFILE}.json`) as string);
  edit(pkg);
  files.set(`${PROFILE}.json`, serialize(pkg));
  return { files, man: buildManifest({ commit: COMMIT, version: VERSION, files, skipped: first.skipped }) };
}

describe('paketi pravila: baseline', () => {
  it('generator daje paket za svaki profil s draftom; gard je cist', () => {
    expect(PROFILE).toBeTruthy();
    expect(first.skipped).toEqual([]);
    expect(manifest.profila).toBe((allProfileIds(REPO_ROOT) as string[]).length);
    expect(manifest.naslovnica).toBeGreaterThan(0);
    expect(manifest.izjava).toBeGreaterThan(0);
    expect(manifest.citatnihStilova).toBeGreaterThan(0);
    expect(problems()).toEqual([]);
  });

  it('dva prolaza su bajt-identicna (determinizam), bez datuma u izlazu', () => {
    const second = buildAll({ lektaDir: REPO_ROOT, commit: COMMIT, version: VERSION }) as { files: Map<string, string> };
    expect([...second.files.keys()]).toEqual([...first.files.keys()]);
    for (const [name, text] of first.files) expect(second.files.get(name), name).toBe(text);
    const digest = (m: Map<string, string>) => createHash('sha256').update([...m].map(([k, v]) => `${k}\n${v}`).join('\0')).digest('hex');
    expect(digest(second.files)).toBe(digest(first.files));
    expect([...first.files.values()].some((t) => /20\d\d-\d\d-\d\dT\d\d:/.test(t.slice(0, 400)))).toBe(false);
  });

  it('verzija i commit iz argumenata, svaki paket ih nosi', () => {
    const pkg = JSON.parse(first.files.get(`${PROFILE}.json`) as string);
    expect(pkg.packageVersion).toBe(VERSION);
    expect(pkg.lektaCommit).toBe(COMMIT.slice(0, 12));
    expect(manifest.lektaCommit).toBe(COMMIT);
  });

  it('citatni stil nosi predloske citata u tekstu i pravilo bez autora, bez provenijencije', () => {
    const citati = [...first.files].filter(([name]) => name.startsWith('citati/')).map(([name, text]) => {
      const spec = JSON.parse(readFileSync(join(REPO_ROOT, CITATION_DIR, name.slice('citati/'.length)), 'utf8'));
      return { name, spec, pkg: JSON.parse(text) };
    });
    for (const { name, spec, pkg } of citati) {
      expect(pkg.uTekstu?.predlozak, name).toBe(spec.inText?.template);
      expect(pkg.uTekstu?.predlozakSaStranicom, name).toBe(spec.inText?.withPagesTemplate);
      expect(pkg.uTekstu?.kratkiAutori, name).toEqual(spec.inText?.authorsShort);
      const bezAutora = spec.noAuthor && JSON.parse(JSON.stringify(spec.noAuthor, (key, value) => (key === 'provenance' ? undefined : value)));
      expect(pkg.bezAutora, name).toEqual(bezAutora);
      expect(JSON.stringify([pkg.uTekstu, pkg.bezAutora]), name).not.toMatch(/provenance|quoteRaw/);
    }
    expect(citati.some((c) => c.pkg.uTekstu?.predlozak)).toBe(true);
    expect(citati.some((c) => c.pkg.bezAutora)).toBe(true);
  });

  it('neispravan commit ili verzija baca, ne pise naslijepo', () => {
    expect(() => buildAll({ lektaDir: REPO_ROOT, commit: 'master', version: VERSION })).toThrow(/--commit/);
    expect(() => buildAll({ lektaDir: REPO_ROOT, commit: COMMIT, version: 'v1.0' })).toThrow(/--version/);
  });
});

describe('paketi pravila: mutacije', () => {
  it('izvor promijenjen nakon hashiranja (sha256 vise ne odgovara) obara gard', () => {
    const { files, man } = withPackage((pkg) => { pkg.izvori[0].sha256 = '0'.repeat(64); });
    const datoteka = JSON.parse(first.files.get(`${PROFILE}.json`) as string).izvori[0].datoteka;
    expect(problems(files, man)).toEqual([`${PROFILE}.json: sha256 izvora ${datoteka} ne odgovara datoteci`]);
  });

  it('profil bez paketa (uklonjen iz izlaza) obara gard', () => {
    const files = new Map(first.files);
    files.delete(`${PROFILE}.json`);
    const man = buildManifest({ commit: COMMIT, version: VERSION, files, skipped: first.skipped });
    expect(problems(files, man)).toEqual([`profil ${PROFILE} nema paket ni razlog preskakanja`]);
  });

  it('paket za profil bez drafta obara gard', () => {
    const files = new Map(first.files);
    files.set('izmisljeni-profil.json', first.files.get(`${PROFILE}.json`) as string);
    const man = buildManifest({ commit: COMMIT, version: VERSION, files, skipped: first.skipped });
    expect(problems(files, man)).toEqual(['paket izmisljeni-profil.json nema draft']);
  });

  it('pravilo koje nije iz ruleEntries (izbaceno ili dodano) obara gard', () => {
    const { files, man } = withPackage((pkg) => { pkg.pravila.pop(); });
    expect(problems(files, man)).toEqual([`${PROFILE}.json: pravila nisu ruleEntries profila`]);
  });

  it('manifest koji ne odgovara izlazu obara gard', () => {
    const { files } = withPackage((pkg) => { pkg.jezik = 'en'; });
    expect(problems(files, manifest)).toEqual([`manifest: sha256 za ${PROFILE}.json ne odgovara`]);
  });
});
