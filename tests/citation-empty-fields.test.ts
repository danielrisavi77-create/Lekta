// @vitest-environment node
// Svojstvo nad SVIM predlocima i opcim stilovima: koje god polje korisnik ostavi prazno, u citatu ne
// ostaju prazne zagrade, visak interpunkcije, oznaka bez podatka ni nezamijenjena oznaka, a svaki
// upisani podatak koji predlozak trazi ostaje ispisan.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { formatFromSpec, renderTemplate, validateCitationSpec, type CitationSpec } from '../src/citations/citation-spec';
import { fieldName, formatCitation, tidy, SOURCE_TYPE_FIELDS, type CitationInput, type CitationStyle, type SourceType } from '../src/tools/citation';

const DIR = path.resolve(__dirname, '../data/tools/citation-specs/verified');
const SPECS = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()
  .map((f) => ({ file: f, text: fs.readFileSync(path.join(DIR, f), 'utf-8') }))
  .map(({ file, text }) => ({ file, spec: JSON.parse(text) as CitationSpec }))
  .filter(({ spec }) => spec.outcome === 'custom-spec');
const STYLES: CitationStyle[] = ['autor-godina', 'apa', 'harvard', 'chicago-author-date', 'fusnota', 'ieee', 'vancouver'];

const VALUES: Record<string, string> = {
  authors: 'Ivić, Ivan', title: 'Naslov', container: 'Zbornik', editor: 'M. Kovač', year: '2022', publisher: 'Naklada',
  place: 'Zagreb', volume: '12', issue: '37', pages: '10-20', url: 'https://primjer.hr/a', doi: '10.1234/abc',
  accessed: '2. srpnja 2026', published: '3. 5. 2019', institution: 'Fakultet',
};

function defects(output: string, template = ''): string[] {
  // "bez dat." je cijela oznaka i smije stajati ispred zareza ili dvotocke; DOI poveznica nije uvod.
  const text = output.replace(/bez dat\./g, 'bez dat').replace(/n\.d\.(?=,)/g, 'n.d').replace(/doi\.org/g, 'adresa');
  const out: string[] = [];
  const bad = (name: string, pattern: RegExp) => { if (pattern.test(text)) out.push(name); };
  bad('prazne zagrade ili navodnici', /[([<][\s.,;:]*[)\]>]|["„“'][\s.,]*["”“']/u);
  bad('interpunkcija uz zagradu', /[([<][\s.,;:]|[\s,;:][)\]>]/u);
  bad('vodeca interpunkcija', /^[\s.,;:)\]]/u);
  bad('zavrsni zarez ili dvotocka', /[,;:]\s*$/u);
  bad('dvostruka interpunkcija', /\s[.,;:]|[,;:]\s*[.,;:]|,["'”]\.?$|\.\s+[.,;:]|\.\.|\.;|(?<!\p{Lu})\.:/u);
  // "2022.," i "ur.," su doslovni oblici iz uputa; drugdje je tocka i zarez ostatak praznog polja.
  if (!/\.(?:\]\])?(?:\[\[)?,/u.test(template)) bad('tocka i zarez', /(?<!\p{Lu}|ur|Eds?|Ur|Ed|[Aa]non)\.,/u);
  bad('oznaka bez podatka', /(?<!\p{L})(?:str|br|no|vol|sv|pp)\.\s*(?:[.,;:)\]]|$)/iu);
  bad('uvod bez podatka', /(?<!\p{L})(?:pristupljeno|pristup|dostupno na|dostupno|raspoloživo na|url|online:|doi|citirano|ažurirano|preuzeto s|sa|datum pristupa|u|in)\s*:?\s*(?:[.,;)\]]|$)/iu);
  bad('nezamijenjena oznaka', /\{|\}|\[\[|\]\]|[\uE000-\uF8FF]|\uFFFD|undefined/u);
  for (const [a, b] of ['()', '[]', '<>']) if (text.split(a).length !== text.split(b).length) out.push(`neuparena ${a}`);
  return out;
}

function* subsets(keys: string[]): Generator<Record<string, string>> {
  for (let mask = 1; mask < 2 ** keys.length; mask++) {
    yield Object.fromEntries(keys.filter((_k, i) => mask & (1 << i)).map((k) => [k, VALUES[k]]));
  }
}
const lost = (text: string, input: Record<string, string>) => Object.entries(input)
  .filter(([k, v]) => !text.toLowerCase().includes((k === 'authors' ? 'ivić' : v).toLowerCase())).map(([k]) => `izgubljeno: ${k}`);

