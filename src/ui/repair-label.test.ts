import { describe, expect, it } from 'vitest';
import repairMap from '../../data/profiles/repair-map.json';
import type { RuleEntry } from '../profiles/profile-schema';
import { buildAllRepairableItems } from './repair-item-assembly';

const MAP = repairMap as unknown as Record<string, RuleEntry[]>;

// Profil s ciljem za svaku dimenziju: slim zapisi bez `value` inace ne daju stavku.
const PROFILE = {
  margins: { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 },
  font: ['Times New Roman'],
  size: [12],
  spacing: 1.5,
  justify: true,
  paperSizes: ['A4'],
};

// Rijeci bez kvacica koje su stvarno u oznakama mape, i srodne koje ondje ne smiju zavrsiti.
const BEZ_KVACICA = [
  'velicina', 'velicine', 'predlozak', 'preporucena', 'preporuceni', 'asimetricna', 'polozeni', 'opce',
  'sadrzaj', 'biljeske', 'podnozje', 'zaglavlje_', 'stranicenje', 'uskladivanje', 'clanak', 'tehnicka',
];

function sirove(labels: readonly string[]): string[] {
  return labels.filter((label) => (label.toLowerCase().match(/\p{L}+/gu) ?? []).some((w) => BEZ_KVACICA.includes(w)));
}

/** Oznake koje student vidi: isti sastavljac koji koristi sucelje, samo stavke iz mape. */
function shown(id: string): Array<{ raw: string; label: string }> {
  const entries = MAP[id];
  return buildAllRepairableItems({ result: { checks: [], issues: [] }, profile: PROFILE, entries, includeNonViolated: true })
    .flatMap((item) => {
      const entry = entries.find((e) => e.ruleId === item.ruleId && e.fixerId === item.fixerId);
      return entry ? [{ raw: String(entry.label), label: item.label }] : [];
    });
}

const ALL = Object.keys(MAP).flatMap((id) => shown(id).map((x) => ({ id, ...x })));

describe('oznake popravaka koje student vidi', () => {
  it('mjeri svaku oznaku iz mape koja moze postati stavka', () => {
    const uMapi = new Set(Object.values(MAP).flat()
      .filter((e) => e.fixerId && e.checkId && ((e.autoFixable && e.status === 'verified') || (e.recommended && e.status === 'advisory')))
      .map((e) => String(e.label)));
    expect(uMapi.size).toBeGreaterThan(50);
    const izmjereno = new Set(ALL.map((x) => x.raw));
    expect([...uMapi].filter((label) => !izmjereno.has(label))).toEqual([]);
  });

  it('negativna kontrola: sirove oznake iz mape obaraju provjeru', () => {
    expect(sirove(ALL.map((x) => x.raw))).toContain('Velicina slova');
    expect(sirove(['Veličina slova'])).toEqual([]);
  });

  it('nijedna prikazana oznaka nema rijec bez kvacica ni internu biljesku', () => {
    const labels = [...new Set(ALL.map((x) => x.label))];
    expect(sirove(labels)).toEqual([]);
    expect(labels.filter((l) => /vidi napomenu|odstupa od|provjera je|hrvatskih znakova/i.test(l))).toEqual([]);
  });

  it('dvije razlicite oznake istog profila ostaju razlicite', () => {
    const spojene: string[] = [];
    for (const id of Object.keys(MAP)) {
      const items = shown(id);
      const raw = new Set(items.map((x) => x.raw)).size;
      const prikaz = new Set(items.map((x) => x.label)).size;
      if (raw !== prikaz) spojene.push(id);
    }
    expect(spojene).toEqual([]);
  });

  it('ispravlja rijec, a dodatak o vrijednosti ili dijelu rada cuva', () => {
    const labels = new Set(ALL.map((x) => x.label));
    for (const label of [
      'Veličina slova', 'Veličina slova (11 ili 12 pt)', 'Veličina fusnote (preporuka)',
      'Veličina slova · Katedra za preradu polimera', 'Margine (lijeva asimetrična)', 'Font (predložak, preporuka)',
    ]) expect(labels).toContain(label);
  });
});
