import { expect,test } from 'vitest';
import { contextualCitations, isGazetteStatute } from '../src/citations/reference-context';
import { extractCitations } from '../src/citations/author-year';

function check(text:string,author:string,source:string,year='2023'){
  const p=[{text}];
  return contextualCitations(p,[{author,year,text:source}],extractCitations(p)).map(c=>c.author);
}
test('gazette with title and issue list is structurally complete',()=>{
  expect(isGazetteStatute('Zakon o moru. Narodne novine, br. 12/22, 32/2023.')).toBe(true);
  for(const s of ['Zakon o moru. Narodne novine','NN 12/22','Zakon o moru. NN 12/','Zakon o moru. NN 12/22, ...'])
    expect(isGazetteStatute(s)).toBe(false);
});
test('group narratives and Croatian year punctuation need same-year support',()=>{
  for(const t of ['Li i dr (2023: 74)','Li i suradnika (2023.)','Li i suradnici (2023.)']){
    expect(check(t,'Li','Li, T. (2023)')).toEqual(['Li']);
    expect(check(t,'Li','Li, T. (2022)','2022')).toEqual([]);
  }
  expect(check('Kralj i Marić (2023.)','Kralj','Kralj, A. i Marić, A. (2023)')).toEqual(['Kralj']);
});
test('leading adverb is not part of a confirmed pair',()=>{
  const text='Primjerice, Tomić i Jurić (2023)';
  expect(check(text,'Tomić','Tomić, N. i Jurić, I. (2023)')).toEqual(['Tomić']);
  expect(check(text,'Tomić','Tomić, N. i Markić, I. (2023)')).toEqual(['Primjerice']);
  expect(check('Horvat, Tomić i Jurić (2023)','Tomić','Tomić, N. i Jurić, I. (2023)')).toEqual(['Horvat']);
});
test('abbreviation requires matching initials and an explicit token',()=>{
  const t='(IHMA, 2023)';
  const r='Institute for Health Monitoring Administration (2023). ';
  expect(check(t,'Institute',r+'IHMA report')).toEqual(['Institute']);
  expect(check(t,'Institute',r+'IHMAX report')).toEqual(['IHMA']);
  expect(check(t,'Institute','Institute of Astronomy (2023) IHMA report')).toEqual(['IHMA']);
});
test('identifiers do not conflate adjacent EU instruments',()=>{
  const r='Regulation (EU) 2023/111 of the Council';
  expect(check('Uredba (EU) 2023/111','Regulation (EU)',r)).toContain('Regulation (EU)');
  expect(check('Uredba (EU) 2023/11','Regulation (EU)',r)).not.toContain('Regulation (EU)');
});
test('multiword organisations, titles and given names require document evidence',()=>{
  expect(check('Izvještaj Global Science Center (2023)','Global Science Center','Global Science Center (2023)')).toContain('Global Science Center');
  const ref='Markić, Ivan (2023) The New City. Zagreb.';
  expect(check('U knjizi The New City (2023) Markić piše','Markić',ref)).toContain('Markić');
  expect(check('U knjizi The New City (2023) Tomić piše','Markić',ref)).not.toContain('Markić');
  expect(check('rad Ivana Markića (2023)','Markić',ref)).toContain('Markić');
  expect(check('rad Petra Markića (2023)','Markić',ref)).not.toContain('Markić');
  const chapter='Tomić (2023) Naslov. U: Novi, I. (ur.) Art in History (1–3).';
  expect(check('zbornik Art in History (2023)','Tomić',chapter)).toEqual([]);
  expect(check('zbornik Art in Politics (2023)','Tomić',chapter)).toContain('Politics');
});

test('genitiv dvaju autora zahtijeva potvrdu drugog prezimena',()=>{
  const text='Prema radu Levitskog i Ziblatta (2018) to vrijedi.';
  expect(check(text,'Levitsky','Levitsky, S., & Ziblatt, D. (2018) Rad','2018')).toContain('Levitsky');
  expect(check(text,'Levitsky','Levitsky, S., & Novak, D. (2018) Rad','2018')).not.toContain('Levitsky');
});

test('veznik ispred završnog broja Narodnih novina zahtijeva potpun broj i godinu',()=>{
  expect(isGazetteStatute('Zakon o moru. Narodne novine, br. 12/22, 32/2023 i 4/24.')).toBe(true);
  expect(isGazetteStatute('Zakon o moru. NN 12/22 i 4.')).toBe(false);
  expect(isGazetteStatute('Zakon o moru. NN 12/22 i ostalo.')).toBe(false);
});
