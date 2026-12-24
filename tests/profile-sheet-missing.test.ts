import { beforeEach, describe, expect, it, vi } from 'vitest';
import { closeProfileSheet, focusMissingProfileField, openProfileSheet } from '../src/ui/profile-sheet';

/** "Gotovo" u listu profila bez potpunog profila mora reći koje polje nedostaje. */
const polje = (id: string) => document.getElementById(id) as HTMLSelectElement;
const poruke = () => [...document.querySelectorAll('.field-error')].map((el) => el.textContent);

function odaberi(id: string, value: string): void {
  polje(id).value = value;
  polje(id).dispatchEvent(new Event('change', { bubbles: true }));
}

beforeEach(() => {
  document.body.innerHTML = '<div id="profileSheet">'
    + '<div class="field"><select id="institutionSelect"><option value="" selected></option><option value="unizg">U</option></select></div>'
    + '<div class="field"><select id="unitSelect"><option value="" selected></option><option value="fer">F</option></select></div>'
    + '<div class="field"><select id="programSelect" aria-describedby="hint"><option value="" selected></option><option value="s">S</option></select></div>'
    + '</div>';
});

describe('poruka uz polje koje nedostaje', () => {
  it('imenuje fakultet, veže se uz polje i nestaje nakon odabira', () => {
    expect(focusMissingProfileField()).toBe(true);
    const fakultet = polje('unitSelect');
    expect(poruke()).toEqual(['Odaberi fakultet']);
    expect(document.activeElement).toBe(fakultet);
    expect(fakultet.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(fakultet.getAttribute('aria-describedby')!)?.textContent).toBe('Odaberi fakultet');
    // Ponovljeni klik ne gomila poruke ni reference.
    focusMissingProfileField();
    expect(poruke()).toEqual(['Odaberi fakultet']);
    expect(fakultet.getAttribute('aria-describedby')!.split(' ')).toHaveLength(1);
    // Sveučilište samo ne popunjava fakultet.
    odaberi('institutionSelect', 'unizg');
    expect(poruke()).toEqual(['Odaberi fakultet']);
    odaberi('unitSelect', 'fer');
    expect(poruke()).toEqual([]);
    expect(fakultet.hasAttribute('aria-invalid')).toBe(false);
    expect(fakultet.hasAttribute('aria-describedby')).toBe(false);
  });

  it('imenuje studij kad nedostaje samo studij i čuva postojeći opis', () => {
    polje('unitSelect').value = 'fer';
    expect(focusMissingProfileField()).toBe(true);
    const studij = polje('programSelect');
    expect(poruke()).toEqual(['Odaberi studij']);
    expect(studij.getAttribute('aria-describedby')).toBe('hint programSelectError');
    expect(polje('unitSelect').hasAttribute('aria-invalid')).toBe(false);
    odaberi('programSelect', 's');
    expect(poruke()).toEqual([]);
    expect(studij.getAttribute('aria-describedby')).toBe('hint');
  });

  it('otvaranje samo fokusira polje, a zatvaranje briše poruku', () => {
    vi.useFakeTimers();
    openProfileSheet();
    vi.runAllTimers();
    vi.useRealTimers();
    expect(poruke()).toEqual([]);
    focusMissingProfileField();
    closeProfileSheet();
    expect(poruke()).toEqual([]);
    expect(polje('unitSelect').hasAttribute('aria-invalid')).toBe(false);
  });
});
