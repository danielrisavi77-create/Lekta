type Paragraph = { text: string };
type Profile = { definitionId?: string; documentDate?: string; sources?: { title?: string }[] };
const months = 'siječanj veljača ožujak travanj svibanj lipanj srpanj kolovoz rujan listopad studeni prosinac'.split(' ');

// Only dated place lines, never references, submission deadlines or file timestamps.
function coverDate(lines: string[]) {
  for (const line of lines.slice(0, 25)) {
    const m = /^\p{L}[\p{L} .-]{1,39},\s*(?:(\p{L}+),?\s+)?((?:19|20)\d\d)\.?(?: godine)?$/u.exec(line.trim().toLowerCase());
    if (!m) continue;
    const month = months.indexOf(m[1]) + 1;
    if (!m[1] || month) return month ? m[2] + '-' + String(month).padStart(2, '0') : m[2];
  }
}

function ruleDate(profile: Profile) {
  if (/^\d{4}-\d{2}(?:-\d{2})?$/.test(profile.documentDate ?? '')) return profile.documentDate;
  // Only an explicitly dated regulation. A retrieval date or a template is not a regulation.
  const dates = new Set((profile.sources ?? []).flatMap(({title}) => {
    const m = /^Pravilnik\b.*?\b(\d{1,2})\.\s*(\d{1,2})\.\s*(20\d\d)\./i.exec(title ?? '');
    return m ? [m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0')] : [];
  }));
  return dates.size === 1 ? [...dates][0] : undefined;
}

function contentsSpan(lines: string[], pages: number | null) {
  const starts: number[] = [], ends: number[] = [];
  for (const line of lines) {
    const m = /^(?:\d+\.?\s+)?(uvod|zaključak)(?:\s*\t|\s*[.…]{2,})\s*([1-9]\d{0,3})$/i.exec(line.trim());
    if (m) (m[1].toLowerCase() === 'uvod' ? starts : ends).push(Number(m[2]));
    if (ends.length && !starts.length) return null;
  }
  if (starts.length !== 1 || ends.length !== 1 || ends[0] <= starts[0] || (pages && ends[0] > pages)) return null;
  return { start: starts[0], conclusion: ends[0], minimumPages: ends[0] - starts[0] + 1 };
}

export function academicContext(paragraphs: Paragraph[], profile: Profile, pages: number | null) {
  const lines = paragraphs.map(p => p.text ?? '');
  const work = coverDate(lines.filter(s => s.trim()));
  const source = ruleDate(profile);
  // FERIT adopted the regulation in April, but it applied only from June.
  const effective = source === '2024-04-16' && profile.definitionId?.startsWith('ferit-') ? '2024-06-01' : source;
  const predates = !!(work && effective && work < effective.slice(0, work.length));
  const notes: string[] = [];
  if (work && source) notes.push(`Naslovnica ${work}, izvor profila ${source}. ` +
    (predates ? 'Rad prethodi primjeni odabranih uputa. Usporedba je orijentacijska. Provjeri tadašnje upute.' :
     'Provjeri je li to izdanje vrijedilo za tvoj studij u vrijeme predaje.'));
  const minimum = profile.definitionId === 'tvz-zavrsni' ? 25 : profile.definitionId === 'tvz-diplomski' ? 45 : null;
  const span = minimum ? contentsSpan(lines, pages) : null;
  if (minimum) {
    const observation = span ? `Prema sadržaju uvod počinje na str. ${span.start}, a zaključak na str. ${span.conclusion}. Raspon do početka zaključka uključuje ${span.minimumPages} stranica. ` :
      'Iz sadržaja nije moguće pouzdano odrediti raspon. ';
    notes.push(observation + `TVZ, čl. 47. st. 7., traži najmanje ${minimum} stranica od uvoda do kraja zaključka. Osvježi sadržaj i potvrdi posljednju stranicu zaključka u Wordu.`);
  }
  return { work, source, effective, predates, minimum, span, notes };
}
