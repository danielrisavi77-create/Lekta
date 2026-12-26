/**
 * Ciste odluke godisnjeg pregleda: usporedba izvora, izbor poveznica, prijedlozi, potvrda, pokrivenost.
 * Bez mreze i diska; pokrece ih `pregled.mjs`, a pokriva `tests/source-watch.test.ts`.
 */
import { looksPersonal, mentionedYears, namedYears, namesPerson, quoteForm, sha256, shortYears } from './extract.mjs';
import { fileMightNamePerson, fold, mightNamePerson, squash } from './text.mjs';

export const PROPOSALS_VERSION = 1;
const PAGE_KINDS = ['rokovi', 'kalendar', 'upute'];
const FILE_RE = /\.(?:pdf|docx?|rtf|odt)(?:$|[?#])/i;

export function decoded(url) { try { return decodeURIComponent(url); } catch { return url; } }

// --- Izvori iz registra -----------------------------------------------------------------------

/**
 * Stanje sluzbenog izvora naspram snimke iz registra. `nedostupno` i `nestalo` nikad ne postaju
 * `promijenjeno`: za to treba stvarno dohvacen sadrzaj iste vrste.
 */
export function compareSource({ result, snapshotHash, knownSha, format, snapshotFormat, freshText, snapshotText }) {
  if (result.kind === 'nestalo' || result.kind === 'nedostupno') return { status: result.kind, reason: result.reason };
  const sha = result.kind === 'isto' ? knownSha : sha256(result.bytes);
  if (!sha) return { status: 'nedostupno', reason: 'poslužitelj javlja isto, ali prethodni sažetak nije poznat' };
  if (sha === snapshotHash) return { status: 'isto', sha };
  if (result.kind === 'isto') return { status: 'isto', sha };
  if (format === 'html' && snapshotFormat !== 'html') return { status: 'nedostupno', reason: 'umjesto dokumenta vraćena je mrežna stranica' };
  if (format === 'other' && snapshotFormat) return { status: 'nedostupno', reason: 'preuzeta datoteka nije u obliku koji se može usporediti sa snimkom' };
  if (freshText && snapshotText && quoteForm(freshText) === quoteForm(snapshotText)) {
    // Mrezna stranica mijenja skriveni kod pri svakom dohvatu; mjerodavan je njezin vidljivi tekst.
    if (format === 'html') return { status: 'isto', sha };
    return { status: 'promijenjeno', sha, note: 'datoteka je nova, a tekst je jednak' };
  }
  return { status: 'promijenjeno', sha };
}

/** Sto se s bodovanim pravilima dogodilo: stoji li citat i dalje u novom dokumentu. */
export function ruleImpact(rules, freshText, snapshotText, partial = false) {
  // Dio citata u registru zapisan je bez kvacica i spaja vise recenica, pa se usporedjuje recenica po recenica.
  const form = (text) => fold(quoteForm(text ?? ''));
  const fresh = form(freshText);
  const old = form(snapshotText);
  return rules.map((rule) => {
    const parts = form(rule.quote).split(/(?<=[a-z)]\.)\s+/).filter(Boolean);
    let quoteState = 'nije strojno provjerljivo';
    if (parts.length && fresh.length > 200 && parts.every((p) => old.includes(p))) {
      if (parts.every((p) => fresh.includes(p))) quoteState = 'citat i dalje stoji';
      else if (!partial) quoteState = 'citat nije pronađen';
    }
    return { profileId: rule.profileId, ruleId: rule.ruleId, quoteState };
  });
}

// --- Poveznice --------------------------------------------------------------------------------

const NOISE = /natjecaj|stipendij|izbor\b|izboru|imenovanj|povjerenst|zaposl|nabav|javna obrana|upisi|upisn|smjestaj|raspored obrana|rang|ravnopravn|etick|erasmus|inozemn|cjelozivot|produljen|\bprakse?\b/;
const TOPIC = /zavrsn|diplomsk|doktorsk|disertacij|\brad(?:a|ova|u)?\b|akademsk|nastavn/;
const EVENT = /(?:rok|termin|datum|\bplan)\w*\W+(?:[a-z]+\W+){0,4}?(?:obran|predaj|(?:zavrsn|diplomsk)\w*\W+(?:i\W+\w+\W+)?(?:rad|ispit))|(?:obran|predaj)\w*\W+(?:[a-z]+\W+){0,4}?(?:rok|termin)/;

const CALENDAR = /(?:akademsk|nastavn|sveucilisn|studijsk)\w*\W+(?:\w+\W+){0,2}?kalendar|kalendar\w*\W+(?:rada\W+i\W+)?(?:nastav|akademsk|ispit)|kalendarij/;
const OTHER_CALENDAR = /sjednic|skup|dogad|natjecanj|izlozb|projekt|zajedno|aktivnosti\W+za|popularno|raspored nastave/;
const TOPICS_LIST = /\btem[ae]\b|katalog tem|kolegiji|molb/;

/** Vrsta dokumenta ili stranice po naslovu i adresi; null kad nije vazno za rokove i upute. */
export function linkKind(text, url) {
  const t = fold(`${text} ${decoded(url).replace(/^https?:\/\/[^/]+/i, '').replace(/[-_/+%.]+/g, ' ')}`);
  if (NOISE.test(t) || TOPICS_LIST.test(t)) return null;
  if (EVENT.test(t)) return 'rokovi';
  if ((CALENDAR.test(t) || (/kalendar/.test(t) && mentionedYears(t.replace(/ /g, '-')).length)) && !OTHER_CALENDAR.test(t)) return 'kalendar';
  if (/pravilnik|uput|naput|predloz|smjernic|obrazac/.test(t) && TOPIC.test(t)) return 'upute';
  if (/(?:zavrsn|diplomsk)\w*\s+(?:i\s+\w+\s+)?(?:rad|ispit)/.test(t)) return 'upute';
  return null;
}

/** Vazne poveznice s praćene stranice: samo isti fakultet i samo dokumenti (datoteke) cija se adresa smije objaviti. */
export const relevantDocuments = (links, baseUrl, hosts) => sortDocuments(links, baseUrl, hosts).documents;

/** `withheld`: koliko je poveznica izostavljeno jer naziv mozda sadrzi ime; stari dokumenti se ne broje. */
export function sortDocuments(links, baseUrl, hosts, years = []) {
  const out = new Map();
  const withheld = new Set();
  for (const link of links) {
    let url;
    try { url = new URL(link.href, baseUrl); } catch { continue; }
    url.hash = '';
    if (!/^https?:$/.test(url.protocol) || !belongsTo(url.hostname, hosts)) continue;
    const kind = FILE_RE.test(url.pathname) || /download|fileticket|get_file/i.test(url.href) ? linkKind(link.text, url.href) : null;
    if (!kind || out.has(url.href)) continue;
    const own = [...new Set([...mentionedYears(`${link.text} ${decoded(url.href)}`), ...shortYears(decoded(url.href))])];
    const named = namedYears(decoded(url.href), link.text);
    if (isShareable(link.text, url.href) && !fileMightNamePerson(url.href)) out.set(url.href, { url: url.href, kind, years: own, named });
    else if (own.length ? own.some((y) => years.includes(y)) : !named.length || Math.max(...named) >= Math.min(...years)) withheld.add(url.href);
  }
  return { documents: [...out.values()], withheld: withheld.size };
}

/**
 * Novo = nosi trazenu akademsku godinu, nosi jednu godinu koja joj moze pripadati (`DR_2027`), ili ga pri
 * zadnjem prihvacenom pregledu nije bilo. `knownUrls` null = stranica se vidi prvi put: tada se od
 * dokumenata bez godine javljaju samo rokovi. `tracked` su dokumenti koje pregled vec cita iz kruga u krug.
 */
export function newDocuments(documents, knownUrls, years, tracked = []) {
  return documents.flatMap((doc) => {
    if (doc.years.some((y) => years.includes(y))) return [{ ...doc, why: 'nosi novu akademsku godinu' }];
    if (doc.years.length) return [];
    const named = doc.named ?? [];
    if (doc.kind !== 'upute' && named.some((y) => years.includes(y) || years.includes(y - 1))) return [{ ...doc, why: 'u nazivu ima godinu koja može pripadati novoj akademskoj godini' }];
    if (named.length && Math.max(...named) < Math.min(...years)) return [];
    if (tracked.includes(doc.url)) return [{ ...doc, why: 'praćen od ranijeg pregleda' }];
    if (!knownUrls) return doc.kind === 'rokovi' ? [{ ...doc, why: 'prvi put viđen dokument o rokovima' }] : [];
    return knownUrls.includes(doc.url) ? [] : [{ ...doc, why: 'nova poveznica od zadnjeg pregleda' }];
  });
}

/** Javni izvjestaj ne smije nositi imena: `false` za naslov ili adresu koji mogu imenovati osobu. */
export const isShareable = (text, url) => !looksPersonal(text) && !mightNamePerson(text) && !mightNamePerson(decoded(url).replace(/^https?:\/\/[^/]+/i, ''));

/** Ista stranica pod vise adresa (www, http, prazni i slucajni parametri) broji se jednom. */
export function pageKey(value) {
  const url = new URL(value);
  for (const [key, v] of [...url.searchParams]) if (!v || /^(?:@|ver|page|paged|start|query-\d+-page)$/.test(key)) url.searchParams.delete(key);
  return `${siteOf(url.hostname)}${url.pathname.replace(/\/$/, '')}${url.search}`;
}

/** Google Drive na adresi za pregled vraca stranicu preglednika; sam dokument je na adresi za preuzimanje. */
export function downloadUrl(value) {
  const m = /^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/.exec(value);
  return m ? `https://drive.google.com/uc?export=download&id=${m[1]}` : value;
}

export const siteOf = (hostname) => hostname.toLowerCase().replace(/^www\./, '');
export const belongsTo = (hostname, hosts) => hosts.some((h) => siteOf(hostname) === h || siteOf(hostname).endsWith(`.${h}`));

/** Red obilaska od pocetne stranice: veci broj = vjerojatnija stranica s rokovima. */
export function crawlScore(text, url) {
  const t = fold(`${text} ${decoded(url).replace(/^https?:\/\/[^/]+/i, '').replace(/[-_/+%.]+/g, ' ')}`);
  if (NOISE.test(t) || TOPICS_LIST.test(t) || OTHER_CALENDAR.test(t) || /\/(?:en|de)(?:\/|$)|\/tag\/|[?&]lang=en|\/feed|login|returnurl|novosti|vijest|news|obavijest/i.test(url)) return 0;
  if (EVENT.test(t)) return 10;
  if (/akademski kalendar|kalendar nastav/.test(t)) return 9;
  if (/(?:zavrsn|diplomsk)\w*\s+(?:i\s+\w+\s+)?(?:rad|ispit)/.test(t)) return 8;
  if (/kalendar/.test(t)) return 6;
  if (/\b(?:za )?student(?:i|e|ima)\b|referad|studentska sluzba|zavrsetak studij/.test(t)) return 5;
  if (/pravilni|dokument|nastav/.test(t)) return 4;
  if (/studij|studiranj/.test(t)) return 2;
  return 0;
}

const THESIS_DATES = /(?:rok|termin|raspored|datum)\w*[^.]{0,60}(?:obran|predaj)\w*[^.]{0,40}(?:zavrsn|diplomsk)[^]{0,300}?\b20\d\d\b/;

/** Vrsta stranice iz naslova i sadrzaja: kandidat, nikad potvrdjena stranica. */
export function pageKind(doc, url, years) {
  const titleYears = mentionedYears(`${doc.title} ${decoded(url)}`);
  if (!isShareable('', url) || (titleYears.length && !titleYears.some((y) => years.includes(y)))) return null;
  const named = linkKind(doc.title, url);
  if (named === 'kalendar' || named === 'rokovi') return named;
  const t = fold(doc.text);
  if (NOISE.test(fold(decoded(url)))) return null;
  const aboutThesis = /(?:zavrsn|diplomsk)\w*\s+rad/.test(t);
  if (THESIS_DATES.test(t)) return 'rokovi';
  return named === 'upute' && aboutThesis ? 'upute' : null;
}

// --- Prijedlozi -------------------------------------------------------------------------------

function proposalId(p) {
  return `${p.facultyId}-${p.workType}-${p.deadlineDate}-${sha256(p.sourceUrl).slice(0, 6)}`;
}

/**
 * Jedan prijedlog po fakultetu, vrsti rada i datumu. Vec upisani i vec odbijeni se ne vracaju, a
 * drugi datum uz vec upisane rokove iste godine nosi napomenu.
 */
export function mergeProposals(found, { registry, rejectedIds, previous = [] }) {
  const out = new Map();
  // Isti rok s dva izvora zadrzava izvor iz proslog izvjestaja, da oznaka koju je vlasnik vidio i dalje vrijedi.
  const before = new Set(previous.map((p) => p.id));
  const ordered = [...found].sort((a, b) => Number(before.has(proposalId(b))) - Number(before.has(proposalId(a))));
  for (const p of ordered) {
    const same = registry.filter((e) => e.facultyId === p.facultyId && e.workType === p.workType);
    if (same.some((e) => e.deadlineDate === p.deadlineDate)) continue;
    const id = proposalId(p);
    const key = `${p.facultyId}|${p.workType}|${p.deadlineDate}`;
    if (rejectedIds.includes(id) || out.has(key)) continue;
    const notes = [...p.notes];
    if (same.some((e) => e.academicYear === p.academicYear) && !notes.includes(OTHER_DATES)) notes.push(OTHER_DATES);
    out.set(key, {
      id, facultyId: p.facultyId, programId: null, workType: p.workType, academicYear: p.academicYear,
      deadlineDate: p.deadlineDate, quote: p.quote, locator: p.locator, sourceUrl: p.sourceUrl,
      sourceSha256: p.sourceSha256, fetchedAt: p.fetchedAt, confirmed: false, notes,
    });
  }
  return [...out.values()].sort((a, b) => a.id.localeCompare(b.id));
}

const OTHER_DATES = 'registar za istu godinu već ima druge datume';
const PROPOSAL_KEYS = ['id', 'facultyId', 'programId', 'workType', 'academicYear', 'deadlineDate', 'quote', 'locator', 'sourceUrl', 'sourceSha256', 'fetchedAt', 'confirmed', 'notes'];

/** Prijedlog nikad ne nosi potvrdu ni `verification`: aplikacija bi ga inace smjela prikazati. */
export function proposalProblems(file) {
  if (file?.schemaVersion !== PROPOSALS_VERSION || !Array.isArray(file.proposals) || !Array.isArray(file.manual) || !Array.isArray(file.rejectedIds)) {
    return ['datoteka prijedloga nema očekivani oblik'];
  }
  const problems = [];
  for (const p of file.proposals) {
    const id = String(p?.id);
    const extra = Object.keys(p ?? {}).filter((k) => !PROPOSAL_KEYS.includes(k));
    if (extra.length) problems.push(`${id}: nedopuštena polja ${extra.join(', ')}`);
    if (p?.confirmed !== false) problems.push(`${id}: prijedlog mora imati confirmed:false`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p?.deadlineDate ?? '')) problems.push(`${id}: datum nije ISO`);
    if (!p?.quote || !p?.locator || !/^[a-f0-9]{64}$/.test(p?.sourceSha256 ?? '')) problems.push(`${id}: nedostaje citat, lokator ili sažetak izvora`);
    if (!/^https?:\/\//.test(p?.sourceUrl ?? '')) problems.push(`${id}: izvor nije http(s) adresa`);
    if (!/^(?:odlomak|stranica|tablica) \d+(?:, redak \d+(?:, stupac \d+)?)?$/.test(p?.locator ?? '')) problems.push(`${id}: lokator nema očekivani oblik`);
    if (!/^[a-z0-9-]{2,80}$/.test(id)) problems.push('oznaka prijedloga nema očekivani oblik');
    if (!Array.isArray(p?.notes) || p.notes.some((n) => typeof n !== 'string' || n.length > 300)) problems.push(`${id}: napomene nemaju očekivani oblik`);
    if (namesPerson(p?.quote ?? '')) problems.push(`${id}: citat možda sadrži osobne podatke`);
  }
  if (new Set(file.proposals.map((p) => p.id)).size !== file.proposals.length) problems.push('ponovljen id prijedloga');
  return problems;
}

/**
 * Oznaka za sve prijedloge jednog fakulteta; mijenja se cim se promijeni ijedan od njih. Napomena izvedena
 * iz registra ne ulazi: mijenja je sama potvrda, a ne izvor.
 */
export function groupId(facultyId, proposals) {
  const own = proposals.filter((p) => p.facultyId === facultyId).map((p) => [p.id, p.quote, p.notes.filter((n) => n !== OTHER_DATES)]);
  return `${facultyId}-svi-${sha256(JSON.stringify(own.sort())).slice(0, 8)}`;
}

/**
 * Vlasnikova odluka: `confirmIds` prelaze u registar rokova s confirmed:true, `rejectIds` se pamte i
 * vise se ne predlazu. Nepoznat id rusi cijelu odluku, da tipfeler ne potvrdi pola popisa.
 */
export function decide({ file, registry, confirmIds = [], rejectIds = [], programId = null }) {
  const problems = proposalProblems(file);
  if (problems.length) throw new Error(problems.join('; '));
  if (!confirmIds.length && !rejectIds.length) throw new Error('nije naveden nijedan prijedlog');
  // Skupna oznaka vrijedi samo za tocno onaj skup prijedloga koji je pisao u izvjestaju.
  const groups = new Map([...new Set(file.proposals.map((p) => p.facultyId))].map((f) => [groupId(f, file.proposals), file.proposals.filter((p) => p.facultyId === f).map((p) => p.id)]));
  const expand = (ids) => ids.flatMap((id) => {
    if (file.proposals.some((p) => p.facultyId === id)) throw new Error(`oznaka fakulteta "${id}" nije dovoljna; upiši skupnu oznaku iz izvještaja (${id}-svi-...)`);
    if (/-svi-[a-f0-9]{8}$/.test(id) && !groups.has(id)) throw new Error(`prijedlozi su se promijenili od izvještaja koji si vidio: ${id}`);
    return groups.get(id) ?? [id];
  });
  confirmIds = expand(confirmIds);
  rejectIds = expand(rejectIds);
  const byId = new Map(file.proposals.map((p) => [p.id, p]));
  const unknown = [...confirmIds, ...rejectIds].filter((id) => !byId.has(id));
  if (unknown.length) throw new Error(`nepoznat prijedlog: ${unknown.join(', ')}`);
  if (confirmIds.some((id) => rejectIds.includes(id))) throw new Error('isti prijedlog ne može biti potvrđen i odbijen');
  const entries = [...new Set(confirmIds)].map((id) => {
    const p = byId.get(id);
    return {
      facultyId: p.facultyId, programId, workType: p.workType, academicYear: p.academicYear, deadlineDate: p.deadlineDate,
      source: [`"${p.quote}" (${p.locator})`, ...p.notes.filter((n) => n.startsWith('uvjet u izvoru:')), p.sourceUrl].join('; '), fetchedAt: p.fetchedAt, confirmed: true,
    };
  });
  const decided = new Set([...confirmIds, ...rejectIds]);
  const nextRegistry = carryConfirmed(registry, entries);
  const rejectedIds = [...new Set([...file.rejectedIds, ...rejectIds])].sort();
  const left = file.proposals.filter((p) => !decided.has(p.id));
  // Isto spajanje kao u sljedecem poslu, da izvjestaj odmah pokaze konacne napomene.
  return { registry: nextRegistry, file: { ...file, proposals: mergeProposals(left, { registry: nextRegistry, rejectedIds, previous: left }), rejectedIds } };
}

const entryKey = (e) => JSON.stringify([e.facultyId, e.programId ?? null, e.workType, e.deadlineDate]);

/** Potvrde s grane pregleda prezive novi tjedni krug; nista osim confirmed:true se ne prenosi. */
export function carryConfirmed(registry, additions) {
  const known = new Set(registry.map(entryKey));
  return [...registry, ...additions.filter((e) => {
    if (e.confirmed !== true || known.has(entryKey(e))) return false;
    known.add(entryKey(e));
    return true;
  })];
}

const ENTRY_KEYS = ['facultyId', 'programId', 'workType', 'academicYear', 'deadlineDate', 'source', 'fetchedAt', 'confirmed'];

/** Registar rokova smije samo dobiti potvrdjene unose; postojeci ostaju netaknuti i na istom mjestu. */
export function registryProblems(before, after) {
  if (!Array.isArray(after) || JSON.stringify(after.slice(0, before.length)) !== JSON.stringify(before)) return ['postojeći rokovi su promijenjeni'];
  return after.slice(before.length).flatMap((e) => (e?.confirmed === true && Object.keys(e).every((k) => ENTRY_KEYS.includes(k)) && /^\d{4}-\d{2}-\d{2}$/.test(e.deadlineDate) ? [] : ['novi rok nije potvrđen ili nema očekivani oblik']));
}

// --- Spajanje masterova stanja, grane pregleda i novog rezultata ----------------------------------

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Trostrano spajanje mape po kljucevima; `resolve` odlucuje samo kad su obje strane promijenile isti kljuc. */
function merge3(base, ours, theirs, resolve) {
  const out = {};
  for (const key of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const [b, o, t] = [base[key], ours[key], theirs[key]];
    const value = same(o, t) || same(b, t) ? o : same(b, o) ? t : resolve(key, b, o, t);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Vlasnikove oznake i adrese s obje strane ostaju; dvije razlicite odluke o istom polju ruse posao. */
function mergeFaculties(base, ours, theirs) {
  const conflict = (where) => { throw new Error(`master i grana pregleda različito mijenjaju ${where}; uskladi ručno`); };
  return merge3(base, ours, theirs, (id, b, o, t) => {
    if (!o || !t) return o ?? t;
    const byUrl = (entry) => Object.fromEntries((entry?.pages ?? []).map((p) => [p.url, p]));
    const { pages: _b, ...baseFields } = b ?? {};
    const { pages: _o, ...ourFields } = o;
    const { pages: _t, ...theirFields } = t;
    const pages = merge3(byUrl(b), byUrl(o), byUrl(t), (url, pb, po, pt) => {
      if (!po || !pt) return po ?? pt;
      return merge3(pb ?? {}, po, pt, (key, _base, x, y) => {
        if (key !== 'status') return x;
        if (x === 'kandidat' || y === 'kandidat') return x === 'kandidat' ? y : x;
        return conflict(`status stranice ${url}`);
      });
    });
    const fields = merge3(baseFields, ourFields, theirFields, (key, _base, x) => (key === 'homepage' ? conflict(`početnu stranicu fakulteta ${id}`) : x));
    return { ...fields, pages: Object.values(pages) };
  });
}

const EMPTY_FILE = { schemaVersion: PROPOSALS_VERSION, proposals: [], manual: [], rejectedIds: [] };
const EMPTY_STATE = { sources: {}, pages: {}, documents: {} };

/** Jedan skup datoteka pregleda: { pages, state, file, registry, report }. `theirs` je noviji rezultat ili grana. */
export function mergeResults(base, ours, theirs) {
  const states = [base, ours, theirs].map((x) => x.state ?? EMPTY_STATE);
  const files = [base, ours, theirs].map((x) => x.file ?? EMPTY_FILE);
  const newer = (states[1].checkedAt ?? '') > (states[2].checkedAt ?? '') ? 1 : 2;
  const section = (key) => merge3(...states.map((x) => x[key] ?? {}), (_key, _base, o, t) => (newer === 1 ? o : t));
  const byId = (file) => Object.fromEntries(file.proposals.map((p) => [p.id, p]));
  // Rok koji je u meduvremenu maknut s mastera ne vraca se s grane.
  const older = new Set((base.registry ?? []).map(entryKey));
  const registry = carryConfirmed(ours.registry, theirs.registry.filter((e) => !older.has(entryKey(e))));
  const rejectedIds = [...new Set([...files[1].rejectedIds, ...files[2].rejectedIds])].sort();
  const proposals = Object.values(merge3(...files.map(byId), (_id, _base, o, t) => (o && t ? (newer === 1 ? o : t) : undefined)));
  return {
    pages: { ...ours.pages, faculties: mergeFaculties(...[base, ours, theirs].map((x) => x.pages?.faculties ?? {})) },
    state: { checkedAt: states[newer].checkedAt, sources: section('sources'), pages: section('pages'), documents: section('documents'), guides: section('guides') },
    file: { ...files[newer], proposals: mergeProposals(proposals, { registry, rejectedIds, previous: proposals }), rejectedIds },
    registry,
    report: [ours, theirs][newer - 1].report || ours.report || theirs.report,
  };
}

// --- Pokrivenost ------------------------------------------------------------------------------

/** Najbolje sto je poznato po fakultetu. Upute iz registra su sluzbene, stranice su kandidati ili potvrdjene. */
export function coverage(faculties, sourcedIds) {
  const groups = { rokovi: [], kalendar: [], upute: [], nista: [] };
  for (const [id, entry] of Object.entries(faculties)) {
    const kinds = new Set(entry.pages.filter((p) => p.status !== 'odbaceno').map((p) => p.kind));
    const best = PAGE_KINDS.find((k) => kinds.has(k)) ?? (sourcedIds.has(id) ? 'upute' : 'nista');
    groups[best].push(id);
  }
  return groups;
}

// --- Izvjestaj --------------------------------------------------------------------------------

/**
 * Tekst s weba u Markdown: samo kao kod u jednom retku, pa u njemu ne rade ni HTML, ni poveznice, ni
 * spominjanja (@ime), ni zatvaranje issuea (Closes #1).
 */
export function safeText(value, max = 220) {
  const clean = squash(String(value ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ')).replace(/`/g, "'").replace(/\|/g, '¦');
  return `\`${(clean.length > max ? `${clean.slice(0, max)}...` : clean) || '(prazno)'}\``;
}

export function safeLink(url) {
  let href;
  try { href = new URL(url).href; } catch { return safeText(url); }
  if (!/^https?:/.test(href)) return safeText(url);
  return `<${href.replace(/[<>\s|`]/g, encodeURIComponent)}>`;
}

const pad = (iso) => iso.split('-').reverse().map(Number).join('. ') + '.';

/** Popis prijedloga; isti ispis u izvjestaju, u opisu PR-a i nakon odluke. */
export function proposalLines(proposals, name) {
  if (!proposals.length) return ['Nema prijedloga koje je alat mogao pročitati bez pogađanja.', ''];
  const all = [...new Set(proposals.map((p) => p.facultyId))].filter((f) => proposals.filter((p) => p.facultyId === f).length > 1);
  return [...all.map((f) => `Svi prijedlozi odjednom, ${name(f)}: \`${groupId(f, proposals)}\``), ...(all.length ? [''] : []), ...proposals.flatMap((p) => [
    `- **${name(p.facultyId)}**, ${p.workType}, ${p.academicYear}: **${pad(p.deadlineDate)}**`,
    `  - oznaka: \`${p.id}\``, `  - citat: ${safeText(p.quote, 400)} (${safeText(p.locator)})`, `  - izvor: ${safeLink(p.sourceUrl)}`,
    ...(p.notes.length ? [`  - pazi: ${p.notes.map((n) => safeText(n, 300)).join('; ')}`] : []),
  ])];
}

