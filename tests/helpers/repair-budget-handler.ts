/**
 * Gard "dugi rad dobiva placeni popravak, a odbijen recept ne trosi strop pokusaja" (2026-12-09).
 *
 * Vrti STVARAN handler repair-docx (uz lazni Supabase i lazni `Deno`, vidi pozivatelje) nad tablicom
 * scenarija i vraca popis problema; prazan znaci cisto. Pozivatelj predaje `post` (salje meta i docx
 * kao multipart) i pristup zabiljezenim pozivima baze, pa isti helper koristi i cisti test i mutacije.
 *
 * Generator `typographyParams` proizvodi CILJANU klasu ulaza: tipografski recept oblika koji salje
 * src/ui/repair-items.ts, velicine izmedju stare ravne granice (16 KB) i stare granice meta dijela
 * (256 KB) i iznad nje, kao izmjereni efos (331 KB). Helper to sam provjerava, da gard ne postane
 * vakuumski kad se oblik operacije promijeni.
 */
import type { FakeCall } from './fake-supabase';
import { writeOp } from './fake-supabase';
import { TERMS_VERSION } from '../../src/legal/terms-version';
import { writeZip } from '../../src/repair/zip-codec';

export interface BudgetHarness {
  post(meta: unknown, docx: Uint8Array): Promise<Response>;
  calls(): FakeCall[];
  /** Koliko je puta handler stigao do applyFixers. */
  applyCount(): number;
}

const OLD_FLAT_PARAMS_BYTES = 16 * 1024;
const OLD_META_BYTES = 256 * 1024;

/** Najmanji valjan .docx s jednim odlomkom. */
export async function tinyDocx(): Promise<Uint8Array> {
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
    + '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Uvod</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t xml:space="preserve">Tekst  rada.</w:t></w:r></w:p></w:body></w:document>';
  return writeZip([
    { name: '[Content_Types].xml', data: new TextEncoder().encode('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>') },
    { name: 'word/document.xml', data: new TextEncoder().encode(xml) },
  ]);
}

/** Tipografski recept s `count` operacija, istog oblika kao operacija iz repair-items.ts. */
export function typographyParams(count: number): Record<string, unknown> {
  const operations = Array.from({ length: count }, (_, i) => ({
    id: `typography-multiple-spaces-p${1 + Math.floor(i / 3)}-n0-o${(i % 3) * 40}`,
    category: 'multiple-spaces',
    paragraphIndex: 1 + Math.floor(i / 3),
    textNodeIndex: 0,
    nodeKind: 'text',
    start: (i % 3) * 40,
    end: (i % 3) * 40 + 2,
    before: '  ',
    replacementText: ' ',
    anchorFingerprint: `p${(1 + Math.floor(i / 3)).toString(16).padStart(8, '0')}`,
    confirmed: true,
  }));
  return { version: 1, categories: [{ category: 'multiple-spaces', consent: true }], operations };
}

function meta(requests: unknown[]): Record<string, unknown> {
  return {
    workType: 'zavrsni',
    consentVersion: TERMS_VERSION,
    signals: { words: null, titleMarker: null },
    confirmedMismatch: true,
    sourceCheckSeparate: true,
    fileName: 'rad.docx',
    requests,
  };
}

async function errorOf(res: Response): Promise<string> {
  const body = await res.clone().json().catch(() => ({})) as { error?: string; reason?: string };
  return `${res.status} ${body.error ?? '-'}/${body.reason ?? '-'}`;
}

export async function repairBudgetProblems(h: BudgetHarness): Promise<string[]> {
  const problems: string[] = [];
  const docx = await tinyDocx();
  const attemptDeletes = () => h.calls().filter((c) => c.table === 'repair_attempt_log' && writeOp(c) === 'delete').length;

  // 1. Dugi rad: tipografski recept oblika i velicine efosa prolazi granice i stize do popravka.
  const longTypography = typographyParams(1450);
  const longMeta = meta([{ fixerId: 'croatian-typography-fixer', ruleId: 'croatian-typography', params: longTypography }]);
  const longBytes = JSON.stringify(longMeta).length;
  if (!(longBytes > OLD_META_BYTES && JSON.stringify(longTypography).length > OLD_FLAT_PARAMS_BYTES)) {
    problems.push(`generator: dugi recept ima ${longBytes} B, ne pokriva ciljanu klasu`);
  }
  const applyBefore = h.applyCount();
  const longRes = await h.post(longMeta, docx);
  if (longRes.status !== 200) problems.push(`dugi rad (efos oblik): odbijen ${await errorOf(longRes)}`);
  else if (h.applyCount() !== applyBefore + 1) problems.push('dugi rad (efos oblik): applyFixers nije pozvan');

  // 2. NEGATIVNA KONTROLA: ostali fixeri zadrzavaju 16 KB (DOCX-14 nije oslabljen).
  let deletes = attemptDeletes();
  const fatFont = meta([{ fixerId: 'font-fixer', ruleId: 'font', params: { fontName: 'x'.repeat(OLD_FLAT_PARAMS_BYTES + 1) } }]);
  const fontRes = await h.post(fatFont, docx);
  if ((await errorOf(fontRes)) !== '400 bad_request/params-too-large') problems.push(`font-fixer 17 KB: ocekivano 400 params-too-large, dobiveno ${await errorOf(fontRes)}`);
  if (attemptDeletes() !== deletes + 1) problems.push('font-fixer 17 KB: odbijen recept ne vraca rezervaciju pokusaja');

  // 3. Broj operacija ostaje omedjen i za tipografiju.
  deletes = attemptDeletes();
  const tooMany = meta([{ fixerId: 'croatian-typography-fixer', ruleId: 'croatian-typography', params: typographyParams(2001) }]);
  const manyRes = await h.post(tooMany, docx);
  if ((await errorOf(manyRes)) !== '400 bad_request/params-array-too-long') problems.push(`tipografija 2001 operacija: ocekivano 400 params-array-too-long, dobiveno ${await errorOf(manyRes)}`);
  if (attemptDeletes() !== deletes + 1) problems.push('tipografija 2001 operacija: odbijen recept ne vraca rezervaciju pokusaja');

  // 4. Meta preko granice: 413 s razlogom recepta i povrat rezervacije.
  deletes = attemptDeletes();
  const hugeMeta = meta([{ fixerId: 'croatian-typography-fixer', ruleId: 'croatian-typography', params: typographyParams(1450) }, { fixerId: 'link-doi-fixer', ruleId: 'link-doi', params: { version: 1, operations: [], pad: 'x'.repeat(900 * 1024) } }]);
  const hugeRes = await h.post(hugeMeta, docx);
  if ((await errorOf(hugeRes)) !== '413 payload_too_large/meta_too_large') problems.push(`meta preko 1 MB: ocekivano 413 meta_too_large, dobiveno ${await errorOf(hugeRes)}`);
  if (attemptDeletes() !== deletes + 1) problems.push('meta preko 1 MB: odbijen recept ne vraca rezervaciju pokusaja');

  // 5. NEGATIVNA KONTROLA: odbijanje TIJELA (nije zip) zadrzava rezervaciju (Codex R3 na #294).
  deletes = attemptDeletes();
  const notZip = await h.post(meta([{ fixerId: 'font-fixer', ruleId: 'font', params: {} }]), new TextEncoder().encode('nije zip datoteka'));
  if (notZip.status !== 415) problems.push(`tijelo koje nije zip: ocekivano 415, dobiveno ${notZip.status}`);
  if (attemptDeletes() !== deletes) problems.push('tijelo koje nije zip: rezervacija pokusaja je obrisana');

  return problems;
}
