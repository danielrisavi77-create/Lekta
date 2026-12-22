// @vitest-environment node
// Staticke stranice /alati/citati nose osiromasen spec. Ovdje se cita STVARNI izlaz generatora i trazi
// da svaki citat, poruka i polje budu isti kao s punim specom, pa novo polje renderera ne moze ispasti.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatFromSpec, type CitationSpec } from '../src/citations/citation-spec';
import { visibleFields } from '../src/citations/card-model';
import type { CitationInput, SourceType } from '../src/tools/citation';

const ROOT = path.resolve(__dirname, '..');
const VERIFIED = path.join(ROOT, 'data/tools/citation-specs/verified');
const TYPES: SourceType[] = ['knjiga', 'poglavlje', 'clanak', 'mrezni', 'zavrsni', 'propis'];
const FULL = {
  authors: 'Ivić, Ivan; Horvat, Ana; Anić, Ana; Babić, B.', title: 'Naslov', container: 'Zbornik', editor: 'M. Kovač', year: '2022',
  publisher: 'Naklada', place: 'Zagreb', volume: '12', issue: '3', pages: '10-20', url: 'https://primjer.hr/a', doi: '10.1234/abc',
  accessed: '2. 7. 2026.', published: '3. 5. 2019.', institution: 'Fakultet',
};

describe('generate-citation-tools: spec na statickoj stranici', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lekta-alati-'));
  beforeAll(() => {
    execFileSync(process.execPath, ['scripts/generate-citation-tools.mjs'], { cwd: ROOT, env: { ...process.env, LEKTA_ALATI_OUT: out }, stdio: 'pipe' });
  }, 60_000);
  afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

  it('daje isti citat, poruke i polja kao puni spec', () => {
    const html = fs.readFileSync(path.join(out, 'citati/index.html'), 'utf-8');
    const config = [...html.matchAll(/<script[^>]*application\/json[^>]*>([\s\S]*?)<\/script>/g)]
      .map((m) => JSON.parse(m[1])).find((c) => Array.isArray(c.faculties));
    const byKey = new Map<string, CitationSpec>(config.faculties.flatMap((f: any) => f.styles.filter((s: any) => s.spec).map((s: any) => [`${f.id}:${s.token}`, s.spec])));
    const differences: string[] = [];
    let compared = 0;
    for (const file of fs.readdirSync(VERIFIED).filter((f) => f.endsWith('.json'))) {
      const full = JSON.parse(fs.readFileSync(path.join(VERIFIED, file), 'utf-8')) as CitationSpec;
      const client = byKey.get(`${full.facultyId}:${full.styleToken}`);
      if (full.outcome !== 'custom-spec' || !client) continue;
      for (const type of TYPES) for (const input of [FULL, { ...FULL, authors: '' }, { title: 'Naslov' }]) {
        compared++;
        const inp = { type, ...input } as CitationInput;
        if (JSON.stringify([formatFromSpec(client, inp), visibleFields(type, client)])
          !== JSON.stringify([formatFromSpec(full, inp), visibleFields(type, full)])) differences.push(`${file} ${type}`);
      }
    }
    expect(compared).toBeGreaterThan(500);
    expect([...new Set(differences)]).toEqual([]);
  });
});
