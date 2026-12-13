import type { accessDateCandidates, hasAccessDate } from '../../src/citations/access-date';

const link = 'https://example.org/2022/12/14';
const cases: [string, string, boolean, string?][] = [
  ['hr-brojčano', 'Pristupljeno: 5.3.2026.', true],
  ['hr-dijakritici', 'Posjećeno dana 4. ožujka 2023.', true],
  ['hr-bez-dijakritika', 'Posjeceno 4. ozujka 2023.', true],
  ['hr-mjesec', 'Pristupljeno (8. studenoga 2025.)', true],
  ['hr-padež', 'pristupljeno 8. studenog 2025.', true],
  ['hr-rimski', 'Pristupljeno 15. IX. 2025.', true],
  ['hr-oznaka', 'Datum pristupa: 5. 10. 2026.', true],
  ['hr-pristup', link + ' (pristup: 15. 5. 2023.)', true],
  ['hr-prijelom', 'Pristupljeno:\n5.\u00a0svibnja 2025.', true],
  ['hr-preuzeto', 'Preuzeto s ' + link + ' dana 5. 11. 2025.', true],
  ['hr-vancouver', '[citirano 2024 velj 29]. Dostupno na: ' + link, true],
  ['en-vancouver', '[cited 2026 Jan 5]. Available from: ' + link, true],
  ['en-retrieved', 'Retrieved July 9, 2024, from ' + link, true],
  ['en-abr', 'Accessed on Sept. 3rd, 2024', true],
  ['en-day', 'Accessed 2nd December 2023', true],
  ['en-url', 'Retrieved from <' + link + '> on 1 January 2020', true],
  ['en-us', 'Accessed: 12/31/2025', true],
  ['en-uk', 'Accessed: 31/12/2025', true],
  ['iso', 'Accessed: 2024-02-29', true],
  ['csl', 'Pristupljeno: 2026. 2. 4.', true],
  ['stoljeće', 'Pristupljeno 29. 2. 2000.', true],
  ['oznaka', 'Pristupljeno', false],
  ['predložak', 'Pristupljeno [DATUM] 5. 11. 2025.', false],
  ['sama-godina', 'Retrieved 2025', false],
  ['prijestupna', 'Accessed February 29, 1900', false],
  ['nepostojeći-dan', 'Pristupljeno 31. 4. 2025.', false],
  ['nepoznat-mjesec', 'Retrieved 5 Unknown 2023', false],
  ['višak-znamenki', 'Accessed 2024-02-295', false],
  ['objava-prije', 'Published 2022-10-12. Accessed:', false],
  ['objava-poslije', 'Accessed. Publication date: 2022-10-12.', false],
  ['samo-url', 'Retrieved from ' + link, false],
  ['druga-rečenica', 'Retrieved from ' + link + '. 12 March 2023.', false],
  ['oznaka-u-url', 'https://example.org/?accessed=2025-03-15', false],
  ['naslov', 'Novi pristup 5. 10. 2022. ' + link, false],
  ['dio-riječi', 'Posjećenost 15. kolovoza 2025. ' + link, false],
  ['bez-oznake', '5.10.2025. ' + link, false],
  ['fsb', link + ', 6.10.2003. (datum pristupa toj internet stranici)', true],
  ['fsb-objava', link + ', 6. 10. 2003. (datum objave)', false],
  ['fsb-krivi-dan', link + ', 31.4.2003. (datum pristupa)', false],
  ['fsb-iz-naslova', '6.10.2003. (datum pristupa) ' + link, false],
  ['fsb-nova-rečenica', link + '. 6.10.2003. (datum pristupa)', false],
  ['geof', link + ' , (10. 7. 2026.).', true, 'geof-doktorski'],
  ['geof-zarez', link + ', (1. 7. 2026.)', true, 'geof-diplomski'],
  ['isti-oblik-bez-profila', link + ', (1. 7. 2026.)', false],
  ['geof-opći', link + ', (1. 7. 2026.)', false, 'geof-opci-akademski-rad'],
  ['geof-nema-zareza', link + ' (1. 7. 2026.)', false, 'geof-diplomski'],
  ['geof-nije-kraj', link + ', (1. 7. 2026.) objavljeno.', false, 'geof-diplomski'],
  ['geof-krivi-dan', link + ', (29. 2. 2025.)', false, 'geof-diplomski'],
  ['geof-objava', link + ', datum objave (1. 7. 2026.)', false, 'geof-diplomski'],
  ['geof-u-adresi', link + '/,(1.7.2026.)', false, 'geof-diplomski'],
];

export function accessDateProblems(hasDate: typeof hasAccessDate): string[] {
  return cases.filter(([, text, want, id]) => hasDate(text, id) !== want).map(([id]) => id);
}

export function candidateProblems(select: typeof accessDateCandidates): string[] {
  const doi = { text: 'https://doi.org/10.1234/abc' };
  const url = { text: link };
  const faults: string[] = [];
  const exempt = select([doi]);
  if (!exempt.onlyDoi || exempt.applicable.length) faults.push('samo-doi');
  const mixed = select([doi, url, { text: 'Naslov knjige' }]);
  if (mixed.onlyDoi || mixed.applicable.length !== 1 || mixed.applicable[0] !== url) faults.push('doi-i-url');
  return faults;
}
