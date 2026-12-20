// @vitest-environment node
/**
 * L2 (DAN-1628) B: povezivanje verzija rada (linkVerdict) ne smije proglasiti isti rad na temelju samo
 * generickih poglavlja ni pregaziti proturjecan naslov ili autora. Ispravak i testovi preneseni iz Ducturine
 * zakrpe nad Lektom (Institution_front_web_chrome packages/lekta, ductura/codex-nalazi.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { documentFingerprintFromResult, linkVerdict } from '../src/history/revision-snapshot';

const generic = [
  { level: 1, text: 'Uvod' }, { level: 1, text: 'Rasprava' }, { level: 1, text: 'Zaključak' },
];
const rad = (title: string, author: string, headings = generic) =>
  documentFingerprintFromResult({ documentStructure: { title, author, headings } });

describe('linkVerdict: genericki naslovi i proturječan identitet', () => {
  it('tri genericka naslova uz razlicit naslov i autora NISU isti rad', () => {
    const a = rad('Klimatske promjene u priobalju', 'Ana Anić');
    const b = rad('Povijest tiskarstva', 'Ivo Ivić');
    expect(linkVerdict(a, b)).not.toBe('same');
  });
  it('tri genericka naslova bez naslova i autora ne povezuju radove', () => {
    expect(linkVerdict(rad('', '', generic), rad('', '', generic))).not.toBe('same');
  });
  it('isti rad s razlikovnim poglavljima bez naslova i autora i dalje je "same"', () => {
    const h = [...generic, { level: 1, text: 'Obnovljivi izvori energije' }, { level: 1, text: 'Pomorski promet' }, { level: 1, text: 'Lučka infrastruktura' }];
    expect(linkVerdict(rad('', '', h), rad('', '', h))).toBe('same');
  });
  it('razlicit naslov ne pregazi se slicnoscu razlikovnih poglavlja', () => {
    const h = [{ level: 1, text: 'Obnovljivi izvori energije' }, { level: 1, text: 'Pomorski promet' }, { level: 1, text: 'Lučka infrastruktura' }];
    expect(linkVerdict(rad('Prvi naslov rada o energiji', 'Ana Anić', h), rad('Drugi naslov rada o prometu', 'Ivo Ivić', h))).not.toBe('same');
  });
});

describe('linkVerdict: isti autor s genericnim poglavljima ne daje "same"', () => {
  it('dva razlicita rada istog autora bez razlikovnih poglavlja traze potvrdu', () => {
    const a = rad('Klimatske promjene u priobalju', 'Ana Anić');
    const b = rad('Povijest tiskarstva', 'Ana Anić');
    expect(linkVerdict(a, b)).not.toBe('same');
  });
});
