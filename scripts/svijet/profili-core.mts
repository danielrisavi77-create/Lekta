/**
 * Slaganje kataloga i profila jedne zemlje iz potvrde pravila ("Lekta Pravilnik"). Cisto: bez
 * datoteka i mreze, isti ulaz uvijek daje isti izlaz.
 *
 *   - pravilo fakulteta je jace od pravila ustanove (`...-sve`), dimenziju po dimenziju;
 *   - pravilo predmeta ili odsjeka (`opseg`) ide u zaseban zapis i nikad ne postaje pravilo fakulteta;
 *   - `preporuka: true` je `advisory` i ne boduje se;
 *   - boduje se samo citat koji je stvarno nadjen u registriranoj snimci; ostalo je `draft`;
 *   - fakultet bez ijednog potvrdjenog pravila za vrstu rada nema profil (ide na opcu provjeru).
 */
import { toLatin } from '../../src/utils/cyrillic';
import type { Izvor, Potvrda, Pravilo, Zapis } from './izvori.mts';
import { sha256 } from './izvori.mts';

interface Sastavnica { id: string; naziv: string; web?: string }
export interface Ustanova { id: string; naziv: string; sastavnice: Sastavnica[]; bezStranice?: string[] }
export interface Zemlja { kod: string; naziv: string; pisma?: string[] }
export interface Dokaz { izvor: Izvor; mjesto: string }
export interface Ulaz {
  zemlja: Zemlja;
  ustanove: Ustanova[];
  potvrda: Potvrda;
  /** Ispravci imena koja sluzbeni registar vodi s greskom, odrezano ili bez mjesta. */
  nazivi?: Record<string, string>;
  /** Dokaz za citat pravila u dokumentu koji ureduje tu vrstu rada, ili null kad ga nema. */
  dokaz: (z: Zapis, dimenzija: string, vrsta: string) => Dokaz | null;
}

type Obj = Record<string, any>;
export interface Izlaz {
  katalog: Obj[];
  profili: Obj[];
  odjeli: Obj[];
  nacrti: Record<string, Obj[]>;
  /** Sto generator namjerno nije primijenio, za covjeka. */
  napomene: string[];
}

export const PROVJERIO = 'agent (nalog vlasnika 2026-12-27)';
const PROGRAM = 'Opći profil fakulteta';

interface Dimenzija {
  checkId: string; polje: string; zastavica: string; label: string; scope: string;
  vrijednost: (v: any) => unknown;
  opis: (v: any) => string;
}
const broj = (n: number): string => String(n).replace('.', ',');
const niz = <T,>(v: T | T[]): T[] => (Array.isArray(v) ? v : [v]);
const DIMENZIJE: Record<string, Dimenzija> = {
  font: { checkId: 'font', polje: 'font', zastavica: 'checkFont', label: 'Font', scope: 'body', vrijednost: (v) => niz(v), opis: (v) => niz(v).join(' ili ') },
  velicina: { checkId: 'font-size', polje: 'size', zastavica: 'checkSize', label: 'Veličina slova', scope: 'body', vrijednost: (v) => niz(v), opis: (v) => `${niz<number>(v).map(broj).join(' ili ')} pt` },
  prored: { checkId: 'line-spacing', polje: 'spacing', zastavica: 'checkSpacing', label: 'Prored', scope: 'body', vrijednost: (v) => v, opis: (v) => broj(v) },
  margine: {
    checkId: 'margins', polje: 'margins', zastavica: 'checkMargins', label: 'Margine', scope: 'whole',
    vrijednost: (v) => ({ top: v.gore, right: v.desno, bottom: v.dolje, left: v.lijevo }),
    opis: (v) => `gore ${broj(v.gore)}, dolje ${broj(v.dolje)}, lijevo ${broj(v.lijevo)}, desno ${broj(v.desno)} cm`,
  },
};

const RAZINE = [
  { workType: 'seminar', slug: 'seminarski', vrste: ['seminarski'] },
  { workType: 'final', slug: 'zavrsni', vrste: ['završni'] },
  { workType: 'graduate', slug: 'diplomski', vrste: ['diplomski', 'magistarski'] },
  { workType: 'specialist', slug: 'specijalisticki', vrste: ['specijalistički'] },
  { workType: 'doctoral', slug: 'doktorski', vrste: ['doktorski'] },
] as const;
const VRSTE: ReadonlySet<string> = new Set(RAZINE.flatMap((r) => [...r.vrste]));

