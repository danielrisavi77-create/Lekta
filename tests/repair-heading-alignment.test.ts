import { expect, it } from 'vitest';
import { alignmentFixer } from '../src/repair/fixers';

const paragraph = (id: string, attrs: string) =>
  `<w:style w:type="paragraph" w:styleId="${id}">${attrs}</w:style>`;
const from = (id: string) => `<w:basedOn w:val="${id}"/>`;
const jc = (val: string) => `<w:jc w:val="${val}"/>`;
const align = (val: string) => `<w:pPr>${jc(val)}</w:pPr>`;
const doc = '<w:document><w:body>' +
  '<w:p><w:pPr><w:pStyle w:val="Poglavlje"/><w:jc w:val="center"/></w:pPr><w:r><w:t>Uvod</w:t></w:r></w:p>' +
  '<w:p><w:pPr><w:pStyle w:val="Tekst"/></w:pPr><w:r><w:t>Tekst dokumenta</w:t></w:r></w:p>' +
  '</w:body></w:document>';

it('čuva izvorno poravnanje iz oba lanca nasljeđivanja, uključujući prilagođeni naslov', () => {
  const osnovni = '<w:style w:type="paragraph" w:default="1" w:styleId="Standard">';
  const localized = '<w:name w:val="Naslov 1"/>' + from('Most');
  const custom = from('Tekst') + '<w:pPr><w:keepNext/>';
  const unrelated =
    paragraph('Heading3', from('Standard') + align('right')) +
    paragraph('Heading4', from('Zasebni')) + paragraph('Zasebni', align('center')) +
    paragraph('Redak', from('Standard') + '<w:pPr><w:outlineLvl w:val="9"/></w:pPr>') +
    '<w:style w:type="paragraph" w:styleId="Prazni"/>' +
    '<w:style w:type="character" w:styleId="Heading5"><w:basedOn w:val="Standard"/></w:style>';
  const styles = (fixed: boolean) => '<w:styles>' +
    osnovni + align(fixed ? 'both' : 'right') + '</w:style>' +
    paragraph('Tekst', from('Standard') + align(fixed ? 'both' : 'center')) +
    paragraph('Most', from('Standard')) +
    paragraph('Poglavlje', localized + (fixed ? align('right') : '')) +
    paragraph('Dio', custom + (fixed ? jc('center') : '') + '<w:outlineLvl w:val="1"/></w:pPr>') +
    unrelated + '</w:styles>';
  const first = alignmentFixer({ documentXml: doc, stylesXml: styles(false) }, 'both', true);
  expect(first.parts.stylesXml).toBe(styles(true));
  expect(first.parts.documentXml).toBe(doc);
  const second = alignmentFixer(first.parts, 'both', true);
  expect(second.applied).toBe(false);
  expect(second.parts).toEqual(first.parts);
});

it.each(['', 'center'])('čuva i implicitno poravnanje ili vrijednost iz docDefaults (%s)', (fallback) => {
  const defaults = fallback ? '<w:docDefaults><w:pPrDefault>' + align(fallback) + '</w:pPrDefault></w:docDefaults>' : '';
  const styles = (fixed: boolean) => '<w:styles>' + defaults +
    paragraph('Normal', fixed ? align('both') : '') +
    paragraph('Heading1', from('Normal') + (fixed ? align(fallback || 'left') : '')) + '</w:styles>';
  const result = alignmentFixer({ documentXml: doc, stylesXml: styles(false) }, 'both');
  expect(result.parts.stylesXml).toBe(styles(true));
});

it('ne proglašava dugi naslov s lokaliziranim imenom stilom tijela niti mu briše izravno poravnanje', () => {
  const title = '<w:name w:val="Naslov 1"/>' + from('Normal');
  const styles = (fixed: boolean) => '<w:styles>' +
    paragraph('Normal', align(fixed ? 'both' : 'left')) +
    paragraph('Poglavlje', title + (fixed ? align('left') : '')) + '</w:styles>';
  const documentXml = doc.replace('<w:pStyle w:val="Tekst"/>', '').replace('Uvod', '1. UVOD U PRAVO').replace('center', 'left');
  const result = alignmentFixer({ documentXml, stylesXml: styles(false) }, 'both', true);
  expect(result.parts).toEqual({ documentXml, stylesXml: styles(true) });
});

it('lijevo poravnanje uklanja obostrano samo u glavnom tekstu i samo uz dubinski odabir', () => {
  const block = (props: string, text: string) =>
    '<w:p><w:pPr>' + props + '</w:pPr><w:r><w:t>' + text + '</w:t></w:r></w:p>';
  const special = block('<w:pStyle w:val="Heading1"/>' + jc('both'), '1. Uvod') +
    block(jc('center'), 'Naslov slike') + block(jc('right'), 'Potpis') + block(jc('distribute'), 'Poseban razmak') +
    block('<w:ind w:left="720"/>' + jc('both'), 'Izdvojeni citat') +
    '<w:tbl><w:tr><w:tc>' + block(jc('both'), 'Ćelija') + '</w:tc></w:tr></w:tbl>';
  const xml = (direct: boolean) => '<w:document><w:body>' + special +
    block(direct ? jc('both') : '', 'Primjer običnog odlomka u glavnom tekstu.') +
    block(direct ? '<w:jc w:val="both"></w:jc>' : '', 'Još jedan odlomak glavnog teksta.') +
    '</w:body></w:document>';
  const stylesXml = '<w:styles>' + paragraph('Normal', align('left')) +
    paragraph('Heading1', from('Normal')) + '</w:styles>';
  const input = { documentXml: xml(true), stylesXml };
  expect(alignmentFixer(input, 'left', false).parts).toEqual(input);
  const fixed = alignmentFixer(input, 'left', true);
  expect(fixed.applied).toBe(true);
  expect(fixed.parts.documentXml).toBe(xml(false));
  expect(alignmentFixer(fixed.parts, 'left', true).applied).toBe(false);
  const noStyle = { ...input, stylesXml: '<w:styles/>' };
  expect(alignmentFixer(noStyle, 'left', true).parts).toEqual(noStyle);
});
