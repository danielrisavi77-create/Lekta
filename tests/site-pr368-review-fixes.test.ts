// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZAGREB_CATALOG } from '../src/catalog/catalog-loader';
import { safeStorageGet, safeStorageSet, STORAGE_KEYS } from '../src/shared/browser-storage';
import { openSiteProfileDrawer } from '../src/shared/site-profile-drawer';
import { openSiteCommandDialog } from '../src/shared/site-command-dialog';
import { wireSiteMenu } from '../src/shared/site-chrome';
import { visibleProgramsForUnit } from '../src/ui/work-selection';
import { mountIntakeController, type IntakeControllerDependencies } from '../src/routes/intake/intake-controller';
import type { IntakeOk } from '../src/docx/intake-gate';

/** Nalazi review PR-a 368: svaki test pada bez popravka i prolazi s njim. */

function undergraduateProfile(): { institution: string; unit: string; program: string } {
  for (const inst of ZAGREB_CATALOG) {
    for (const unit of inst.units) {
      const program = visibleProgramsForUnit([], unit).find((p) => /prijediplomski|preddiplomski/i.test(p) && !/integrirani|diplomski studij/i.test(p));
      if (program) return { institution: inst.id, unit: unit.id, program };
    }
  }
  throw new Error('nema preddiplomskog studija u katalogu');
}

describe('PR 368 (a): drawer cuva spremljenu vrstu rada', () => {
  beforeEach(() => { localStorage.clear(); document.body.innerHTML = '<button id="t"></button>'; });
  it('spremljeni "final" na preddiplomskom studiju ostaje "final", ne postaje "seminar"', () => {
    const profile = undergraduateProfile();
    expect(safeStorageSet(STORAGE_KEYS.preferences, { ...profile, workType: 'final' })).toBe(true);
    openSiteProfileDrawer(document, document.getElementById('t')!, () => undefined);
    const program = document.querySelector<HTMLSelectElement>('#siteProfileProgram')!;
    const work = document.querySelector<HTMLSelectElement>('#siteProfileWorkType')!;
    expect(program.value).toBe(profile.program);
    expect(work.value).toBe('final');
    // promjena studija i dalje primjenjuje razinski default
    program.dispatchEvent(new Event('change'));
    expect(work.value).toBe('seminar');
    document.querySelector<HTMLDialogElement>('dialog')!.close();
  });
});

describe('PR 368 (b): mobilni list ima dostupnu kontrolu zatvaranja', () => {
  it('gumb u listu zatvara list i vraca fokus na hamburger', () => {
    document.body.innerHTML = '<header data-site-chrome><button id="mobileMenuBtn"></button></header><nav id="mobileNav"><a href="/">x</a></nav>';
    const ctl = new AbortController();
    wireSiteMenu(document, ctl.signal);
    const btn = document.getElementById('mobileMenuBtn')!;
    const sheet = document.getElementById('mobileNav')!;
    btn.click();
    expect(sheet.classList.contains('open')).toBe(true);
    const close = sheet.querySelector<HTMLButtonElement>('[data-site-menu-close]')!;
    expect(close.getAttribute('aria-label')).toBe('Zatvori izbornik');
    close.click();
    expect(sheet.classList.contains('open')).toBe(false);
    expect(document.activeElement).toBe(btn);
    ctl.abort();
  });
});

describe('PR 368 (c): uklanjanje profila iz URL-a preživljava upload handoff', () => {
  const accepted: IntakeOk = {
    kind: 'ok', quickStats: null, suspicious: false, suspicionReason: null,
    capability: { canAnalyze: true, canRepair: true, totalDeclaredBytes: 64, entryCount: 4, repairBlocker: null },
  };
  it('handoff se racuna pri navigaciji iz trenutnog search-a', async () => {
    document.body.innerHTML = `<main id="intakeStage" data-intake-state="idle"><button id="intakeDropzone" type="button"></button>
      <input id="intakeFile" type="file" hidden><strong id="intakeFileName"></strong><p id="intakeStatus"></p><p id="intakeError" hidden></p>
      <button id="intakeMemoryAction" type="button" hidden></button></main>`;
    let search = '?unit=fer&work=diplomski';
    const navigate = vi.fn();
    const file = new File([new Uint8Array(64)], 'a.docx');
    const deps: IntakeControllerDependencies = {
      maxUploadBytes: 128,
      inspectFile: vi.fn(async () => accepted),
      createSession: vi.fn(async () => ({
        schemaVersion: 1 as const, id: '123e4567-e89b-42d3-a456-426614174000', createdAt: 1, expiresAt: 2,
        document: { name: 'a.docx', type: '', lastModified: 1, bytes: new ArrayBuffer(4) }, intake: accepted,
      })),
      persistentStore: { put: vi.fn(async () => undefined), delete: vi.fn(async () => undefined) },
      navigate, transitionDelayMs: 0,
      handoffSearch: () => search,
    };
    const controller = mountIntakeController(document, deps);
    search = ''; // drawer je uklonio profil i ocistio URL
    await controller.selectFile(file);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.calls[0]![0]).not.toContain('unit=');
    expect(navigate.mock.calls[0]![0]).not.toContain('work=');
  });
});

describe('PR 368 (d): Kazalo se zatvara pri odabiru odredista na istoj stranici', () => {
  afterEach(() => { document.body.innerHTML = ''; });
  it('klik na rezultat zatvara dijalog; klik uz Ctrl ga ne zatvara', () => {
    document.body.innerHTML = '<button id="t"></button>';
    openSiteCommandDialog(document, document.getElementById('t') as HTMLButtonElement);
    const dialog = document.querySelector<HTMLDialogElement>('.site-command-dialog')!;
    expect(dialog.open).toBe(true);
    const link = dialog.querySelector<HTMLAnchorElement>('a')!;
    link.setAttribute('href', '#pricing');
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
    expect(dialog.open).toBe(true);
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    expect(dialog.open).toBe(false);
  });
});