const latinicno = (s: string): string => toLatin(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Naziv na pismu koje se ne prenosi u latinicu (japansko, devanagari) nosi otisak, inace bi svi takvi fakulteti dobili istu praznu oznaku. */
const NEPRENOSIVO = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Devanagari}]/u;
const slug = (s: string): string => (NEPRENOSIVO.test(s) ? [latinicno(s), sha256(s.normalize('NFKC').replace(/\s+/g, '')).slice(0, 8)].filter(Boolean).join('-') : latinicno(s));
const zaCijelu = (id: string): boolean => id.endsWith('-sve');
const kljuc = (z: Zapis): string => z.unos ?? z.id;

/**
 * Preglednik ustanove je s nekih stranica pokupio i tekst poveznice; ime fakulteta je ispred njega.
 * Registar uz ime vodi pravni status, a polusloženicu pise s razmacima oko crtice.
 */
const imeJedinice = (naziv: string): string => naziv.replace(/\s*(saznaj više|opširnije|→).*$/i, '')
  .replace(/\s+(без својства правног лица|акт упозорења.*)$/i, '').replace(/(\p{Ll}о) - (?=\p{Ll})/gu, '$1-').replace(/\s+/g, ' ').trim();
const nijeJedinica = (naziv: string): boolean => /prijava u sustav|e-nastava|moodle/i.test(naziv);

/** Id profila (jedinica, vrsta rada, inacica) smije imati 80 znakova (najdulji nastavak je -diplomski-magistarski), inace ga analitika odbacuje. */
const NAJDULJI_ID = 58;
const kratkiId = (id: string): string => (id.length <= NAJDULJI_ID ? id : id.slice(0, NAJDULJI_ID + 1).replace(/-[^-]*$/, ''));

interface Jedinica { id: string; name: string; ids: string[] }

function jedinice(u: Ustanova, ime: string, sPravilima: ReadonlySet<string>): Jedinica[] {
  const out = new Map<string, Jedinica>();
  const dodaj = (id: string, naziv: string): void => {
    const name = zaCijelu(id) ? ime : imeJedinice(naziv);
    if (nijeJedinica(name)) return;
    const isto = out.get(slug(name));
    if (!isto) { out.set(slug(name), { id, name, ids: [id] }); return; }
    isto.ids.push(id);
    if (!sPravilima.has(isto.id) && sPravilima.has(id)) isto.id = id;
  };
  for (const s of u.sastavnice) dodaj(s.id, s.naziv);
  for (const naziv of u.bezStranice ?? []) dodaj(`${u.id}-${slug(naziv)}`, naziv);
  if (!out.size) dodaj(`${u.id}-sve`, ime);
  const kratki = [...out.values()].map((j) => ({ ...j, id: kratkiId(j.id), puni: j.id }));
  // Dugo ime ustanove pojede razliku medju odsjecima; tada id zavrsava otiskom punog id-a, jednakim u svakom prolazu.
  const sve = kratki.map(({ puni, ...j }) => (puni === j.id || kratki.filter((k) => k.id === j.id).length === 1 ? j
    : { ...j, id: `${j.id.slice(0, NAJDULJI_ID - 7).replace(/-+$/, '')}-${sha256(puni).slice(0, 6)}` }));
  if (new Set(sve.map((j) => j.id)).size !== sve.length) throw new Error(`${u.id}: dvije jedinice istog skracenog id-a`);
  return sve;
}

interface Izbor { z: Zapis; dim: string; p: Pravilo; citat: string; dokaz: Dokaz | null }
type Pravila = Map<string, Izbor>;
const boduje = (i: Izbor): boolean => !!i.dokaz && !i.p.preporuka;

/** Zemlja koja pise i latinicom prikazuje se latinicom, kao i sucelje; sluzbeno cirilicno ime ostaje kao drugo ime. */
const uLatinicu = (zemlja: Zemlja): ((s: string) => string) => (zemlja.pisma?.includes('latinica') ? toLatin : (s) => s);

