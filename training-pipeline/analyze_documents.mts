import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { bakGuide } from '../src/profiles/bak-seminar';
import { editionHistory } from './archive';
/** Run the existing Lekta DOCX engine over an internal JSONL manifest. */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { installXmlDomParser } from '../src/docx/xml-dom-install';
import { layoutEdition } from './layout-edition';
import { academicProfile } from './academic-profile';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';

installXmlDomParser();

function arg(name: string, fallback?: string): string {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  if (fallback !== undefined) return fallback;
  throw new Error(`Nedostaje argument ${name}`);
}

const input = arg('--input');
const output = arg('--output');
const requested = arg('--profile');
const lines = readFileSync(input, 'utf8').split(/\r?\n/).filter(Boolean);
const results: string[] = [];

for (const line of lines) {
  const record = JSON.parse(line);
  const docxPath = record._analysisDocxPath;
  if (!docxPath) continue;
  const selection = requested === 'auto'
    ? academicProfile(record.extractedText ?? '')
    : { profileId: requested };
  const metadata = {
    id: record.id, sourceDocumentId: record.id, ...selection,
    ...(requested === 'auto' ? {} : { repository: record.repository, relativePath: record.relativePath }),
  };
  if (!selection.profileId) {
    results.push(JSON.stringify(metadata));
    continue;
  }
  try {
    const file = new File([readFileSync(docxPath)], basename(docxPath), {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const profileId = selection.profileId;
    const edition = layoutEdition(profileId, record.extractedText ?? '');
    const profile = profileId === 'bak-seminarski' ? {
      ...composeAnalysisProfile({unitId:'bak',workType:'seminar',family:'social',citationStyle:'fpzg'}),
      selection:{unitId:'bak',workType:'seminar'}, name:bakGuide.title, statusKey:'generic', verified:false,
    } : edition ?? resolveProfile(profileId);
    if ('workType' in selection && selection.workType) profile.selection.workType = selection.workType;
    const analysis = await analyzeFixture(file, { profileId, profile });
    const info = analysis.details.academicContext;
    info.editions = editionHistory(profileId, info.work);
    if (info.editions.some((entry: {relation:string}) => entry.relation === 'uncertain'))
      info.notes.push('Nema dovoljno preciznog datuma za odabir izdanja. Potvrdi datum predaje i početak primjene uputa.');
    const page = record._pageMeasurement;
    if (page) {
      const context = analysis.details.academicContext;
      context.rendered = page;
      const saved = analysis.stats.storedPages;
      if (Number.isSafeInteger(page.totalPages) && page.totalPages > 0 && saved && saved !== page.totalPages)
        context.notes.push(`${page.engine} prikazuje ${page.totalPages} str. U DOCX-u je spremljeno ${saved}. Za ovaj prikaz vrijedi broj iz izvoza.`);
      if (page.status === 'measured') {
        context.notes.push(`${page.engine} · od uvoda do kraja zaključka, str. ${page.start}–${page.end} (${page.pages}).`);
        if (context.minimum) context.rendered.meetsMinimum = page.pages >= context.minimum;
      } else context.notes.push('Nije potvrđen raspon stranica u odabranom programu.');
    }
    results.push(JSON.stringify({ ...metadata, ...(profileId === 'bak-seminarski' && {diagnosticOnly:true}), ...(edition && { layoutSourceId: edition.sourceId, diagnosticOnly: true }), analysis }));
  } catch (error) {
    results.push(JSON.stringify({
      ...metadata,
      analysisError: error instanceof Error ? error.message : String(error),
    }));
  }
}

writeFileSync(output, results.join('\n') + (results.length ? '\n' : ''));
console.log(`Processed ${results.length} DOCX documents with profile ${requested}`);
