import { editionHistory } from './archive';
import registry from '../data/sources/source-registry.json';
import { normalizeCheckFlags } from '../src/profiles/profile-baseline';
import { academicContext } from '../src/analysis/academic-context';
import { normalizeForMatch } from '../src/corpus/detect-unit';

// Offline layout comparisons only. Do not mix newer section/citation requirements
// into an older edition or apply the social studies profile to a technical course.
export function layoutEdition(id: string, text: string) {
  const lines = text.slice(0, 1500).split(/\r?\n/).filter(s => s.trim()).slice(0, 25);
  const date = academicContext(lines.map(text => ({text})), {}, null).work;
  const history = editionHistory(id, date);
  const template = history.filter(e => e.kind === 'template');
  const foi = template.length === 2 && template[0].relation === 'earlier' && template[1].relation === 'later';
  const pula = history.some(e => e.kind === 'regulation' && e.relation === 'earlier')
    && history.every(e => e.kind !== 'amendment' || e.relation === 'later');
  if (foi || pula) {
    const entry = history[0];
    return normalizeCheckFlags({
      name: foi ? 'FOI, predložak 2017.' : 'Pula, pravilnik 2019.', definitionId:id,
      statusKey:'partial', verified:false, citationMode:'custom',
      sourceId:entry.file, documentDate:entry.date, sources:[{title:entry.file}],
      selection:{workType:id.endsWith('diplomski') ? 'graduate' : 'final'},
      font:['Arial'], size:[foi ? 11 : 12], spacing:1.5, requireA4:true, scoreElements:false,
      ...(pula && {margins:{top:2.5,right:2.5,left:2.5,bottom:2.5}, footnoteSize:10, footnoteSpacing:1}),
    });
  }
  const technical = id === 'oss-zavrsni' && lines.some(s =>
    /^(?:pred|prije)diplomski strucni studij (?:informacijska tehnologija|elektrotehnika|strojarstvo)$/.test(normalizeForMatch(s)));
  const historical = id === 'ferit-zavrsni' && date && date >= '2011' && date < '2024-06' && date !== '2024';
  if (!technical && !historical) return null;
  const sourceId = technical ? 'oss-upute-zavrsni-strucni-2018' : 'ferit-upute-zavrsni-2010';
  const source = registry.find(s => s.id === sourceId);
  if (!source) throw new Error('Nedostaje izvor za ' + sourceId);
  return normalizeCheckFlags({
    name: source.title, definitionId: id, statusKey: 'partial', verified: false,
    selection: {workType:'final'}, citationMode:'custom',
    sources: [{title:source.title, url:source.url}], sourceId,
    // Source dates are not dates of retrieval.
    documentDate: technical ? '2018-11' : '2010-01-26',
    font: ['Times New Roman','Times Roman'], size:[12], spacing:1.5,
    margins: technical ? {top:2.5,right:2.5,bottom:3,left:3} : {top:2.5,right:2,bottom:2.5,left:2.5},
    checkJustify: technical, scoreElements:false,
  });
}