export function slozi({ zemlja, ustanove: izRegistra, potvrda, dokaz, nazivi = {} }: Ulaz): Izlaz {
  const pravoIme = (n: string): string => nazivi[n] ?? n;
  const ustanove = izRegistra.map((u) => ({
    ...u, naziv: pravoIme(u.naziv), sastavnice: u.sastavnice.map((s) => ({ ...s, naziv: pravoIme(s.naziv) })), bezStranice: u.bezStranice?.map(pravoIme),
  }));
  // Na mjestu, jer se dokaz trazi po samom zapisu.
  for (const z of potvrda.zapisi) { z.ustanova = pravoIme(z.ustanova); z.jedinica = pravoIme(z.jedinica); }
  const prikaz = uLatinicu(zemlja);
  const napomene: string[] = [];
  const katalog: Obj[] = [];
  const profili: Obj[] = [];
  const odjeli: Obj[] = [];
  const nacrti: Record<string, Obj[]> = {};
  const danas = potvrda.provjereno;
  const sPravilima = new Set(potvrda.zapisi.map((z) => z.id));
  const iskoristeni = new Set<Zapis>();

  for (const z of potvrda.zapisi) {
    for (const v of z.vrste) if (!VRSTE.has(v)) napomene.push(`${kljuc(z)}: nepoznata vrsta rada "${v}"`);
    for (const d of Object.keys(z.pravila)) if (!DIMENZIJE[d]) napomene.push(`${kljuc(z)}: nepoznata dimenzija "${d}"`);
  }

  /** Pravila zapisa za jednu vrstu. Dva zapisa s razlicitom vrijednoscu ne smiju tiho odluciti. */
  const pravilaZa = (zapisi: Zapis[], vrsta: string, tko: string): Pravila => {
    const out: Pravila = new Map();
    const sporne = new Set<string>();
    for (const z of zapisi) {
      if (!z.vrste.includes(vrsta)) continue;
      iskoristeni.add(z);
      for (const [dim, p] of Object.entries(z.pravila)) {
        if (!DIMENZIJE[dim] || sporne.has(dim)) continue;
        const novi: Izbor = { z, dim, p, citat: p.citatPoVrsti?.[vrsta] ?? p.citat, dokaz: dokaz(z, dim, vrsta) };
        const stari = out.get(dim);
        if (!stari) out.set(dim, novi);
        else if (JSON.stringify(stari.p.vrijednost) !== JSON.stringify(p.vrijednost)) {
          sporne.add(dim);
          out.delete(dim);
          napomene.push(`${tko}, ${vrsta}: dva dokumenta propisuju razlicito (${dim}), pa se ne primjenjuje nijedan`);
        } else if (!boduje(stari) && boduje(novi)) out.set(dim, novi);
      }
    }
    return out;
  };

  /** Fakultet je jaci. Nepotvrdjeno pravilo fakulteta drzi mjesto: vrijednost ustanove ga ne smije tiho zamijeniti. */
  const naslijedi = (svoja: Pravila, opca: Pravila): Pravila => {
    const out: Pravila = new Map();
    for (const dim of Object.keys(DIMENZIJE)) {
      const a = svoja.get(dim);
      const b = opca.get(dim);
      const isto = a && b && JSON.stringify(a.p.vrijednost) === JSON.stringify(b.p.vrijednost);
      const odabir = a && !(isto && !a.dokaz && b.dokaz) ? a : b;
      if (odabir) out.set(dim, odabir);
    }
    return out;
  };

  const unos = (profileId: string, i: Izbor): Obj => {
    const d = DIMENZIJE[i.dim];
    const status = !i.dokaz ? 'draft' : i.p.preporuka ? 'advisory' : 'verified';
    return {
      ruleId: `${profileId}--${d.checkId}`,
      checkId: d.checkId,
      value: d.vrijednost(i.p.vrijednost),
      category: 'format',
      label: d.label,
      modality: i.p.preporuka ? 'recommendation' : 'directive',
      scope: d.scope,
      modalitySource: 'agent-read',
      authority: zaCijelu(i.z.id) ? 'general' : 'program-page',
      sourceId: i.dokaz?.izvor.id ?? null,
      sourcePage: i.dokaz?.mjesto ?? null,
      quote: i.citat,
      machineCheckable: true,
      autoFixable: false,
      fixerId: null,
      status,
      scored: status === 'verified',
      ...(status === 'draft'
        ? { note: 'Citat nije nadjen u snimci dokumenta koji ureduje tu vrstu rada (npr. skenirani dokument), pa se pravilo ne boduje.' }
        : { verifiedBy: PROVJERIO, reviewedBy: null, lastVerified: danas, confirmedVia: 'agent-owner-order', verifiedHash: i.dokaz!.izvor.snapshotHash }),
    };
  };

  const vrijednosti = (izbori: Izbor[]): Obj => {
    const rules: Obj = {};
    for (const i of izbori) {
      if (!i.dokaz) continue;
      const d = DIMENZIJE[i.dim];
      rules[d.polje] = d.vrijednost(i.p.vrijednost);
      rules[d.zastavica] = true;
    }
    return rules;
  };
  const cinjenice = (izbori: Izbor[]): string[] => izbori.filter((i) => i.dokaz)
    .map((i) => `${DIMENZIJE[i.dim].label}: ${DIMENZIJE[i.dim].opis(i.p.vrijednost)}${i.p.preporuka ? ' (preporuka)' : ''}`);
  const izvori = (izbori: Izbor[]): Obj[] => [...new Map(izbori.filter((i) => i.dokaz)
    .map((i) => [i.dokaz!.izvor.url, { title: i.dokaz!.izvor.title, url: i.dokaz!.izvor.url }])).values()];
  const popis = (izbori: Izbor[]): string => izbori.map((i) => DIMENZIJE[i.dim].label.toLowerCase()).join(', ');
  const POSTENO = 'Pravila je iz službenog dokumenta pročitao i s njim usporedio agent, a ne čovjek.';

  for (const u of ustanove) {
    const suSve = new Set(u.sastavnice.filter((s) => zaCijelu(s.id)).map((s) => s.id));
    const zapisiU = potvrda.zapisi.filter((z) => u.sastavnice.some((s) => s.id === z.id));
    const ime = prikaz(imeJedinice(zapisiU[0]?.ustanova ?? u.naziv));
    const drugaImena = [...new Set([u.naziv, ...u.sastavnice.filter((s) => zaCijelu(s.id)).map((s) => s.naziv)])].filter((n) => n !== ime);
    const opci = zapisiU.filter((z) => suSve.has(z.id) && !z.opseg);
    const units: Obj[] = [];

    for (const j of jedinice(u, ime, sPravilima).map((x) => ({ ...x, name: prikaz(x.name) }))) {
      const svi = zapisiU.filter((z) => j.ids.includes(z.id));
      const vlastiti = svi.filter((z) => {
        if (zaCijelu(z.id) || z.opseg) return false;
        // Dokument opisuje drugu jedinicu nego ona na cijoj je stranici nadjen: ne pogadja se cija su pravila.
        if (slug(imeJedinice(z.jedinica)) === slug(j.name)) return true;
        iskoristeni.add(z);
        napomene.push(`${kljuc(z)}: dokument je za "${z.jedinica}", a zapis vodi na "${j.name}"; nije primijenjen`);
        return false;
      });
      const imaProfil: string[] = [];

      for (const r of RAZINE) {
        const poVrsti = r.vrste.map((v) => ({ v, p: naslijedi(pravilaZa(vlastiti, v, j.name), pravilaZa(opci, v, ime)) })).filter((x) => x.p.size);
        const otisak = (p: Pravila): string => JSON.stringify([...p].map(([d, i]) => [d, i.p.vrijednost, i.p.preporuka ?? false, !!i.dokaz]));
        const razlicite = new Set(poVrsti.map((x) => otisak(x.p))).size > 1;
        const skupine = razlicite ? poVrsti.map((x) => ({ vrste: [x.v], p: x.p })) : poVrsti.length ? [{ vrste: poVrsti.map((x) => x.v), p: poVrsti[0].p }] : [];
        for (const s of skupine) {
          const izbori = [...s.p.values()];
          const id = `${j.id}-${r.slug}${razlicite ? `-${slug(s.vrste[0])}` : ''}`;
          if (!izbori.some((i) => i.dokaz)) {
            napomene.push(`${id}: nijedan citat nije potvrden u dokumentu za tu vrstu rada, ide na opcu provjeru`);
            continue;
          }
          const obvezna = izbori.filter(boduje);
          const savjet = izbori.filter((i) => i.dokaz && i.p.preporuka);
          const cekaju = izbori.filter((i) => !i.dokaz);
          const naslijedena = zaCijelu(j.id) ? [] : izbori.filter((i) => i.dokaz && zaCijelu(i.z.id));
          nacrti[id] = izbori.map((i) => unos(id, i));
          imaProfil.push(id);
          profili.push({
            id,
            unitId: j.id,
            programs: [PROGRAM],
            workTypes: [r.workType],
            status: 'partial',
            profileLabel: `${j.name}${j.name === ime ? '' : `, ${ime}`} · ${s.vrste.join(' i ')} rad`,
            ...(razlicite ? { variant: slug(s.vrste[0]), variantLabel: `${s.vrste[0][0].toUpperCase()}${s.vrste[0].slice(1)} rad` } : {}),
            verifiedAt: danas,
            rules: {
              checkFont: false, checkSize: false, checkSpacing: false, checkMargins: false,
              ...vrijednosti(izbori),
              requireToc: false, requirePageNumbers: false, requiredSections: [], requireElementSources: false,
              requireListsWhenElements: false, scoreStructure: false, scoreElements: false, checkSectionShares: false, checkTitlePage: false,
            },
            facts: cinjenice(izbori),
            note: [
              `Lekta Pravilnik: pravila vrijede za ${s.vrste.join(' i ')} rad.`,
              obvezna.length ? `Boduje se: ${popis(obvezna)}.` : 'Izvor navodi samo preporuke, pa se ništa ne boduje.',
              savjet.length ? `Samo preporuka izvora, bez bodova: ${popis(savjet)}.` : '',
              naslijedena.length ? `Iz općih pravila ustanove: ${popis(naslijedena)}.` : '',
              cekaju.length ? `Još nije potvrđeno, pa se ne boduje: ${popis(cekaju)}.` : '',
              POSTENO,
            ].filter(Boolean).join(' '),
            normativeScope: obvezna.map((i) => DIMENZIJE[i.dim].label.toLowerCase()),
            advisoryScope: [...savjet.map((i) => `${DIMENZIJE[i.dim].label.toLowerCase()} (izvor navodi kao preporuku)`), 'citiranje, struktura i opseg ovise o uputi fakulteta i mentora'],
            sources: izvori(izbori),
            ruleAuthority: 'official-sources-only',
            fieldValidation: null,
          });
        }
      }

      for (const z of svi.filter((x) => x.opseg)) {
        iskoristeni.add(z);
        const o = z.opseg as { predmet?: string; odsjek?: string; oznake?: string[]; jezik?: string };
        const oznake = o.oznake ?? [];
        const name = prikaz(o.predmet ?? o.odsjek ?? '') || (oznake.length ? `${oznake.length > 1 ? 'Predmeti' : 'Predmet'} ${oznake.join(' i ')}` : '');
        const izbori = Object.keys(DIMENZIJE).filter((d) => z.pravila[d]).map((dim): Izbor => ({ z, dim, p: z.pravila[dim], citat: z.pravila[dim].citatPoVrsti?.[z.vrste[0]] ?? z.pravila[dim].citat, dokaz: dokaz(z, dim, z.vrste[0]) }));
        if (!name || !izbori.some((i) => i.dokaz)) { napomene.push(`${kljuc(z)}: opseg bez imena ili bez potvrdenog citata; nije primijenjen`); continue; }
        const razine = RAZINE.filter((r) => r.vrste.some((v) => z.vrste.includes(v)));
        const osnova = `${j.id}-${slug(o.predmet ?? o.odsjek ?? oznake.join(' '))}`;
        // Isti odsjek moze imati zaseban pravilnik za svaku vrstu rada.
        const id = odjeli.some((d) => d.id === osnova) ? `${osnova}-${razine[0]?.slug}` : osnova;
        const obvezna = izbori.filter(boduje);
        nacrti[id] = izbori.map((i) => unos(id, i));
        odjeli.push({
          id,
          unitId: j.id,
          name,
          status: 'partial',
          programs: [PROGRAM],
          workTypes: razine.map((r) => r.workType),
          ruleAuthority: 'official-sources-only',
          prepoznaj: oznake.length ? oznake : [name],
          rules: vrijednosti(obvezna),
          facts: cinjenice(izbori),
          note: `Lekta Pravilnik: ovo vrijedi samo za ${o.odsjek ? 'taj odsjek' : 'te predmete'}, ne za cijeli fakultet. ${POSTENO}`,
          manualChecks: izbori.filter((i) => i.dokaz && i.p.preporuka).map((i) => `Preporuka izvora, ${DIMENZIJE[i.dim].label.toLowerCase()}: ${DIMENZIJE[i.dim].opis(i.p.vrijednost)}.`),
          sources: izvori(izbori),
        });
      }
      units.push({ id: j.id, name: j.name, family: 'mixed', programs: [PROGRAM], status: imaProfil.length ? 'generic' : 'research' });
    }
    katalog.push({ country: zemlja.kod, countryName: zemlja.naziv, id: u.id, name: ime, ...(drugaImena.length ? { aliases: drugaImena } : {}), units });
  }
  for (const z of potvrda.zapisi) if (!iskoristeni.has(z) && z.vrste.some((v) => VRSTE.has(v))) napomene.push(`${kljuc(z)}: jedinica nije u popisu ustanova`);
  const ids = [...profili, ...odjeli].map((p) => p.id);
  const dupli = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dupli.length) throw new Error(`dupli id profila: ${dupli.join(', ')}`);
  return { katalog, profili, odjeli, nacrti, napomene: [...new Set(napomene)] };
}