export const SECTION_1 = '## 1. Prijedlozi rokova predaje (čekaju tvoju potvrdu)';

/** Nakon odluke u izvjestaju ostaju samo prijedlozi koji jos cekaju; ostala poglavlja su nalaz pregleda. */
export function reportAfterDecision(report, proposals, name) {
  const from = report.indexOf(SECTION_1);
  const to = report.indexOf('\n## 2. ');
  if (from < 0 || to < from) throw new Error('izvještaj nema očekivana poglavlja');
  return `${report.slice(0, from).replace(/^Prijedlozi rokova: \d+\./m, `Prijedlozi rokova: ${proposals.length}.`)}${SECTION_1}\n\n${proposalLines(proposals, name).join('\n').trimEnd()}\n${report.slice(to)}`;
}

/** Izvan koda i poveznica u izvjestaju ne smije ostati nista sto GitHub izvrsava: spominjanje, HTML, slika, #broj. */
export function reportProblems(report) {
  const bare = report.replace(/`[^`\n]*`/g, '').replace(/<https?:\/\/[^<>\s]+>/g, '').replace('[docs/GODISNJI_PREGLED.md](../../docs/GODISNJI_PREGLED.md)', '');
  return [['@', /@/], ['HTML', /</], ['poveznica', /\]\(|https?:/], ['broj issuea', /#\d/], ['neparni kod', /`/]].filter(([, re]) => re.test(bare)).map(([label]) => `izvještaj izvan koda sadrži: ${label}`);
}

