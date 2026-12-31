/**
 * Radnik skupnog testiranja: JEDAN rad u vlastitom procesu, da ga glavna skripta moze prekinuti i kad se
 * vrti u sinkronoj petlji ili ostane bez memorije. Poziva ga samo `skupno-testiranje.mts`.
 *
 * Argument je JSON zadatak { putanja, vrstaDatoteke, id, profil, vrsta, izlaz }; ishod ide u `izlaz`.
 * Mjerenje je `runOneDetailed` iz harnessa stvarnog korpusa, uz profil slozen kao u aplikaciji.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { installXmlDomParser } from '../src/docx/xml-dom-install';
import { mjereDokumenta, promjenaMargina, znakoviPretvorbe } from './skupno-testiranje-core.mjs';

installXmlDomParser(true); // prije uvoza analize
// Radovi ne smiju napustiti stroj: svaki pokusaj mreze je greska, ne tihi zahtjev.
globalThis.fetch = () => Promise.reject(new Error('mreza je iskljucena u skupnom testiranju'));

interface Zadatak { putanja: string; vrstaDatoteke: 'docx' | 'pdf'; id: string; profil: string; vrsta: string; izlaz: string }
const zadatak = JSON.parse(readFileSync(process.argv.slice(2).filter((a) => a !== '--')[0], 'utf8')) as Zadatak;

class Greska extends Error {
  constructor(readonly kod: string, poruka: string) { super(poruka); }
}

async function obradi(): Promise<Record<string, unknown>> {
  const { readZip } = await import('../src/repair/zip-codec');
  const { runOneDetailed } = await import('../tests/real-corpus/harness'); // ucitava i pravila profila
  const { resolveProfile } = await import('../src/analysis/golden-entry');
  const { ensureRepairMapHeavy } = await import('../src/profiles/profile-runtime-maps');
  const { composeAnalysisProfile } = await import('../src/profiles/compose-profile');
  const { VERIFIED_PROFILE_REGISTRY } = await import('../src/profiles/profile-registry');
  await ensureRepairMapHeavy();

  let bajtovi = new Uint8Array(readFileSync(zadatak.putanja));
  if (zadatak.vrstaDatoteke === 'pdf') {
    const { pdfToDocx, PdfUvozGreska } = await import('../src/import/pdf');
    const { prepareUpload } = await import('../src/import/document-import');
    const { writeZip } = await import('../src/repair/zip-codec');
    try {
      // Isti put kao u aplikaciji: oznaka uvoza u paketu gasi provjere koje PDF ne moze izmjeriti.
      const { file } = await prepareUpload(new File([bajtovi], `${zadatak.id}.pdf`), {
        odt: () => Promise.reject(new Error('odt nije podrzan')),
        pdf: async () => async (datoteka) => pdfToDocx(new Uint8Array(await datoteka.arrayBuffer())),
        addPart: async (docx, name, content) => writeZip([...(await readZip(docx)), { name, data: new TextEncoder().encode(content) }]),
      });
      bajtovi = new Uint8Array(await file.arrayBuffer());
    } catch (e) {
      throw new Greska(e instanceof PdfUvozGreska ? `pdf-${e.kod}` : 'pdf-pretvorba', String((e as Error).stack ?? e));
    }
  }

  const dijeloviIz = async (paket: Uint8Array) => Object.fromEntries(
    (await readZip(paket)).filter((e) => ['word/document.xml', 'docProps/custom.xml'].includes(e.name)).map((e) => [e.name, new TextDecoder().decode(e.data)]),
  ) as Record<string, string>;
  let dijelovi: Record<string, string>;
  try {
    dijelovi = await dijeloviIz(bajtovi);
  } catch (e) {
    throw new Greska('neispravan-paket', String((e as Error).stack ?? e));
  }
  if (!dijelovi['word/document.xml']) throw new Greska('neispravan-paket', 'nema word/document.xml');

  const definicija = VERIFIED_PROFILE_REGISTRY.find((p) => p.id === zadatak.profil);
  if (!definicija) throw new Greska('profil', `nepoznat profil ${zadatak.profil}`);
  const citationStyle = String((definicija.rules as Record<string, unknown>).recommendedCitation || 'fpzg');
  const sirovi = resolveProfile(zadatak.profil) as Record<string, unknown>;
  const opis = Object.fromEntries(
    ['name', 'statusKey', 'status', 'verified', 'definitionId', 'sources', 'facts', 'verifiedAt', 'documentDate', 'manualChecks', 'normativeScope', 'advisoryScope', 'sourceHierarchy'].map((k) => [k, sirovi[k]]),
  );
  const profile = {
    ...composeAnalysisProfile({ definition: definicija as never, unitId: definicija.unitId, workType: zadatak.vrsta, citationStyle }),
    ...opis,
    selection: { workType: zadatak.vrsta },
  };

  const ulaz = join(dirname(zadatak.izlaz), `${zadatak.id}.docx`);
  writeFileSync(ulaz, bajtovi);
  const { result, beforeChecks, repairedBytes, textChange } = await runOneDetailed(
    { documentId: zadatak.id, fileName: `${zadatak.id}.docx`, profileId: zadatak.profil, holdout: false, expectationProvenance: 'derived' },
    dirname(ulaz), undefined, { profile, settings: { workType: zadatak.vrsta, citationStyle } },
  );
  if (!beforeChecks || !repairedBytes) throw new Greska('analiza-ili-popravak', result.error ?? 'nepoznato');

  const prije = mjereDokumenta(dijelovi['word/document.xml']);
  const poslije = mjereDokumenta((await dijeloviIz(repairedBytes))['word/document.xml'] ?? '');
  const znakovi = zadatak.vrstaDatoteke === 'pdf' ? [] : znakoviPretvorbe(dijelovi);
  const izvor = zadatak.vrstaDatoteke === 'pdf' ? 'pdf' : znakovi.length ? 'docx-iz-pdfa' : 'docx';
  return {
    izvor,
    znakoviPretvorbe: znakovi,
    oblikovanjeMjerodavno: izvor === 'docx',
    ocjenaPrije: result.before.score,
    ocjenaPoslije: result.after?.score ?? null,
    nalazi: [...new Set(beforeChecks.filter((c) => c.id && (c.status === 'fail' || c.status === 'warn')).map((c) => c.id as string))].sort(),
    promjeneStatusa: result.statusChanges,
    primijenjeniFixeri: result.changedFixerIds,
    tekst: textChange,
    drugiProlazBezPromjene: result.secondPassNoOp,
    sekcijaPrije: prije.sekcija,
    sekcijaPoslije: poslije.sekcija,
    sekcijaPromijenjenihMargina: promjenaMargina(prije.margine, poslije.margine),
    uklonjenoPraznih: prije.praznih - poslije.praznih,
    // Samo imena i brojevi: `visibleTextProblems` i opisi integriteta mogu nositi tekst rada.
    padovi: [
      ...(textChange === 'unexpected' ? ['tekst-promijenjen'] : []),
      ...(result.secondPassNoOp ? [] : ['drugi-prolaz-mijenja']),
      ...(result.integrityFailure ? ['integritet-odbijen'] : []),
      ...(result.outputReadable && result.packageWellFormed ? [] : ['neispravan-izlaz']),
      ...(result.droppedEntryCount ? ['izgubljen-dio-paketa'] : []),
      ...result.passRegressionChecks.map((id) => `regresija:${id}`),
    ],
  };
}

let ishod: Record<string, unknown>;
try {
  ishod = { red: await obradi() };
} catch (e) {
  ishod = { greska: e instanceof Greska ? e.kod : 'iznimka', detalj: String((e as Error)?.stack ?? e) };
}
writeFileSync(zadatak.izlaz, JSON.stringify(ishod), { mode: 0o600 });
process.exit(0);