/** Zapisi drugih zemalja i Hrvatske ostaju, zapisi ove zemlje se zamjenjuju na svome mjestu, pa redoslijed zemalja miruje. */
export const zamijeni = <T,>(postojeci: T[], novi: T[], izZemlje: (x: T) => boolean): T[] => {
  const prvi = postojeci.findIndex(izZemlje);
  const prije = (prvi < 0 ? postojeci : postojeci.slice(0, prvi));
  return [...prije, ...novi, ...(prvi < 0 ? [] : postojeci.slice(prvi).filter((x) => !izZemlje(x)))];
};

/**
 * Dnevnik je append-only: dodaje se samo ono cega u njemu jos nema, a pravilo koje se vise ne
 * boduje dobiva zapis `retired`. Ponovljen poziv ne dodaje nista.
 */
export function dopuniDnevnik(dnevnik: Obj[], nacrti: Record<string, Obj[]>, prefiks: string, datum: string): Obj[] {
  const zadnji = new Map<string, Obj>();
  for (const e of dnevnik) if (e.profileId.startsWith(prefiks)) zadnji.set(e.ruleId, e);
  const novi: Obj[] = [];
  const upis = (e: Obj, action: string, note: string): void => {
    const osnova = `led-${e.ruleId}-${action}-${datum}`;
    const n = [...dnevnik, ...novi].filter((x) => x.id === osnova || x.id.startsWith(`${osnova}-`)).length;
    novi.push({ id: n ? `${osnova}-${n + 1}` : osnova, ruleId: e.ruleId, profileId: e.profileId, action, actor: PROVJERIO, timestamp: datum, sourceId: e.sourceId, sourcePage: e.sourcePage, quote: e.quote, note });
  };
  const ziva = new Set<string>();
  for (const [profileId, entries] of Object.entries(nacrti)) {
    for (const e of entries) {
      if (e.status === 'draft') continue;
      ziva.add(e.ruleId);
      const s = zadnji.get(e.ruleId);
      if (s && s.action === e.status && s.sourceId === e.sourceId && s.sourcePage === e.sourcePage && s.quote === e.quote) continue;
      upis({ ...e, profileId }, e.status, e.status === 'verified'
        ? 'Citat strojno potvrden u registriranoj snimci; vrijednost i citat procitao agent po nalogu vlasnika 2026-12-27. Covjek izvor nije pojedinacno citao.'
        : 'Izvor vrijednost navodi kao preporuku; bez bodova. Procitao agent po nalogu vlasnika 2026-12-27.');
    }
  }
  for (const [ruleId, s] of zadnji) if (!ziva.has(ruleId) && s.action !== 'retired') upis(s, 'retired', 'Pravilo vise ne slijedi iz potvrde ili snimke.');
  return novi.length ? [...dnevnik, ...novi] : dnevnik;
}