describe('citat s praznim poljima', () => {
  it('svaki verificirani spec, svaka vrsta izvora, svaki podskup polja', () => {
    const problems = new Map<string, string>();
    let checked = 0;
    for (const { file, spec } of SPECS) for (const st of spec.sourceTypes) {
      const form = spec.noAuthor?.forms?.[st.type]?.template ?? '';
      const keys = [...new Set([...`${st.template} ${form}`.matchAll(/\{(\w+)\}/g)].map((m) => (m[1] === 'doiUrl' ? 'doi' : m[1])))];
      for (const input of subsets(keys)) {
        checked++;
        const r = formatFromSpec(spec, { type: st.type, ...input } as CitationInput);
        const all = [
          ...defects(r.citation, st.template),
          // Polje mora biti u citatu; ako ga primijenjeni oblik nema, mora biti imenovano u poruci.
          ...lost(r.citation, input).filter((d) => {
            const key = d.split(': ')[1];
            const template = form && !input.authors ? form : st.template;
            const printed = template.includes(`{${key}}`) || (key === 'doi' && /\{(?:doiUrl|link)\}/.test(template));
            return printed || !r.notes.join().includes(fieldName(key));
          }),
          ...(r.inText ? defects(r.inText, `${spec.inText.template}${spec.inText.withPagesTemplate ?? ''}`) : []).map((d) => `u tekstu: ${d}`),
        ];
        for (const d of all) {
          const id = `${file} ${st.type}: ${d}`;
          if (!problems.has(id)) problems.set(id, `${id} | ${Object.keys(input).join('+')} | ${r.citation} | ${r.inText}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(20_000);
    expect([...problems.values()]).toEqual([]);
  }, 60_000);

  it('svaki opci stil, svaka vrsta izvora, svaki podskup polja obrasca', () => {
    const problems = new Map<string, string>();
    for (const style of STYLES) for (const type of Object.keys(SOURCE_TYPE_FIELDS) as SourceType[]) {
      for (const input of subsets(SOURCE_TYPE_FIELDS[type].map((f) => f.key).filter((k) => k in VALUES))) {
        const r = formatCitation({ type, ...input } as CitationInput, style);
        const all = [...defects(r.citation), ...(r.inText ? defects(r.inText) : []).map((d) => `u tekstu: ${d}`)];
        for (const d of all) {
          const id = `${style} ${type}: ${d}`;
          if (!problems.has(id)) problems.set(id, `${id} | ${Object.keys(input).join('+')} | ${r.citation} | ${r.inText}`);
        }
      }
    }
    expect([...problems.values()]).toEqual([]);
  }, 60_000);

  it('negativna kontrola: prijasnji render ostavlja ostatke koje svojstvo hvata', () => {
    const old = (template: string, values: Record<string, string>) => tidy(renderTemplate(template, values));
    expect(defects(old('{authors}, ({year}), {title}.', { year: '2022', title: 'Popis' }))).toContain('vodeca interpunkcija');
    expect(defects(old('{title}. {place}: {publisher}.', { title: 'Nas', publisher: 'FPZG' }))).toContain('dvostruka interpunkcija');
    expect(defects(old('{title} [ažurirano {volume}; citirano {accessed}].', { title: 'N', accessed: '2. 7.' }))).toContain('uvod bez podatka');
    expect(defects(old('{title} ({year}).', { title: 'N' }).replace('.', '().'))).toContain('prazne zagrade ili navodnici');
  });
});

describe('U+FFFD', () => {
  it('nijedan oblik ni primjer verificiranog speca nema osteceni znak', () => {
    const broken = SPECS.filter(({ spec }) => JSON.stringify([
      spec.authorFormat, spec.inText.template, spec.sourceTypes.map((t) => [t.template, t.example]),
    ]).includes('\uFFFD')).map(({ file }) => file);
    expect(broken).toEqual([]);
  });

  it('negativna kontrola: validator odbija osteceni oblik', () => {
    const kbf = SPECS.find(({ file }) => file === 'kbf.json')!.spec;
    expect(validateCitationSpec(kbf).join(' ')).not.toContain('U+FFFD');
    const broken = { ...kbf, authorFormat: { ...kbf.authorFormat, separator: ' \uFFFD ' } } as CitationSpec;
    expect(validateCitationSpec(broken).join(' ')).toContain('U+FFFD');
  });

  it('vise autora na KBF-u razdvaja crtica iz sluzbene upute (str. 9)', () => {
    const kbf = SPECS.find(({ file }) => file === 'kbf.json')!.spec;
    const r = formatFromSpec(kbf, {
      type: 'knjiga', authors: 'SCOLA, Angelo; MARENGO, Gilfredo; LÓPEZ, Javier P.',
      title: 'Čovjek kao osoba. Teološka antropologija', place: 'Zagreb', year: '2003',
    });
    expect(r.citation).toBe('Angelo SCOLA – Gilfredo MARENGO – Javier P. LÓPEZ, Čovjek kao osoba. Teološka antropologija, Zagreb, 2003.');
  });
});
