import { sectionName } from '../utils/helpers';

type Row = {text: string; cell?: unknown; styleId?: string|null; headingLevel?: number|null};
type Profile = {
  statusKey?: string; verified?: boolean; definitionId?: string|null; scoreStructure?: boolean;
  selection?: {workType?: string}; requiredSections?: readonly unknown[];
};

const labels = {
  questionnaire: 'Anketa ili upitnik', presentation: 'Materijal za prezentaciju',
  preparation: 'Priprema za razgovor ili ispit', bibliography: 'Samostalni popis izvora',
  form: 'Obrazac prijave teme', proposal: 'Prijedlog teme ili nacrt istraživanja',
  chapter: 'Izdvojena poglavlja', transcript: 'Prijepis razgovora',
  instructions: 'Upute ili kontrolni popis', extract: 'Izvještaj o odlomcima',
  mixed: 'Mješoviti dokument', consultation: 'Pitanje za konzultacije',
  final: 'Završni rad', graduate: 'Diplomski rad', doctoral: 'Doktorski rad',
  seminar: 'Seminarski rad', project: 'Projektni ili istraživački rad',
  essay: 'Esej', assignment: 'Kolegijski zadatak', unknown: 'Vrsta nije pouzdano utvrđena',
};
type Kind = keyof typeof labels;
const coverTypes: readonly [Kind, RegExp][] = [
  ['doctoral', /^(?:doktorski rad|(?:doktorska )?disertacija|doctoral thesis)$/iu],
  ['graduate', /^(?:(?:sveučilišni |stručni )?diplomski rad|master['’]s thesis|naziv diplomskog rada:)$/iu],
  ['final', /^(?:(?:(?:sveučilišni|stručni|specijalistički) )?završni rad|bachelor['’]s thesis)$/iu],
  ['seminar', /^(?:(?:grupni )?seminarski rad(?: iz kolegija .+| [–—-] podnesak)?|tema seminarskog rada:)$/iu],
  ['project', /^(?:grupni )?(?:projektni|istraživački) rad$/iu],
];
const essay = /^(?:kriti[čc]ki )?esej(?:$| iz | na temu)/iu;

// Samo tijelo dokumenta. Ime datoteke, citati u prilogu i broj riječi nisu dokaz vrste.
export function detectDocumentKind(paragraphs: readonly Row[], profile: Profile) {
  const lines = paragraphs.filter(p=> !p.cell && !/^(?:toc|sadrzaj|contents)\d/i.test(p.styleId ?? ''))
    .map(p=>p.text.trim().replace(/\s+/gu,' ').normalize('NFC')).filter(Boolean);
  const front = lines.slice(0,14);
  const lead = front.slice(0,4);
  const first = lead[0] ?? '';
  const cover = (pattern: RegExp) => lead.some(s=>s.length<=160 && pattern.test(s));
  const count = (pattern: RegExp) => lines.reduce((n,s)=>n+Number(pattern.test(s)),0);
  const sections = new Set(lines.filter(s=>s.length<45).map(sectionName));
  const introduction = sections.has('uvod') || sections.has('introduction');
  const conclusion = ['zakljucak','zakljucci','conclusion','zakljucnarazmatranja'].some(k=>sections.has(k));
  const generic = profile.statusKey === 'generic' && !profile.definitionId && !profile.verified &&
    !profile.requiredSections?.length && profile.scoreStructure !== false &&
    ['seminar','project',''].includes(profile.selection?.workType ?? '');
  const result = (kind:Kind, evidence:string, auxiliary=false) => {
    const limited = auxiliary && generic;
    const note = kind === 'unknown' ? '' : labels[kind]+'. '+evidence+
      (limited ? ' Opća provjera uvoda, zaključka i literature je informativna. Za provjeru cijelog rada učitaj cjelovitu verziju.' :
      auxiliary ? ' Zadržane su provjere odabranog profila.' : '');
    return {kind, label:labels[kind], limited, note};
  };
  const titles = front.filter(s=>s.length<=150).map(s=>s.replace(/^\((.+)\)$/u,'$1').replace(/\s+br\.\s*[\d._/-]+$/iu,''));
  for (const [kind, pattern] of coverTypes) {
    if (titles.some(t=>pattern.test(t))) return result(kind,'Vrsta je označena na početku dokumenta.');
  }
  if (front.some(s=>essay.test(s))) return result('essay','Provjeri posebne upute kolegija.');
  if (front.some(t=>/^(?:bonus zadatak[: ]|(?:prvi |drugi |treći )?kolokvij(?:$|:)|seminarski podnesak\b)/iu.test(t))) return result('assignment','Provjeri posebne upute kolegija.');
  if (lines.length < 3) return result('unknown','');

  // Izlaganje i priprema obrane mogu sažimati i uvod i zaključak rada.
  const refs = ['literatura','bibliografija','popisliterature','popisizvora','references'].some(k=>sections.has(k));
  if (!refs && !sections.has('sadrzaj')) {
    if ((/^(?:govorni tekst|govor za (?:seminarsku )?prezentaciju|vodič za prezentaciju|natuknice za prezentaciju)$/iu.test(first) ||
        /govorni dio$|live poll$/iu.test(first)) && count(/slajd|minuta|prezentacij|mentimeter|→/iu)>=3)
      return result('presentation','Oznaku izlaganja potvrđuju slajdovi, trajanje ili natuknice.',true);
    if (/^obrana .{2,45} za usmeni\b/iu.test(first) && cover(/razgovor s mentorom|priprema za obranu/iu))
      return result('preparation','Dokument je označen kao priprema za usmenu obranu.',true);
  }
  if (introduction && conclusion) return result('unknown','');
  if (introduction && count(/\?$/u)>lines.length/5 && count(/\?$/u)>=15)
    return result('mixed','Uz uvod su pronađeni brojni upiti. Provjeri jesu li rad i prijepisi spojeni.');
  if (!introduction && !conclusion && cover(/^research topic:/iu) && lines.length<=12 && lines.some(s=>/^(?:what i would value your input on|question for the guest speaker):/iu.test(s)))
    return result('consultation','Uz temu je izričito označeno pitanje za povratnu informaciju.',true);

  if (!introduction && !conclusion && cover(/^(?:anketa|upitnik|anketni upitnik|questionnaire)(?:$|\s*[:–—-])|^(?:revidirana )?verzija upitnika\b/iu) &&
      (count(/\?$/u)>=3 || count(/pitanj|odgovor|ispitanik|skala|likert/iu)>=5))
    return result('questionnaire','Oznaku upitnika prate pitanja ili upute za odgovore.',true);
  if (!introduction && !conclusion && cover(/^(?:prilog\s*\d+[. –-]*)?obrazac za prijavu teme\b/iu) &&
      count(/mentor|ime i prezime|potpis|naziv teme/iu)>=2)
    return result('form','Uz naziv obrasca pronađena su polja za prijavu.',true);
  if (!introduction && !conclusion && cover(/^nacrt istraživanja(?:$| za prijavu\b)|^prijedlog teme(?:$| za )/iu) &&
      count(/hipotez|istraživačk|metod|predloženog mentora|radni naslov/iu)>=2)
    return result('proposal','Uvodna oznaka i elementi prijave upućuju na prijedlog istraživanja.',true);
  if (front.slice(0,6).some(s=>/^(?:(?:radna|predajna) verzija:? poglavlja \d+\.? (?:do|–|-) \d+|poglavlje \d+[.:].{1,80}\(radni modul\b)/iu.test(s))
      && count(/^\d+\.\s*\p{Lu}|^\d+\.\d+/u)>=1)
    return result('chapter','Označen je izdvojeni raspon poglavlja ili radni modul.',true);
  if (introduction || conclusion) return result('unknown','');
  if (lead.slice(0,2).some(s=>/^(?:popis (?:literature|izvora)|bibliografija|literatura(?: za (?:diplomski|završni) rad)?|inicijalno korištena literatura|references)$/iu.test(s)) &&
      count(/\((?:19|20)\d{2}[a-z]?\.?\)|doi\.org\//iu)>=3)
    return result('bibliography','Dokument počinje naslovom popisa i sadrži više bibliografskih zapisa.',true);
  if ((/^(?:priprema za razgovor s mentorom|priprema za ispit|defense argumenti)\b/iu.test(first) &&
      count(/mentor|ispit|pitanj|odgovor/iu)>=2) ||
      (/^skripta$|q&a priprema$/iu.test(first) && cover(/priprema za ispit|pripremljenim odgovorima/iu)))
    return result('preparation','Na početku je označena namjena pripreme.',true);
  if (/^(?:checklist za predaju|kontrolni popis za predaju|(?:google forms.{0,6})?upute za izradu ankete)$/iu.test(first) &&
      count(/predaj|popuniti|mentor|pitanj|odgovor/iu)>=3)
    return result('instructions','Dokument sadrži upute za predaju ili sastavljanje upitnika.',true);
  if (/^(?:špranca|podsjetnik) za (?:ispit|peticu)$/iu.test(first) && sections.has('pojmovi') && count(/→/u)>=4)
    return result('preparation','Pojmovnik i natuknice za ponavljanje gradiva.',true);
  if (count(/\(paras? \d+[-–]\d+\)$/iu)>=3 || count(/^[-–—] \[\d+ rij \| par \d+\]/iu)>=4)
    return result('extract','Više redaka izričito upućuje na brojeve izvornih odlomaka.',true);
  const questions = count(/\?$/u);
  if (questions>=15 && questions>lines.length/5 && !paragraphs.some(p=>p.headingLevel) &&
      lines.filter((s,i)=>s.endsWith('?') && lines[i+1] && !lines[i+1].endsWith('?')).length>=questions*0.7 &&
      count(/^(?:da|ne|jesam|nisam|mislim|pa|zapravo)[,. ]/iu)>=8)
    return result('transcript','Učestala pitanja izmjenjuju se s odgovorima u prvom licu.',true);
  return result('unknown','');
}
