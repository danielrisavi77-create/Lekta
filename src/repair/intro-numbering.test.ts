import { describe, expect, it } from 'vitest';
import { planIntroNumbering } from './intro-numbering';
import { findParagraphEndAfterMatch, locateBodyHeading } from './xml-patch';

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

  it('autor je raspored slozio sam (naslovnica bez broja, rimski, Uvod od 1): nema sto popraviti', () => {
    const sekcija = (sect: string) => `<w:p><w:pPr><w:sectPr>${sect}</w:sectPr></w:pPr></w:p>`;
    const slozen = (rimski: string, uvod = '<w:pgNumType w:start="1"/>') => {
      const ulaz = rad(ref('footer', 1), { 'footer1.xml': PAGE }, { sect: uvod, prije: sekcija(ref('footer', 1) + rimski) });
      return planIntroNumbering({ ...ulaz, documentXml: ulaz.documentXml.replace(par('Sažetak'), sekcija('<w:pgNumType w:fmt="upperRoman" w:start="1"/>') + par('Sažetak')) }).status;
    };
    expect(slozen('<w:pgNumType w:fmt="upperRoman" w:start="2"/>')).toBe('done');
    // Prijelom sekcije u zadnjem odlomku Wordova sadrzaja (`w:sdt`) isto vrijedi.
    const uSadrzaju = rad(ref('footer', 1), { 'footer1.xml': PAGE }, { sect: '<w:pgNumType w:start="1"/>', prije: `<w:sdt><w:sdtContent>${par('Uvod 1')}${sekcija('<w:pgNumType w:fmt="lowerRoman"/>')}</w:sdtContent></w:sdt>` });
    expect(planIntroNumbering(uSadrzaju).status).toBe('done');
    // Neprekinuta sekcija vrijedi samo kad Uvod vec stoji na novoj stranici.
    const neprekinuta = rad(ref('footer', 1), { 'footer1.xml': PAGE }, { sect: '<w:type w:val="continuous"/><w:pgNumType w:start="1"/>', prije: sekcija('') });
    expect(planIntroNumbering(neprekinuta).status).toBe('blocked');
    const novaStranica = neprekinuta.documentXml.replace('<w:t>Uvod<', '<w:lastRenderedPageBreak/><w:t>Uvod<');
    expect(planIntroNumbering({ ...neprekinuta, documentXml: novaStranica }).status).toBe('done');
    // Arapski brojevi na prednjim listovima ili Uvod koji ne pocinje od 1 nisu trazeni raspored.
    expect(slozen('<w:pgNumType w:start="2"/>')).toBe('blocked');
    expect(slozen('<w:pgNumType w:fmt="upperRoman" w:start="2"/>', '<w:pgNumType w:start="3"/>')).toBe('blocked');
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

describe('planIntroNumbering: samo dodaj broj (continuous)', () => {
  const dodaj = (ulaz: Ulaz) => planIntroNumbering(ulaz, { align: 'center', continuous: true });
  const spremno = (ulaz: Ulaz) => {
    const plan = dodaj(ulaz);
    if (plan.status !== 'ready') throw new Error(plan.status);
    const drugi = dodaj({ ...ulaz, ...plan, headerFooterParts: { ...ulaz.headerFooterParts, ...Object.fromEntries(plan.addedParts.map((p) => [p.name, p.content])) } });
    return { plan, drugi: drugi.status };
  };

  it('dodaje podnozje, naslovnica bez broja, a sekcije i brojanje ostaju isti', () => {
    const { plan, drugi } = spremno(rad(''));
    expect(plan.documentXml.match(/<w:sectPr\b/g)).toHaveLength(1);
    expect(plan.documentXml).toContain('<w:titlePg/>');
    expect(plan.documentXml).not.toContain('pgNumType');
    expect(plan.addedParts).toHaveLength(1);
    expect(plan.insertedBreak).toBe(false);
    expect(drugi).toBe('done');
  });

  it('tekst podnozja ostaje na svim stranicama, i na naslovnici', () => {
    const { plan, drugi } = spremno(rad(ref('footer', 1), { 'footer1.xml': par('Ime Prezime') }));
    expect(vidljivo(plan.addedParts[0].content)).toContain('Ime Prezime');
    expect(plan.documentXml).toContain(ref('footer', 1, 'first'));
    expect(drugi).toBe('done');
  });

  it('rad bez naslova Uvod dobiva broj, a rad koji pocinje Uvodom ga ima i na prvoj stranici', () => {
    const bez = rad('');
    expect(spremno({ ...bez, documentXml: bez.documentXml.replace('<w:t>Uvod</w:t>', '<w:t>Pocetak</w:t>') }).plan.documentXml).toContain('titlePg');
    const odUvoda = rad(ref('header', 1), { 'header1.xml': par('Zaglavlje') });
    const xml = odUvoda.documentXml.replace(par('NASLOVNICA'), '').replace(par('Sažetak'), '');
    expect(spremno({ ...odUvoda, documentXml: xml }).plan.documentXml).not.toMatch(/titlePg|w:type="first"/);
  });

  it('postojeci broj: nema sto dodati; razlicite parne i neparne stranice: ne dira se', () => {
    expect(dodaj(rad(ref('footer', 1), { 'footer1.xml': PAGE })).status).toBe('done');
    expect(dodaj(rad('', {}, { settings: '<w:settings><w:evenAndOddHeaders/></w:settings>' })).status).toBe('blocked');
  });
});

describe('naslov na razini tijela u velikom radu', () => {
  const jeUvod = (tekst: string) => tekst === 'Uvod';
  const omoti = [
    `<w:tbl><w:tr><w:tc>${par('Uvod')}</w:tc></w:tr></w:tbl>`,
    `<w:sdt><w:sdtContent>${par('Uvod')}</w:sdtContent></w:sdt>`,
    `<w:p><w:r><w:t>Okvir</w:t><w:pict><w:txbxContent>${par('Uvod')}</w:txbxContent></w:pict></w:r></w:p>`,
    `<w:tbl><w:tr><w:tc><w:tbl><w:tr><w:tc>${par('a')}</w:tc></w:tr></w:tbl>${par('Uvod')}</w:tc></w:tr></w:tbl>`,
    `<!-- <w:tbl> -->`,
  ];

  it('preskace isti naslov u tablici, ugnijezdenoj tablici, kontroli sadrzaja i okviru', () => {
    const prije = `<w:body>${omoti.join(par('tekst'))}`;
    const xml = `${prije}${par('Uvod')}${par('kraj')}</w:body>`;
    expect(locateBodyHeading(xml, jeUvod)?.start).toBe(prije.length);
    expect(findParagraphEndAfterMatch(xml, jeUvod)).toBe(prije.length + par('Uvod').length);
    expect(locateBodyHeading(`<w:body>${omoti.join('')}</w:body>`, jeUvod)).toBeNull();
  });

  it('trajanje raste s duljinom rada, ne s njezinim kvadratom', () => {
    const rad = (n: number) => `<w:body>${`<w:tbl><w:tr><w:tc>${par('celija')}</w:tc></w:tr></w:tbl>${par('x'.repeat(400))}`.repeat(n)}</w:body>`;
    const trajanje = (xml: string) => {
      const pocetak = performance.now();
      expect(locateBodyHeading(xml, jeUvod)).toBeNull();
      expect(findParagraphEndAfterMatch(xml, jeUvod)).toBe(-1);
      return performance.now() - pocetak;
    };
    trajanje(rad(500));
    const mali = Math.min(...[1, 2, 3].map(() => trajanje(rad(1000))));
    // Osam puta dulji rad: linearno oko 8, kvadratno oko 64.
    expect(trajanje(rad(8000)) / mali).toBeLessThan(30);
  });
});

describe('Zaštita postojećih rubova stranice', () => {
  const dodaj = (input: Ulaz) => planIntroNumbering(input, { continuous: true }).status;
  it.each(['str. 0', 'Stranica 3 od 8', '12'])('ne dodaje drugi broj uz %s', (text) => {
    expect(dodaj(rad(ref('footer', 1), { 'footer1.xml': par(text) }))).toBe('blocked');
  });
  it('ne briše posebno podnožje naslovnice radi novog broja', () => {
    const input = rad(ref('footer', 1, 'first'), { 'footer1.xml': par('Potpis') }, { sect: '<w:titlePg/>' });
    expect(dodaj(input)).toBe('blocked');
  });
  it('ne bira između dva zadana podnožja', () => {
    expect(dodaj(rad(ref('footer', 1).repeat(2), { 'footer1.xml': par('') }))).toBe('blocked');
  });
  it('prepoznaje malo slovo u postojećem polju i ne dodaje novo', () => {
    expect(dodaj(rad(ref('header', 1), { 'header1.xml': '<w:p><w:fldSimple w:instr="page"/></w:p>' }))).toBe('done');
  });
});

it('bez veza paketa ne umeće prijelom i ne obećava broj koji ne može povezati', () => {
  const input = { ...rad(''), relsXml: '' };
  expect(planIntroNumbering(input).status).toBe('blocked');
  expect(planIntroNumbering(input, { continuous: true }).status).toBe('blocked');
});

it('zamjenjuje samo zasebnu završnu nulu iza oznake stranice', () => {
  const plan = (n:string) => planIntroNumbering(rad(ref('footer',1), {
    'footer1.xml': par('str. ').replace('</w:p>', '<w:r><w:t>'+n+'</w:t></w:r></w:p>'),
  }), {continuous:true});
  expect(plan('0')).toMatchObject({status:'ready',mode:'placeholder',insertedBreak:false});
  expect(plan('8').status).toBe('blocked');
});

it('prikaz broja već na prvoj stranici traži rad bez prijeloma i Uvoda', () => {
  const input = rad('');
  expect(planIntroNumbering(input,{continuous:true,showFirst:true}).status).toBe('blocked');
  input.documentXml = input.documentXml.replace('Uvod','Tema');
  expect(planIntroNumbering(input,{continuous:true,showFirst:true})).toMatchObject({status:'ready',insertedBreak:false});
});

it('Uvod s vlastitim početkom i praznim prvim podnožjem zadržava prijelom i brojanje', () => {
  const prije = '<w:p><w:pPr><w:sectPr><w:pgSz w:w="11906"/></w:sectPr></w:pPr></w:p>';
  const radSPrvom = (tekst: string) => rad(ref('footer', 1, 'first'), {'footer1.xml':tekst},
    {prije, sect:'<w:pgNumType w:start="1"/><w:titlePg/>'});
  const {plan,sekcije} = izvedi(radSPrvom('<w:p/>'));
  expect(plan).toMatchObject({mode:'existing-intro', insertedBreak:false});
  expect(sekcije[0]).not.toContain('footerReference');
  expect(sekcije[1].match(/footerReference/g)).toHaveLength(2);
  expect(planIntroNumbering(radSPrvom(par('Potpis'))).status).toBe('blocked');
});