export function renderReport(data) {
  const { summary, sources, documents, proposals, manual, coverageGroups, faculties, names, guides = [], guidesWithheld = {}, guidesWaiting = 0 } = data;
  const name = (id) => names[id] ?? id;
  const lines = [
    `# Pregled službenih izvora, ${pad(summary.checkedAt)}`, '',
    'Izradio ga je alat bez modela (`npm run source-watch`). Prijedlozi nisu u aplikaciji dok ih ne potvrdiš.',
    'Upute: [docs/GODISNJI_PREGLED.md](../../docs/GODISNJI_PREGLED.md).', '',
    `Akademska godina: ${summary.years.join(' i ')}.`, '',
    '| Izvori iz registra | Broj |', '| --- | --- |',
    ...['isto', 'promijenjeno', 'nestalo', 'nedostupno'].map((s) => `| ${s} | ${summary.sources[s]} |`), '',
    `Prijedlozi rokova: ${proposals.length}. Dokumenti za novu godinu: ${documents.length}. Za ručni pregled: ${manual.length}.`, '',
    SECTION_1, '',
  ];
  lines.push(...proposalLines(proposals, name));
  const changed = sources.filter((s) => s.status === 'promijenjeno' || s.status === 'nestalo');
  const withRules = changed.filter((s) => s.rules.length);
  lines.push('', '## 2. Promijenjeni ili uklonjeni dokumenti na kojima počivaju bodovana pravila', '',
    'Pravila se ne mijenjaju sama. Dokument treba pročitati i po potrebi ispraviti pravilo i registar.', '');
  if (!withRules.length) lines.push('Nema ih.', '');
  for (const s of withRules) {
    lines.push(`- **${name(s.facultyId)}**, \`${s.id}\`: ${s.status}${s.note ? ` (${s.note})` : ''}${s.fresh ? ', novo od zadnjeg pregleda' : ''}`, `  - ${safeLink(s.url)}`);
    const byProfile = new Map();
    for (const r of s.rules) byProfile.set(r.profileId, [...(byProfile.get(r.profileId) ?? []), r]);
    for (const [profile, rules] of byProfile) {
      const gone = rules.filter((r) => r.quoteState === 'citat nije pronađen').map((r) => `\`${r.ruleId}\``);
      const kept = rules.filter((r) => r.quoteState === 'citat i dalje stoji').length;
      lines.push(`  - profil \`${profile}\`: ${rules.length} pravila; citat i dalje stoji: ${kept}; citat nije pronađen: ${gone.length ? gone.join(', ') : '0'}; nije strojno provjerljivo: ${rules.length - kept - gone.length}`);
    }
  }
  const other = changed.filter((s) => !s.rules.length);
  lines.push('', `## 3. Ostali promijenjeni ili uklonjeni izvori (${other.length})`, '', ...other.map((s) => `- ${name(s.facultyId)}, \`${s.id}\`: ${s.status}, ${safeLink(s.url)}`));
  lines.push('', `## 4. Dokumenti za novu akademsku godinu (${documents.length})`, '', ...documents.map((d) => `- ${name(d.facultyId)}, ${d.kind}, ${d.why}: ${safeLink(d.url)}`));
  lines.push('', `## 5. Za ručni pregled (${manual.length})`, '', 'Alat ovdje nije ništa pretpostavio.', '', ...manual.map((m) => `- ${name(m.facultyId)}: ${m.reasons.join('; ')}.${m.url ? ` ${safeLink(m.url)}` : ''}`));
  const down = sources.filter((s) => s.status === 'nedostupno');
  lines.push('', `## 6. Nedostupno pri ovom pregledu (${down.length})`, '', 'Nije dokaz da se išta promijenilo; alat će pokušati ponovno.', '');
  const byReason = new Map();
  for (const s of down) { const k = `${name(s.facultyId)}: ${s.reason}`; byReason.set(k, (byReason.get(k) ?? 0) + 1); }
  lines.push(...[...byReason].sort().map(([k, n]) => `- ${k} (${n})`));
  const count = (k) => coverageGroups[k].length;
  const list = (k) => coverageGroups[k].map((id) => `${name(id)} (\`${id}\`)`).join('; ') || 'nema';
  lines.push('', '## 7. Pokrivenost fakulteta', '', '| Što je poznato | Fakulteta |', '| --- | --- |',
    `| stranica s rokovima obrane ili predaje | ${count('rokovi')} |`, `| samo akademski kalendar | ${count('kalendar')} |`,
    `| samo upute ili pravilnik | ${count('upute')} |`, `| ništa | ${count('nista')} |`, '',
    `Samo upute: ${list('upute')}.`, '', `Ništa: ${list('nista')}.`, '', '### Stranice koje čekaju potvrdu', '');
  for (const [id, entry] of Object.entries(faculties)) {
    for (const p of entry.pages) if (p.status === 'kandidat' && p.kind !== 'upute') lines.push(`- ${name(id)}, ${p.kind}: ${safeLink(p.url)}`);
  }
  lines.push('', `## 8. Upute i predlošci koji nisu u registru izvora (${guides.length})`, '',
    'Nađeno na službenim stranicama; tekst govori o oblikovanju rada. Pravilo iz njih nastaje tek kad ih netko pročita.', '');
  for (const g of [...guides].sort((a, b) => Number(Boolean(b.replaces)) - Number(Boolean(a.replaces)))) {
    const why = !g.replaces ? '' : g.quotes ? `, moguća zamjena za \`${g.replaces}\` (citata koji i dalje stoje: ${g.quotes})` : `, isti dokument kao \`${g.replaces}\` na novoj adresi`;
    lines.push(`- ${name(g.facultyId)}, ${g.kind}${why}: ${safeLink(g.url)}`);
  }
  if (guidesWaiting) lines.push('', `Još nepročitanih kandidata: ${guidesWaiting}; čitaju se u sljedećim krugovima.`);
  const withheld = Object.entries(guidesWithheld);
  if (withheld.length) lines.push('', `Izostavljeno jer naziv možda sadrži ime osobe (pogledaj na stranici fakulteta): ${withheld.map(([id, n]) => `${name(id)} ${n}`).join('; ')}.`);
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}
