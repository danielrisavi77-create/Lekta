// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildDefaultRepairRequests } from '../src/repair/default-selection';
import { removeLocalCopy } from '../src/routes/my-work/remove-local';

// Oba modula imaju samo tipske uvoze. Pokrećemo stvarni kod, a mutaciju samo u privremenoj kopiji.
async function mutant(file: string, from: string, to: string, run: (mod: Record<string, unknown>) => Promise<void>) {
  const source = readFileSync(resolve(file), 'utf8');
  expect(source.split(from)).toHaveLength(2);
  const dir = mkdtempSync(join(tmpdir(), 'lekta-public-flow-'));
  try {
    const path = join(dir, 'mutant.ts');
    writeFileSync(path, source.replace(from, to));
    await run(await import(pathToFileURL(path).href));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function requests(build: typeof buildDefaultRepairRequests) {
  const base = { fixerId: 'font-fixer', params: {}, violated: true };
  return build([
    { ...base, ruleId: 'font' },
    { ...base, ruleId: 'odluka', requiresConfirmation: true },
    { ...base, ruleId: 'preporuka', recommended: true },
    { ...base, ruleId: 'dodatno', violated: false },
  ]).map((request) => request.ruleId);
}

async function deletion(remove: typeof removeLocalCopy) {
  const deleted: string[] = [];
  const store = { delete: async (id: string) => { deleted.push(id); } };
  const cancel = await remove({ id: 'a', name: 'Isti.docx' }, () => false, store);
  const ok = await remove({ id: 'b', name: 'Isti.docx' }, () => true, store);
  return { cancel, ok, deleted };
}

describe('DAN-1611: odabir prije popravka i potvrda prije brisanja', () => {
  it('čisti kod šalje samo jednostavan zahvat i briše samo potvrđenu sesiju', async () => {
    expect(requests(buildDefaultRepairRequests)).toEqual(['font']);
    expect(await deletion(removeLocalCopy)).toEqual({ cancel: false, ok: true, deleted: ['b'] });
  });

  it.each(['requiresConfirmation', 'recommended'])('uklanjanje provjere %s propušta točno jedan dodatni zahvat', async (key) => {
    await mutant('src/repair/default-selection.ts', ' && !item.' + key, '', async (mod) => {
      expect(requests(mod.buildDefaultRepairRequests as typeof buildDefaultRepairRequests))
        .toEqual(['font', key === 'requiresConfirmation' ? 'odluka' : 'preporuka']);
    });
  });

  it('izostanak potvrde briše i rad za koji je odabrano Odustani', async () => {
    await mutant('src/routes/my-work/remove-local.ts', 'if (!confirm(message)) return false;', '', async (mod) => {
      expect(await deletion(mod.removeLocalCopy as typeof removeLocalCopy)).toEqual({ cancel: true, ok: true, deleted: ['a', 'b'] });
    });
  });

  it('odbijena transakcija ne javlja uspjeh', async () => {
    const store = { delete: async () => { throw new Error('testna blokada'); } };
    await expect(removeLocalCopy({ id: 'b', name: 'Rad.docx' }, () => true, store)).rejects.toThrow('testna blokada');
  });
});
