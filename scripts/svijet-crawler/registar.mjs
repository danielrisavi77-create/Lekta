import { readFileSync } from 'node:fs';

/** Ustanove visokog obrazovanja jedne drzave iz registra ROR (https://ror.org, CC0, bez kljuca). */
/** Registar pod "obrazovanje" vodi i vrtice, srednje skole i domove; ustanova visokog obrazovanja vidi se po nazivu. */
export const VISOKO = /universi|univerz|uniwersy|sveučili|veleučili|visoka|visoko|vysok|hochschule|akadem|academ|politechni|polytechni|politecnic|politekni|politécnic|institut|sekolah tinggi|fakult|facult|főiskola|egyetem|teológi|višja|business school|college|école|escuela superior|faculdade|centro universit|üniversite|університет|інститут|академі|大学|学院|wyższ|uczelni|yüksekokul|enstitü|escola superior|seminári|higher education|graduate school/i;
const NIZE = /high school|lisesi|liceum|gymn[aá]zi|mateřsk|základní|střední|\bMŠ |hospital|dětsk|diagnostický|szkoł[ay] podstawow|przedszkol|colégio|ensino médio|directorate|anadolu lisesi/i;
/** Sigurno nije fakultet, kako god se jos zvala: skola koja se zavrsava prije studija ili istrazivacki centar. */
const NIJE = /(?:高等学校|高校|中学校|小学校|幼稚園|(?:high|elementary|primary|secondary) school|gymnasium(?: \S+)?)$|^bff bern|^centro (?:interuniversit|de (?:investiga|geof|biotec|estudos (?!superiores)))|^unidade de |^cl[ií]nica /i;
/** Registar pod "obrazovanje" vodi i laboratorije, zaklade, glazbene skole i nakladnike; rad se na njima ne predaje. */
const NIJE_USTANOVA = /^(?:laborat[oó]rio|grupo de|centro (?!.*(?:universit|ensino|superior|federal|educa))|observat[oó]rio|n[uú]cleo|associa[cç][aã]o|funda[cç][aã]o (?!.*(?:universidade|ensino superior|faculdade))|c[aá]tedra|agrupamento de escolas|externato|escola (?:b[aá]sica|de m[uú]sica|secund)|academia de m[uú]sica|conservatório|conservatorio profesional|teatro|editora|edi[cç][oõ]es) ?|(?:センター|研究所|病院|学校法人)$/i;
/** Isto za njemacko i francusko govorno podrucje: kantonske skole, istrazivacki instituti, muzeji, uredi. Rijec "Hochschule" ili "Universitat" u imenu uvijek ostavlja ustanovu. */
const VISOKO_DE = /hochschul|universit(?!ätsverlag|ätenkonf|aire de suisse)|haute[s]? école|akademie der bildenden|filmakademie|popakademie|militärakademie|hautes études|\binsa\b|supérieur|école/i;
const NIJE_DE = /^(?:institut (?:für|zur|der|dr|für)|(?:\S+ )?(?:forschungs|staats|landes|bildungs)institut|.*(?:zentrum|centre|center)\b|max[- ]planck|international max planck|helmholtz|kantonsschule|neue (?:kantons|mädchen)schule|kollegium|gymnas|lic(?:eo|ée) |école secondaire|etablissement primaire|allgemeine|beruf|bff |technische fachschule|landwirtschaftliche|höhere bundes|.*(?:museum|museumspäd|schulstiftung|theater\w*|bildungswerk|vereinigung|verlag|lehrinstitut|lehranstalt\w*|versuchsanstalt|schulamt|bildungsamt|sekretariat|stiftung volmarstein|der wissenschaften|konferenz|conférence)\b|\S+ \(germany\)|geschäftsstelle|jesuiten|physiologisches|musikwissenschaftliches seminar|munich center)/i;
/** Francuska, Spanjolska i Italija: laboratoriji, zvjezdarnice, skolske uprave, gimnazije, akademije znanosti i zaklade. Talijanski konzervatorij je visoka skola. */
const NIJE_ROMANSKI = /^(?:laboratoire|observatoire|acad[eé]mie (?:de |des |nationale)|lyc[eé]e|encpb|mus[eé]e|registre|réseau|fédération|technologie médicale|institut (?:d'astrophysique|terre |de recherche|français de la (?:mer|brasserie)|d'etudes avancées|metr[oò]poli|de biomedicina)|(?:systèmes|modèles|biologie|nutrition|méthodes|pratiques|interfaces|enveloppes|architecture|autonomie|droit) ?[,&]? (?!.*(?:école|universi))|brain tech|plant health|collège de france|ort france|gip |terre des sciences|universcience|établissement public|isblue|eplefpa|emso|instituto de (?:investigaci|estudios (?:catal|financ)|educaci[oó]n secundaria)|(?:centro|basque center for|fundaci[oó]n|departamento|proyecto|sociedad|colegio|casa de|centre for|grupos)(?! .*(?:universi|superior))|real academia|instituto (?:municipal|infancia|nacional de silicosis|tecnico agron|catal[aá]n de arq)|istituto (?:di (?:ricerche|matematica|ingegneria)|italiano|tecnico|nazionale di fisica|per le variazioni)|studio |fondazione studio|palazzo|liceo|azienda|collegio (?:ghis|carlo)|institute (?:for geometry|of cosmos)|european (?:research|nuclear)|koninklijk|.*\((?:france|spain|italy)\)$)/i;
/** Ustanova upisana samo kraticom (SGH, FGV, CEFET-MG) ostaje: ispada tek ono sto se samo predstavlja kao niza skola. */
export const mozeBitiVisoko = (o) => !o.names.some((n) => ['fr', 'es', 'it'].includes(n.lang) && n.types?.includes('label') && NIJE_ROMANSKI.test(n.value)) && !o.names.some((n) => ['de', 'fr'].includes(n.lang) && n.types?.includes('label') && NIJE_DE.test(n.value) && !VISOKO_DE.test(n.value)) && !o.names.some((n) => NIJE.test(n.value) || n.types?.includes('ror_display') && NIJE_USTANOVA.test(n.value)) && !NIJE_USTANOVA.test(o.names.find((n) => ['ja', 'pt'].includes(n.lang) && n.types?.includes('label'))?.value ?? '') && (o.names.some((n) => VISOKO.test(n.value)) || !o.names.some((n) => NIZE.test(n.value)));
// Listanje ROR-a ponavlja i preskace zapise (HR: 54 od 61), pa se svaka drzava dijeli po pocetku oznake dok odgovor ne stane na jednu stranicu.
const ZNAKOVI = [...'0123456789abcdefghjkmnpqrstvwxyz'];

