// @vitest-environment node
/** T84 RD-2 (Codex R9 na #294): zaseban razlog i poruka za strop pokusaja bez izmjena. */
import { describe, expect, it } from 'vitest';
import { repairRateLimitMessage } from '../src/report/repair-rate-limit-message';

describe('repairRateLimitMessage', () => {
  it('attempts_daily kaze da kvota i pravo NISU potroseni i da je prozor 24 sata', () => {
    const msg = repairRateLimitMessage('attempts_daily');
    expect(msg).toContain('pokušaja bez izmjena');
    expect(msg).toContain('ni kvota ni pravo nisu potrošeni');
    expect(msg).toContain('zahtjev nije uspio');
    expect(msg).toContain('24 sata');
  });

  it('recheck_slot kaze da je dosegnut strop ponovnih popravaka rada i da novo pravo nije potroseno (H1)', () => {
    const msg = repairRateLimitMessage('recheck_slot');
    expect(msg).toContain('ponovnih popravaka ovog rada');
    expect(msg).toContain('Novo pravo nije potrošeno');
  });

  it('free_total kaze da su besplatni popravci za danas potroseni, a analiza i dokument su dostupni', () => {
    const msg = repairRateLimitMessage('free_total');
    expect(msg).toContain('Besplatni popravci za danas su potrošeni');
    expect(msg).toContain('sutra');
    expect(msg).toContain('Analiza i dalje radi');
    expect(msg).toContain('dokument nije izgubljen');
    expect(msg).not.toMatch(/[\u2013\u2014]/);
  });

  it('ostali razlozi zadrzavaju dosadasnje poruke', () => {
    expect(repairRateLimitMessage('paid_daily')).toContain('Dnevni limit zahtjeva');
    expect(repairRateLimitMessage('free_ip')).toContain('mrežu/uređaj');
    expect(repairRateLimitMessage('free_user')).toContain('besplatnih popravaka');
  });

  it('izvan besplatnog nacina nijedna poruka ne spominje besplatno (uz naplatu besplatnih popravaka nema)', () => {
    for (const reason of ['paid_daily', 'recheck_slot', 'attempts_daily', undefined] as const) {
      expect(repairRateLimitMessage(reason)).not.toMatch(/besplat/i);
    }
  });
});
