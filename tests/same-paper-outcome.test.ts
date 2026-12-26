import { describe, expect, it } from 'vitest';
import {
  holdSentRepair, holdUnlockedReport, releaseSentRepair, repairSuperseded, replaceSentRepair, sentRepairFor, settleSentRepair, showSentRepair,
  takeUnlockedReport, type SentRepairStatus,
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
    const mount = document.createElement('div'), file = datoteka('aaaa'), p = poslani(file);
    holdSentRepair(p);
    expect(await sentRepairFor(datoteka('aaab'))).toBeNull();
    expect(await sentRepairFor(datoteka('aaaa'))).toBe(p);
    const treci = rezultat();
    showSentRepair(p, mount, rezultat(), file);
    showSentRepair(p, mount, treci, file);
    expect(mount.querySelectorAll('[data-repair-earlier]')).toHaveLength(1);
    expect(p.result).toBe(treci);
    settleSentRepair(p, 'delivered', false);
    expect(await sentRepairFor(file)).toBe(p);
    showSentRepair(p, mount, rezultat(), file);
    expect(await sentRepairFor(file)).toBeNull();
    holdSentRepair(p);
    settleSentRepair(p, 'delivered', true);
    expect(await sentRepairFor(file)).toBeNull();
  });
});

const poslani = (file: File) => {
  const wrap = document.createElement('div');
  wrap.innerHTML = '<button data-posalji>Pošalji na popravak</button><div class="lekta-repair-panel__summary"><p>Server nije uspio.</p><button>Pokušaj ponovno</button></div>';
  return { file, wrap, items: [], textItems: [], handle: null, origin: rezultat(), result: rezultat() as { settings?: unknown }, status: 'running' as SentRepairStatus };
};
const drugiFakultet = () => ({ settings: { workType: 'final', profileDefinitionId: 'pravni' } });

describe('neuspio popravak i promijenjene postavke', () => {
  it.each(['failed', 'checked'] as const)('%s: stari panel ustupa mjesto novom, a poruka ostaje bez gumba', async (status) => {
    const mount = document.createElement('div'), file = datoteka('aaaa'), p = poslani(file), novi = drugiFakultet();
    holdSentRepair(p);
    settleSentRepair(p, status, false);
    expect(await sentRepairFor(file)).toBe(p);
    expect(showSentRepair(p, mount, novi, file)).toBe(false);
    expect(mount.childElementCount).toBe(0);
    mount.innerHTML = '<div id="novi-panel"></div>';
    replaceSentRepair(p, mount);
    expect(mount.lastElementChild?.id).toBe('novi-panel');
    expect(mount.querySelector('[role="alert"]')?.textContent).toContain(status === 'failed' ? 'Server nije uspio.' : 'nije potvrđen');
    expect(mount.querySelector('button')).toBeNull();
    expect(await sentRepairFor(file)).toBeNull();
    expect(releaseSentRepair(p)).toBe(false);
  });

  it('popravak u tijeku, isporucen ili nepoznatog ishoda ostaje vidljiv, ali iz njega se vise ne salje', () => {
    for (const status of ['running', 'delivered', 'unknown'] as const) {
      const mount = document.createElement('div'), file = datoteka('aaaa'), p = poslani(file);
      holdSentRepair(p);
      settleSentRepair(p, status, false);
      expect(repairSuperseded(p)).toBe(false);
      expect(showSentRepair(p, mount, drugiFakultet(), file)).toBe(true);
      expect(mount.firstElementChild).toBe(p.wrap);
      expect(repairSuperseded(p)).toBe(true);
      settleSentRepair(p, 'delivered', true);
    }
  });

  it('nepoznat ishod ceka provjeru popisa popravaka prije novog panela', async () => {
    const mount = document.createElement('div'), file = datoteka('aaaa'), p = poslani(file);
    holdSentRepair(p);
    settleSentRepair(p, 'unknown', true);
    expect(await sentRepairFor(file)).toBe(p);
    expect(showSentRepair(p, mount, drugiFakultet(), file)).toBe(true);
    expect(releaseSentRepair(p)).toBe(true);
    expect(showSentRepair(p, mount, drugiFakultet(), file)).toBe(false);
  });

  it('uz iste postavke ponovni pokusaj ostaje u istom panelu', () => {
    const mount = document.createElement('div'), file = datoteka('aaaa'), p = poslani(file);
    holdSentRepair(p);
    settleSentRepair(p, 'failed', false);
    expect(showSentRepair(p, mount, rezultat(), file)).toBe(true);
    expect(repairSuperseded(p)).toBe(false);
    expect(mount.querySelector('[data-posalji]')).not.toBeNull();
  });
});
