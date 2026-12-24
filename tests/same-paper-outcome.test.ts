import { describe, expect, it } from 'vitest';
import {
  holdSentRepair, holdUnlockedReport, sentRepairFor, settleSentRepair, showSentRepair, takeUnlockedReport,
} from '../src/ui/same-paper-outcome';

const datoteka = (sadrzaj: string, ime = 'rad.docx', lastModified = 1) => new File([sadrzaj], ime, { lastModified });
const rezultat = (score = 80) => ({ settings: { workType: 'final' }, score, checks: [{ id: 'font', status: 'pass' }] });

describe('ishod pripada datoteci', () => {
  it('otkljucani izvjestaj preuzima samo isti rad, i to jednom', async () => {
    const izvor = { ...rezultat(), fullReport: { traceToken: 't' }, fullReportSlotId: 's' };
    holdUnlockedReport(izvor, datoteka('aaaa'));
    // Jednako ime, velicina i vrijeme nisu dovoljni: sadrzaj je drugi.
    for (const tudji of [datoteka('aaab'), datoteka('aaaa', 'drugi.docx'), datoteka('aaaa', 'rad.docx', 2), null]) {
      const novi = rezultat();
      expect(await takeUnlockedReport(novi, tudji)).toBe('');
      expect(novi).not.toHaveProperty('fullReport');
    }
    const novi = rezultat();
    expect(await takeUnlockedReport(novi, datoteka('aaaa'))).toBe('Puni izvještaj je otključan.');
    expect(novi).toMatchObject({ fullReport: { traceToken: 't' }, fullReportSlotId: 's' });
    expect(await takeUnlockedReport(rezultat(), datoteka('aaaa'))).toBe('');
  });

  it('isti rad s drukcijim provjerama ne dobiva izvjestaj nego poruku', async () => {
    holdUnlockedReport({ ...rezultat(), fullReport: {} }, datoteka('aaaa'));
    const novi = rezultat(70);
    expect(await takeUnlockedReport(novi, datoteka('aaaa'))).toBe('Izvještaj je otključan, klikni ponovno.');
    expect(novi).not.toHaveProperty('fullReport');
  });

  it('poslani popravak vraca se istom radu dok ishod nije viden', async () => {
    const mount = document.createElement('div'), file = datoteka('aaaa');
    const p = { file, wrap: document.createElement('div'), items: [], textItems: [], handle: null, result: 1, done: false };
    holdSentRepair(p);
    expect(await sentRepairFor(datoteka('aaab'))).toBeNull();
    expect(await sentRepairFor(datoteka('aaaa'))).toBe(p);
    showSentRepair(p, mount, 2, file);
    showSentRepair(p, mount, 3, file);
    expect(mount.querySelectorAll('[data-repair-earlier]')).toHaveLength(1);
    expect(p.result).toBe(3);
    settleSentRepair(p, false);
    expect(await sentRepairFor(file)).toBe(p);
    showSentRepair(p, mount, 4, file);
    expect(await sentRepairFor(file)).toBeNull();
    holdSentRepair(p);
    settleSentRepair(p, true);
    expect(await sentRepairFor(file)).toBeNull();
  });
});
