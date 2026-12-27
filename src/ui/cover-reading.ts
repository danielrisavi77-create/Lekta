/**
 * CITANJE NASLOVNICE za pretpopunjavanje profila: prvi odlomci i naslov iz svojstava datoteke. Ne
 * ulazi u `analyzeDocx`; kvar citanja znaci samo da u dokumentu nista nije pronadeno.
 */
import { detectTitleWorkTypeMarker } from '../report/work-title';
import { els, first, textOf } from '../utils/helpers';
import { WORLD_CATALOG } from '../catalog/svijet-catalog';
import { WORLD_DEPARTMENT_REGISTRY } from '../profiles/department-registry';
import { detectContextFromText, type DetectedContext, type DetectUnit } from './profile-detect';
import { detectDepartment, detectWorldCover } from './world-cover';

export interface CoverReading {
  readonly ctx: DetectedContext | null;
  /** Vrsta rada iz teksta; vrijedi i kad fakultet nije pronaden. */
  readonly work: string;
  readonly university: boolean;
}

/** Odlomci ostaju u zasebnim redcima, a naslov iz svojstava datoteke je zaseban redak. */
export function readCover(units: DetectUnit[], paragraphs: readonly string[], coreTitle: string): CoverReading {
  const text = [...paragraphs, coreTitle.trim()].filter(Boolean).join('\n');
  const ctx = detectContextFromText(units, text);
  // Hrvatsko prepoznavanje ide prvo i ostaje jace; druga zemlja se pita kad ono nema siguran nalaz.
  const world = !ctx || ctx.unitAssumed ? detectWorldCover(WORLD_CATALOG, text, detectTitleWorkTypeMarker) : null;
  if (world) {
    const own = WORLD_DEPARTMENT_REGISTRY.filter((d) => d.unitId === world.unitId);
    const departmentId = detectDepartment(own, text);
    return { ctx: departmentId ? { ...world, departmentId } : world, work: world.workType ?? '', university: true };
  }
  return {
    ctx,
    work: detectTitleWorkTypeMarker(text) ?? '',
    university: /u[cč]ili[sš]t|univer[sz]it/i.test(text.normalize('NFC')),
  };
}

export async function readDocumentCover(file: File, units: DetectUnit[]): Promise<CoverReading | null> {
  try {
    const { ZipReader, parseXml, paragraphText, MAX_SCAN_PARAGRAPHS } = await import('../docx/parser');
    const zip = new ZipReader(await file.arrayBuffer());
    const xml = await zip.text('word/document.xml');
    if (!xml) return null;
    // Golem XML se ne DOM-parsa na glavnoj niti; engine ce ga ionako odbiti.
    let count = 0;
    for (const _ of xml.matchAll(/<w:p[\s/>]/g)) if (++count > MAX_SCAN_PARAGRAPHS) return null;
    const paragraphs = els(parseXml(xml, 'Detekcija konteksta'), 'w:p')
      .map(paragraphText).map((x: string) => x.trim()).filter(Boolean).slice(0, 80);
    let title = '';
    try {
      const core = await zip.text('docProps/core.xml');
      if (core) title = textOf(first(parseXml(core, 'DOCX core'), 'dc:title')) || '';
    } catch { /* bez naslova u svojstvima detekcija radi iz teksta */ }
    return readCover(units, paragraphs, title);
  } catch {
    return null;
  }
}
