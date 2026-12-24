import { describe, expect, it } from 'vitest';
import { planIntroNumbering } from './intro-numbering';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const PAGE = '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';
const par = (text: string, extra = '') => `<w:p><w:r><w:t>${text}</w:t>${extra}</w:r></w:p>`;
const PRIJELOM = '<w:br w:type="page"/>';

/** Rad s jednom sekcijom; `dijelovi` su zaglavlja i podnozja na koja upucuju `refs`. */
function rad(refs: string, dijelovi: Record<string, string> = {}, opts: { prije?: string; sect?: string; settings?: string } = {}) {
  const documentXml = `<w:document ${NS}><w:body>${par('NASLOVNICA')}${par('Sažetak')}${opts.prije ?? ''}${par('Uvod')}${par('Tijelo')}<w:sectPr>${refs}<w:pgSz w:w="11906" w:h="16838"/>${opts.sect ?? ''}<w:docGrid w:linePitch="360"/></w:sectPr></w:body></w:document>`;
  const relsXml = `<Relationships>${Object.keys(dijelovi).map((ime, i) => `<Relationship Id="rId${i + 1}" Type="t" Target="${ime}"/>`).join('')}</Relationships>`;
  return {
    documentXml, relsXml, contentTypesXml: '<Types></Types>', settingsXml: opts.settings,
    headerFooterParts: Object.fromEntries(Object.entries(dijelovi).map(([ime, xml]) => [`word/${ime}`, `<w:${ime.startsWith('h') ? 'hdr' : 'ftr'} ${NS}>${xml}</w:${ime.startsWith('h') ? 'hdr' : 'ftr'}>`])),
    existingNames: Object.keys(dijelovi).map((ime) => `word/${ime}`),
  };
}
const ref = (kind: string, id: number, type = 'default') => `<w:${kind}Reference w:type="${type}" r:id="rId${id}"/>`;
type Ulaz = ReturnType<typeof rad>;
function izvedi(ulaz: Ulaz) {
  const plan = planIntroNumbering(ulaz, { align: 'right' });
  if (plan.status !== 'ready') throw new Error(plan.status);
  const sekcije = plan.documentXml.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g) ?? [];
  const drugi = planIntroNumbering({ ...ulaz, ...plan, headerFooterParts: { ...ulaz.headerFooterParts, ...Object.fromEntries(plan.addedParts.map((p) => [p.name, p.content])) } });
  return { plan, sekcije, drugi: drugi.status };
}
const vidljivo = (xml: string) => [...xml.matchAll(/<w:t>([^<]*)</g)].map((m) => m[1]).join('|');

describe('planIntroNumbering', () => {
  it('broj vec postoji od naslovnice: dobiva shemu, bez novog podnozja, a zaglavlje ostaje i na naslovnici', () => {
    const { plan, sekcije, drugi } = izvedi(rad(ref('header', 1) + ref('footer', 2), { 'header1.xml': par('Naslov rada'), 'footer1.xml': PAGE }));
    expect(plan.addedParts).toEqual([]);
    expect(sekcije).toHaveLength(2);
    expect(sekcije[0]).toContain('w:fmt="lowerRoman" w:start="1"');
    expect(sekcije[0]).toContain('<w:titlePg/>');
    expect(sekcije[0]).toContain(ref('header', 1, 'first'));
    expect(sekcije[0]).not.toContain('footerReference w:type="first"');
    expect(sekcije[1]).toContain('w:fmt="decimal" w:start="1"');
    expect(sekcije[1]).not.toContain('titlePg');
    expect(drugi).toBe('done');
  });

  it('podnozje s tekstom bez broja: broj ide u kopiju, naslovnica zadrzava izvorno podnozje', () => {
    const { plan, sekcije, drugi } = izvedi(rad(ref('footer', 1), { 'footer1.xml': par('Ivan Ogledni') }));
    expect(plan.addedParts).toHaveLength(1);
    expect(plan.addedParts[0].name).toBe('word/footer2.xml');
    expect(plan.addedParts[0].content).toContain('Ivan Ogledni');
    expect(plan.addedParts[0].content).toContain('PAGE');
    expect(sekcije[0]).toContain(ref('footer', 1, 'first'));
    expect(sekcije[0]).toContain(ref('footer', 2));
    expect(sekcije[1]).toContain(ref('footer', 2));
    expect(drugi).toBe('done');
  });

  it('prazno podnozje se zamjenjuje, a postojeci titlePg prelazi s Uvoda na naslovnicu', () => {
    const { plan, sekcije } = izvedi(rad(ref('footer', 1), { 'footer1.xml': '<w:p/>' }, { sect: '<w:titlePg/>' }));
    expect(plan.addedNumber).toBe(true);
    expect(sekcije.map((s) => s.includes('<w:titlePg/>'))).toEqual([true, false]);
    expect(plan.documentXml).not.toContain('r:id="rId1"');
  });

  it.each([
    ['u zasebnom odlomku', `<w:p><w:r>${PRIJELOM}</w:r></w:p>`],
    ['na kraju teksta, pa prazan redak', `${par('Kraj sadržaja', PRIJELOM)}<w:p></w:p>`],
  ])('prijelom stranice prije Uvoda %s ne ostavlja praznu stranicu', (_ime, prije) => {
    const ulaz = rad('', {}, { prije });
    const { plan } = izvedi(ulaz);
    expect(plan.documentXml).not.toContain('w:type="page"');
    expect(vidljivo(plan.documentXml)).toBe(vidljivo(ulaz.documentXml));
    expect(plan.documentXml).toMatch(/<\/w:sectPr><\/w:pPr><\/w:p><w:p><w:r><w:t>Uvod/);
  });

  it('prijelom stranice ispred teksta (ne ispred Uvoda) ostaje', () => {
    expect(izvedi(rad('', {}, { prije: `<w:p><w:r>${PRIJELOM}<w:t>Sadržaj</w:t></w:r></w:p>` })).plan.documentXml).toContain('w:type="page"');
  });

  it.each([
    ['uz broj stoji autorov tekst koji bi nestao s naslovnice', rad(ref('footer', 1), { 'footer1.xml': par('Ivan Ogledni') + PAGE })],
    ['razlicita parna i neparna zaglavlja', rad(ref('footer', 1), { 'footer1.xml': PAGE }, { settings: '<w:settings><w:evenAndOddHeaders/></w:settings>' })],
    ['broj na vlastitoj prvoj stranici', rad(ref('footer', 1) + ref('footer', 2, 'first'), { 'footer1.xml': PAGE, 'footer2.xml': PAGE }, { sect: '<w:titlePg/>' })],
    ['slika u podnozju bez broja', rad(ref('footer', 1), { 'footer1.xml': '<w:p><w:r><w:t>Logo</w:t><w:drawing/></w:r></w:p>' })],
  ])('blocked: %s', (_ime, ulaz) => {
    expect(planIntroNumbering(ulaz).status).toBe('blocked');
  });
});
