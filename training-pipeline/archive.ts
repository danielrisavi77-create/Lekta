// Source dates are document dates, not a guarantee of effective dates or retroactive validity.
const archive = [
  { unit:'foi', types:['final','graduate'], date:'2017-11-14', file:'foi/foi-predlozak-zavrsni-diplomski.docx', kind:'template' },
  { unit:'foi', types:['final','graduate'], date:'2026-11-18', file:'foi/foi-predlozak-zavrsni-diplomski-2026.docx', kind:'template' },
  { unit:'fipu', types:['final'], date:'2019-09-30', file:'unipu/unipu-pravilnik-zavrsni-2019.pdf', kind:'regulation' },
  { unit:'fipu', types:['final'], date:'2021-07-23', file:'unipu/unipu-zavrsni-izmjene-2021.pdf', kind:'amendment' },
  { unit:'fipu', types:['final'], date:'2025-12-04', file:'unipu/unipu-zavrsni-izmjene-2025.pdf', kind:'amendment' },
  { unit:'ferit', types:['final'], date:'2010-01-26', file:'ferit/ferit-upute-zavrsni-2010.pdf', kind:'guidelines' },
  { unit:'ferit', types:['final','graduate'], date:'2024-06-01', file:'ferit/ferit-pravilnik-zavrsni-diplomski-2024.pdf', kind:'effective' },
];

export function editionHistory(id: string, work?: string) {
  const [unit, type] = id.split('-');
  const scope = type === 'zavrsni' ? 'final' : type === 'diplomski' ? 'graduate' : '';
  return archive.filter(entry => entry.unit === unit && entry.types.includes(scope)).map(entry => {
    const boundary = entry.date.slice(0, work?.length);
    const relation = !work || work === boundary ? 'uncertain' : work < boundary ? 'later' : 'earlier';
    return { ...entry, relation };
  });
}