async function upit(drzava, pocetak) {
  const uvjet = encodeURIComponent(`id:https\\:\\/\\/ror.org\\/${pocetak}*`);
  const adresa = `https://api.ror.org/v2/organizations?filter=types:education,status:active,country.country_code:${drzava}&query.advanced=${uvjet}`;
  for (let pokusaj = 0; ; pokusaj += 1) {
    const r = await fetch(adresa).catch(() => null);
    if (r?.ok) return r.json();
    if (pokusaj === 9) throw new Error(`ROR ${drzava} ${pocetak}: ${r?.status ?? 'mreza'}`);
    await new Promise((ok) => setTimeout(ok, Math.min(60_000, 2000 * 2 ** pokusaj)));
  }
}

const domena = (web) => new URL(web).hostname.replace(/^www\./, '');
/** ROR ne vodi sve male visoke skole, pa ih `dopuna.json` nadopunjuje; ustanova koju ROR vec ima ne ulazi dvaput. */
export function dopuni(drzava, izRora, dopuna = JSON.parse(readFileSync(new URL('./dopuna.json', import.meta.url), 'utf8'))) {
  const ima = new Set(izRora.flatMap((o) => (o.links ?? []).filter((l) => l.type === 'website').map((l) => domena(l.value))));
  return [...izRora, ...(dopuna[drzava] ?? []).filter((u) => !ima.has(domena(u.web))).map((u) => ({
    id: `dopuna:${domena(u.web)}`, names: [{ value: u.naziv, types: ['ror_display'], lang: null }], links: [{ type: 'website', value: u.web }],
  }))];
}

export async function ustanove(drzava) {
  const nadjeno = new Map();
  const red = ['0'];
  let ukupno = 0;
  while (red.length) {
    await Promise.all(red.splice(0, 6).map(async (pocetak) => {
      const o = await upit(drzava, pocetak);
      if (pocetak === '0') ukupno = o.number_of_results;
      if (o.number_of_results > o.items.length) red.push(...ZNAKOVI.map((z) => pocetak + z));
      else for (const x of o.items) nadjeno.set(x.id, x);
    }));
  }
  if (nadjeno.size !== ukupno) throw new Error(`ROR ${drzava}: ${nadjeno.size} od ${ukupno} ustanova`);
  return dopuni(drzava, [...nadjeno.values()]);
}

const KANA = /^[\u3040-\u309f]+$/;
/** Registar uz naziv vodi i kratice ("AKU") i citanje hiraganom; za prikaz vrijedi puni naziv na jeziku zemlje. */
export function nazivUstanove(o, jezici) {
  const puni = o.names.filter((n) => !n.types.includes('acronym') && !KANA.test(n.value));
  const naJeziku = jezici.flatMap((j) => ['ror_display', 'label', 'alias'].map((v) => puni.find((n) => n.lang === j && n.types.includes(v)))).find(Boolean);
  return (naJeziku ?? puni.find((n) => n.types.includes('ror_display')) ?? puni[0] ?? o.names[0]).value;
}
const webUstanove = (o) => o.links?.find((l) => l.type === 'website')?.value;
/**
 * Institut upisan s adresom svojeg sveucilista ("up.pt/icbas") nije vlasnik tog weba: zadrzava ga sveuciliste.
 * Presuduje veza iz registra, jer isti web dijele i ustanove koje jedna drugoj nisu nadredene.
 */
export function nadredenaNaIstomWebu(o, poId) {
  if (!webUstanove(o)) return null;
  for (const r of o.relationships ?? []) {
    const p = r.type === 'parent' ? poId.get(r.id) : null;
    if (p && p !== o && webUstanove(p) && mozeBitiVisoko(p) && host(webUstanove(p)) === host(webUstanove(o)) && !(p.names.some((n) => /法人|corporation/i.test(n.value)))) return p;
  }
  return null;
}

export const host = (url) => new URL(url).hostname.replace(/^www\./, '');

/** Isti web u istoj drzavi cita se jednom; ostale jedinice navodi `uz`. */
export function spojiIsteWebove(popis) {
  const po = new Map();
  for (const x of popis) {
    const u = new URL(x.url);
    const k = `${host(x.url)}${u.pathname.replace(/\/+$/, '')}${u.search}`;
    if (po.has(k)) (po.get(k).uz ??= []).push(x.id);
    else po.set(k, { ...x });
  }
  return [...po.values()];
}
