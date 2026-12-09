// @vitest-environment node
/**
 * H1 (audit naplate 2026-12): besplatan ponovni popravak samo za ISTI rad. Baseline garda
 * repair-recheck-guard.ts nad stvarnim modulima; mutacije su u gate-mutations-monetizacija-recheck.
 */
import { describe, expect, it } from 'vitest';
import {
  CONTENT_MIN_CONTAINMENT,
  CONTENT_MIN_JACCARD,
  computeFingerprint,
  contentResemblance,
  isDistinctiveTitle,
} from '../src/fingerprint/fingerprint';
import { decideReportAccess, REPAIR_RECHECK_SLOT_DAILY_CAP } from '../src/report/slot-logic';
import { extractParagraphTextsFromDocx } from '../src/fingerprint/extract-from-docx';
import {
  REPAIR_DOCX_SRC,
  documentXml,
  ispravljen,
  odlomci,
  rad,
  readLf,
  repairDocxWiringProblems,
  repairFingerprint,
  repairRecheckProblems,
} from './helpers/repair-recheck-guard';
import { normalize } from '../src/utils/helpers';

const stvarni = { computeFingerprint, decideReportAccess };

describe('H1: ponovni popravak trazi isti rad, ne isti naslov', () => {
  it('tablica scenarija nad stvarnim modulima je cista', () => {
    expect(repairRecheckProblems(stvarni)).toEqual([]);
  });

  it('ozicenje repair-docx je cisto', () => {
    expect(repairDocxWiringProblems(readLf(REPAIR_DOCX_SRC))).toEqual([]);
  });

  it('pragovi su tocno zadani (ne "bilo koji broj")', () => {
    expect(CONTENT_MIN_JACCARD).toBe(0.25);
    expect(CONTENT_MIN_CONTAINMENT).toBe(0.5);
    expect(REPAIR_RECHECK_SLOT_DAILY_CAP).toBe(10);
  });

  it('procjena slicnosti mjeri ono sto tvrdi: isti rad 1, drugi rad blizu 0, rast rada cuva obuhvat vise od Jaccarda', () => {
    const a = repairFingerprint(stvarni, rad(1)).content;
    const b = repairFingerprint(stvarni, rad(2)).content;
    // Pet od 40 odlomaka prepisano (prvi u svakom poglavlju) i 40 novih: rad se udvostrucio.
    const narastao = repairFingerprint(stvarni, ispravljen(rad(1), 7, 1000, 40)).content;
    expect(a && b && narastao).toBeTruthy();
    expect(contentResemblance(a, a)).toEqual({ jaccard: 1, containment: 1 });
    expect(contentResemblance(a, b)!.jaccard).toBeLessThan(0.05);
    const r = contentResemblance(a, narastao)!;
    expect(r.containment).toBeGreaterThan(0.75);
    expect(r.jaccard).toBeLessThan(0.5);
    expect(r.jaccard).toBeGreaterThanOrEqual(0.25);
  });

  it('otisak sadrzaja je deterministican i ne nosi tekst (samo brojeve)', () => {
    const xml = documentXml(rad(1));
    const p = extractParagraphTextsFromDocx(xml);
    const x = computeFingerprint({ headings: [], bodyParagraphs: p });
    const y = computeFingerprint({ headings: [], bodyParagraphs: p });
    expect(x).toEqual(y);
    expect(x.content!.sketch).toHaveLength(128);
    expect(x.content!.sketch.every((n) => Number.isInteger(n) && n >= 0 && n < 2 ** 32)).toBe(true);
    expect(Object.keys(x.content!).sort()).toEqual(['shingles', 'sketch', 'words']);
    expect(typeof x.content!.words).toBe('number');
    expect(typeof x.content!.shingles).toBe('number');
    // Izvjestaj i povijest ne salju tijelo pa im otisak ostaje bez sadrzaja (isti oblik kao prije).
    expect(computeFingerprint({ title: 'Naslov rada o necemu', headings: [] })).not.toHaveProperty('content');
  });

  it('dijakritici i velika slova ne mijenjaju otisak sadrzaja; druga rijec ga mijenja', () => {
    const t = odlomci(21, 4);
    const s = computeFingerprint({ bodyParagraphs: t }).content!;
    const upper = computeFingerprint({ bodyParagraphs: t.map((x) => x.toUpperCase().replace(/C/g, 'Č')) }).content!;
    expect(upper.sketch).toEqual(s.sketch);
    const drugo = computeFingerprint({ bodyParagraphs: odlomci(22, 4) }).content!;
    expect(drugo.sketch).not.toEqual(s.sketch);
  });

  it('razlikovni naslov: genericki, kratki i naslovnica ustanove nisu; susjedni stvarni naslovi jesu', () => {
    for (const t of ['', 'Uvod', 'Sadržaj', 'Zaključak', 'Završni rad', 'Popis literature', 'Kratak rad', 'Sveučilište u Zagrebu', 'Sveučilište Sjever']) {
      expect(isDistinctiveTitle(normalize(t)), t).toBe(false);
    }
    for (const t of ['Energetska tranzicija', 'Fakultetski sport i zdravlje studenata', 'Uvod u kvantnu kriptografiju', 'Sveučilišni studenti i zaposlenje']) {
      expect(isDistinctiveTitle(normalize(t)), t).toBe(true);
    }
    // Neocekivan oblik iz jsonb-a nije razlikovan (ne baca).
    expect(isDistinctiveTitle(undefined as unknown as string)).toBe(false);
  });

  it('otisak slota iz jsonb-a s pokvarenim sadrzajem ne prolazi i ne baca', () => {
    const slot = repairFingerprint(stvarni, rad(1));
    const kandidat = repairFingerprint(stvarni, rad(1));
    for (const content of [{ words: 1, shingles: 500, sketch: [] }, { words: 1, shingles: 500, sketch: ['x'] }, { words: 1, shingles: 'x', sketch: slot.content!.sketch }]) {
      expect(contentResemblance(content as never, kandidat.content)).toBeNull();
    }
  });
});
