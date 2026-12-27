import { expect, it } from 'vitest';
import { buildDocx } from './helpers/docx-builder';
import { applyFixers } from '../src/repair/apply-fixers';
import { buildDefaultRepairRequests } from '../src/repair/default-selection';
import { PARAM_AUTHORITY, resolveParams } from '../src/repair/param-authority';
import { readZip } from '../src/repair/zip-codec';
import { patchBodyProse } from '../src/repair/xml-patch';
import { serverRepairRequest } from '../src/ui/server-repair-request';

const text = 'Ovaj odlomak sadrži dovoljno riječi da bi se prepoznao kao običan tekst u tijelu rada.';
const run = '<w:r><w:rPr><w:rFonts w:asciiTheme="minorHAnsi"/><w:b/><w:sz w:val="20"/></w:rPr><w:t>' + text + '</w:t></w:r>';
const p = (props = '', content = run) => '<w:p><w:pPr>' + props + '</w:pPr>' + content + '</w:p>';
const profile = 'pravo-integrirani-diplomski';

it('isti opseg prolazi kroz klijenta i poslužitelj, a font propisuje profil', () => {
  const [id, entry] = Object.entries(PARAM_AUTHORITY[profile]).find(([, v]) => v.f === 'font-fixer' && v.p.fontName)!;
  const item = { fixerId: 'font-fixer' as const, ruleId: id, violated: true, params: { fontName: 'Nepouzdan' } };
  const request = serverRepairRequest(item, true);
  expect(buildDefaultRepairRequests([item])).toEqual([request]);
  expect(resolveParams(profile, id, item.fixerId, request.params).params).toEqual({ ...entry.p, deep: true, bodyOnly: true });
  expect(serverRepairRequest(item, false).params).toEqual(item.params);
  expect(resolveParams(profile, id, item.fixerId, { deep: true, bodyOnly: 'true' }).params).not.toHaveProperty('bodyOnly');
});

it('mijenja samo tijelo i ostavlja izvorne dijelove paketa i tekst, drugi prolaz je identičan', async () => {
  const special = [
    p('<w:pStyle w:val="Heading1"/>'), p('<w:pStyle w:val="Caption"/>'),
    p('<w:jc w:val="center"/>'), p('<w:ind w:left="900"/>'),
    '<w:tbl><w:tr><w:tc>' + p() + '</w:tc></w:tr></w:tbl>',
    p('', run.replace('<w:rPr>', '<w:rPr><w:rStyle w:val="Code"/>').replace('<w:t>', '<w:fldChar w:fldCharType="begin"/><w:t>')),
  ];
  const body = p('<w:pStyle w:val="FirstParagraph"/><w:spacing w:before="50" w:line="240"/>');
  const bytes = buildDocx({paragraphs: [body, ...special].map(raw => ({raw})), footer: {}, footnotes: [text]});
  const requests = buildDefaultRepairRequests([
    {ruleId:'font',fixerId:'font-fixer',params:{fontName:'Arial'},violated:true},
    {ruleId:'size',fixerId:'font-fixer',params:{fontSizePt:12},violated:true},
    {ruleId:'line',fixerId:'line-spacing-fixer',params:{multiplier:1.5},violated:true},
  ]);
  const result = await applyFixers(bytes, requests);
  expect(result.integrityFailure ?? null).toBeNull();
  expect(result.changelog).toHaveLength(3);
  const after = await readZip(result.docxBytes);
  for (const part of await readZip(bytes)) {
    const data = after.find(e => e.name === part.name)!.data;
    if (part.name !== 'word/document.xml') { expect(data).toEqual(part.data); continue; }
    const xml = new TextDecoder().decode(data);
    for (const protectedXml of special) expect(xml).toContain(protectedXml);
    expect(xml).toContain('w:ascii="Arial"');
    expect(xml).toContain('<w:b/><w:sz w:val="24"/>');
    expect(xml).toContain('w:before="50" w:line="360"');
    expect(xml.match(/<w:t>.*?<\/w:t>/g)).toEqual(new TextDecoder().decode(part.data).match(/<w:t>.*?<\/w:t>/g));
  }
  const again = await applyFixers(result.docxBytes, requests);
  expect(again.integrityFailure ?? null).toBeNull();
  expect(again.changelog).toHaveLength(0);
  expect(again.docxBytes).toBe(result.docxBytes);
});

it('čuva fiksni prored, simbole i dopuštene fontove', () => {
  const original = p('<w:spacing w:line="250" w:lineRule="exact"/>',
    run.replace('w:asciiTheme="minorHAnsi"', 'w:ascii="Symbol"') + run.replace('w:asciiTheme="minorHAnsi"', 'w:ascii="Arial"'));
  expect(patchBodyProse(original, '', { line:360, font:'Calibri', allowedFonts:['Arial','Calibri'] }).xml).toBe(original);
});

it('kraće numerirane retke prepoznaje u nizu, ne mijenja oznake popisa', () => {
  const list = p('<w:numPr><w:numId w:val="2"/></w:numPr>',run.replace(text, text.slice(0, 44)));
  expect(patchBodyProse(list, '', {font:'Arial'}).changed).toBe(0);
  const updated = patchBodyProse(list.repeat(3), '', {font:'Arial'});
  expect(updated.changed).toBe(3);
  expect(updated.xml.match(/<w:numId w:val="2"\/>/g)).toHaveLength(3);
});

it('obostrano poravnanje vrijedi samo za osnovni tekst i može se ponoviti', () => {
  const protectedXml = p('<w:jc w:val="right"/>') + p('<w:jc w:val="center"/>') +
    '<w:tbl><w:tr><w:tc>'+p()+'</w:tc></w:tr></w:tbl>' + p('',run.replace(text, 'Sadržaj 1. Uvod 3 '+text));
  const result = patchBodyProse('<w:body>'+p('<w:jc w:val="left"/>') + protectedXml+'</w:body>', '', {justify:true});
  expect(result.changed).toBe(1);
  expect(result.xml).toContain(protectedXml);
  expect(result.xml).toContain('<w:jc w:val="both"/>');
  expect(patchBodyProse(result.xml,'',{justify:true}).changed).toBe(0);
});
