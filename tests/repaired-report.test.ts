import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { repairedReportLabel, showRepairedReport, type RepairedReportHost } from '../src/ui/repaired-report';

const report = { file: new File(['x'], 'rad-popravljeno.docx'), result: { score: 92 } };

function host(kind: string): { h: RepairedReportHost; koraci: string[]; present: ReturnType<typeof vi.fn> } {
  const koraci: string[] = [];
  const k = (ime: string) => () => { koraci.push(ime); };
  const present = vi.fn(async () => { koraci.push('prikaz'); });
  return { koraci, present, h: { clearAttachments: k('prilozi'), confirmProfile: k('profil'), adopt: k('preuzmi'), admit: async () => { koraci.push('prijem'); return { kind }; }, present } };
}

describe('izvjestaj popravljenog rada kao glavni', () => {
  it('prikazuje vec izracunat rezultat popravljenog rada, tek nakon prijema i s istim profilom', async () => {
    const { h, koraci, present } = host('accepted');
    expect(await showRepairedReport(report, h)).toBe(true);
    expect(koraci).toEqual(['prilozi', 'profil', 'preuzmi', 'prijem', 'prikaz']);
    expect(present).toHaveBeenCalledWith(report);
  });

  it('odbijen dokument se ne prikazuje', async () => {
    const { h, present } = host('rejected');
    expect(await showRepairedReport(report, h)).toBe(false);
    expect(present).not.toHaveBeenCalled();
  });

  it('bez ponovne analize gumb ne obecava izvjestaj', () => {
    expect(repairedReportLabel(null)).not.toContain('izvještaj');
    expect(repairedReportLabel(report)).toBe('Prikaži novi izvještaj kao glavni');
  });

  it('app.ts za gotov izvjestaj ide tim putem, a ne ciscenjem ekrana', () => {
    const app = readFileSync('src/ui/app.ts', 'utf8');
    const gumb = app.slice(app.indexOf('reloadBtn.onclick='), app.indexOf('summary.appendChild(reloadBtn)'));
    expect(gumb).toContain('presentRepairedReport(repaired');
    expect(gumb.indexOf('if(!repaired)')).toBeLessThan(gumb.indexOf('resetAnalyzer()'));
  });
});
