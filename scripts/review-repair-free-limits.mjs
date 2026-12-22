import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LIMITS = [
  ['REPAIR_FREE_DAILY_CAP', 'FREE_DAILY_CAP', 'statusi free i repair_failed po korisniku u pomičnom prozoru od 24 sata'],
  ['REPAIR_FREE_IP_DAILY_CAP', 'FREE_IP_DAILY_CAP', 'statusi free i repair_failed po IP adresi u pomičnom prozoru od 24 sata'],
  ['REPAIR_FREE_TOTAL_DAILY_CAP', 'FREE_TOTAL_DAILY_CAP', 'svi besplatni pokušaji svih korisnika zajedno u pomičnom prozoru od 24 sata; 0 znači nijedan'],
  ['REPAIR_UNCOUNTED_DAILY_CAP', 'REPAIR_UNCOUNTED_DAILY_CAP', 'ishodi bez potrošnje kvote po korisniku u pomičnom prozoru od 24 sata'],
];

function sourceLine(source, symbol) {
  const prefix = 'const ' + symbol + ' =';
  return source.split(/\r?\n/).find((line) => line.trim().startsWith(prefix));
}

function readNumericDefault(source, envName, symbol) {
  const line = sourceLine(source, symbol);
  const match = line?.match(/Deno\.env\.get\(['"]([A-Z0-9_]+)['"]\),\s*(\d+)\s*\)/);
  if (!match || match[1] !== envName) {
    throw new Error('Could not read code default for ' + envName + ' from repair-docx/index.ts');
  }
  const value = Number(match[2]);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('Invalid code default for ' + envName);
  }
  return value;
}

/** Odluka je u billing-mode.ts, pa se provjerava oboje: točan poziv i tijelo funkcije koju zove. */
function assertExactTrueMode(source, billingSource) {
  if (sourceLine(source, 'FREE_MODE')?.trim() !== "const FREE_MODE = isRepairFree(Deno.env.get('REPAIR_FREE_MODE'));"
    || !/^import \{[^}]*\bisRepairFree\b(?! as)[^}]*\} from '[./]+\/src\/report\/billing-mode\.ts';/m.test(source)) {
    throw new Error('Could not verify REPAIR_FREE_MODE exact-true behavior in repair-docx/index.ts');
  }
  const body = billingSource.replace(/\r\n?/g, '\n')
    .match(/^export function isRepairFree\(raw: string \| null \| undefined\): boolean \{\n([\s\S]*?)\n\}$/m)?.[1];
  if (body?.trim() !== "return raw === 'true';") {
    throw new Error('Could not verify REPAIR_FREE_MODE exact-true behavior in billing-mode.ts');
  }
}

export function extractRepairFreeLimitDefaults(source, billingSource) {
  assertExactTrueMode(source, billingSource);

  return [
    {
      name: 'REPAIR_FREE_MODE',
      value: 'isključen osim ako je vrijednost točno true',
      scope: 'Uključuje besplatni put popravka',
    },
    ...LIMITS.map(([envName, symbol, scope]) => ({
      name: envName,
      value: readNumericDefault(source, envName, symbol),
      scope,
    })),
  ];
}

export function formatReport(limits) {
  const rows = limits.map((limit) => '  ' + limit.name + ': ' + limit.value + ' (' + limit.scope + ')');
  return [
    'Limiti popravka prema trenutačnom izvornom kodu',
    ...rows,
    '',
    'Ovo su zadane vrijednosti iz koda, a ne žive Supabase vrijednosti. Skripta ne čita tajne,',
    'objavljenu verziju funkcije, brojače baze, naplatu ni alarme troška.',
    'Vlasnik prije go/no-go zasebno provjerava žive postavke i alarme troška.',
  ].join('\n');
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const source = readFileSync(resolve(root, 'supabase/functions/repair-docx/index.ts'), 'utf8');
  const billingSource = readFileSync(resolve(root, 'src/report/billing-mode.ts'), 'utf8');
  console.log(formatReport(extractRepairFreeLimitDefaults(source, billingSource)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
