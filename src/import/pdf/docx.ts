/** Model rada u .docx: ulaz analize i verzija za uredjivanje koju student moze preuzeti. Paket zato mora biti valjan. */
import { writeZip } from '../../repair/zip-codec';
import type { NizPopisa, Popis } from './popisi';
import type { Dio, Element, Odsjecak, Rad } from './raspored';
import { RUB, type SpojCelija } from './tipovi';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const GLAVA = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const SEKCIJA = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const ODNOS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const xml = (t: string): string => [...t].filter((c) => { const k = c.codePointAt(0) ?? 0; return k === 9 || k === 10 || (k >= 32 && !(k >= 0xd800 && k <= 0xdfff) && k !== 0xfffe && k !== 0xffff); }).join('')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Mjesto slike ciji bajtovi nisu procitani: prazan okvir njezine velicine. Bez `a:blip`, jer slike nema pa se ne smije mjeriti ni njezina rezolucija. */
const mjestoSlike = (id: number, w: number, h: number): string =>
  `<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="${id}" name="Slika ${id}"/><wp:cNvGraphicFramePr/>`
  + `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
  + '<a:solidFill><a:srgbClr val="F2F2F2"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="A6A6A6"/></a:solidFill></a:ln></wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing>';
/** Prava slika. `rez` je udio odrezan slijeva, odozgo, zdesna i odozdo. */
const slika = (id: number, w: number, h: number, medij: number, rez?: readonly number[]): string =>
  `<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="${id}" name="Slika ${id}"/><wp:cNvGraphicFramePr/>`
  + `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Slika ${id}"/><pic:cNvPicPr/></pic:nvPicPr>`
  + `<pic:blipFill><a:blip r:embed="rIdSlika${medij + 1}"/>${rez ? `<a:srcRect${['l', 't', 'r', 'b'].map((k, i) => (rez[i] ? ` ${k}="${Math.round(rez[i] * 100_000)}"` : '')).join('')}/>` : ''}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
  + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
const cm = (x: number): number => Math.round(x * 567);
const pt = (x: number): number => Math.round(x * 20);
const font = (ime: string): string => (ime ? `<w:rFonts w:ascii="${xml(ime)}" w:hAnsi="${xml(ime)}" w:cs="${xml(ime)}"/>` : '');

function run(d: Dio, osnova: { font: string; vel: number }): string {
  if (d.fusnota !== undefined) return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${d.fusnota}"/></w:r>`;
  if (!d.t) return '';
  const p = font(d.font === osnova.font ? '' : d.font) + (d.bold ? '<w:b/>' : '') + (d.italic ? '<w:i/>' : '')
    + (d.vel !== osnova.vel ? `<w:sz w:val="${Math.round(d.vel * 2)}"/>` : '') + (d.indeks ? '<w:vertAlign w:val="superscript"/>' : '');
  return `<w:r>${p ? `<w:rPr>${p}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(d.t)}</w:t></w:r>`;
}

/** Uvlake kako su otisnute: oznaka na svojem mjestu, tekst iza nje na tabulatoru, a nastavak na svojem rubu. */
function uvlakaPopisa({ id, razina, oznaka: o }: Popis): string {
  const tekst = Math.max(0, pt(o.xt));
  const lijevo = o.nastavak.length ? Math.max(0, pt(Math.min(...o.nastavak))) : tekst;
  const prvi = lijevo - Math.max(0, pt(o.x));
  return `<w:numPr><w:ilvl w:val="${razina}"/><w:numId w:val="${id}"/></w:numPr>${Math.abs(lijevo - tekst) > 40 ? `<w:tabs><w:tab w:val="left" w:pos="${tekst}"/></w:tabs>` : ''}`
    + `<w:ind w:left="${lijevo}" ${prvi >= 0 ? `w:hanging="${prvi}"` : `w:firstLine="${-prvi}"`}/>`;
}
const popisXml = (n: NizPopisa): string => `<w:abstractNum w:abstractNumId="${n.id}"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="${n.razina}"><w:start w:val="${n.pocetak}"/><w:numFmt w:val="${n.oblik}"/>`
  + `<w:lvlText w:val="${xml(n.tekst).replace('%', `%${n.razina + 1}`)}"/><w:lvlJc w:val="left"/>${n.bold ? '<w:rPr><w:b/></w:rPr>' : ''}</w:lvl></w:abstractNum>`;

function tablica({ redovi, dijelovi, stupci, spojevi, rubovi, zaglavlje }: Extract<Element, { vrsta: 't' }>, osnova: { font: string; vel: number }): string {
  const n = Math.max(...redovi.map((r) => r.length));
  const ukupno = stupci[stupci.length - 1] - stupci[0];
  const sirine = Array.from({ length: n }, (_v, c) => Math.max(200, Math.round((stupci.length === n + 1 ? (stupci[c + 1] - stupci[c]) / ukupno : 1 / n) * Math.min(9000, pt(ukupno)))));
  const niz = (od: number, koliko: number): number[] => Array.from({ length: koliko }, (_v, i) => od + i);
  const ima = (r: number, c: number, rub: number): boolean => ((rubovi[r]?.[c] ?? 0) & rub) > 0;
  /** Spojena celija u svakom svojem redu nosi rubove cijelog podrucja, kao sto ih pise i Word. */
  const crte = ({ r, c, sirina, visina }: SpojCelija): string => {
    const [retci, polja] = [niz(r, visina), niz(c, sirina)];
    const rub = [
      ['top', polja.every((k) => ima(r, k, RUB.gore) || ima(r - 1, k, RUB.dolje))],
      ['left', retci.every((i) => ima(i, c, RUB.lijevo) || ima(i, c - 1, RUB.desno))],
      ['bottom', polja.every((k) => ima(r + visina - 1, k, RUB.dolje) || ima(r + visina, k, RUB.gore))],
      ['right', retci.every((i) => ima(i, c + sirina - 1, RUB.desno) || ima(i, c + sirina, RUB.lijevo))],
    ].filter(([, x]) => x).map(([ime]) => `<w:${ime} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`).join('');
    return rub && `<w:tcBorders>${rub}</w:tcBorders>`;
  };
  const celija = (r: number, c: number): string => {
    const s = spojevi.find((q) => r >= q.r && r < q.r + q.visina && c >= q.c && c < q.c + q.sirina);
    if (s && c > s.c) return '';
    const w = sirine.slice(c, c + (s?.sirina ?? 1)).reduce((a, x) => a + x, 0);
    return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${s && s.sirina > 1 ? `<w:gridSpan w:val="${s.sirina}"/>` : ''}${s && s.visina > 1 ? `<w:vMerge${r === s.r ? ' w:val="restart"' : ''}/>` : ''}${crte(s ?? { r, c, sirina: 1, visina: 1 })}</w:tcPr>`
      + `<w:p><w:pPr></w:pPr>${(dijelovi[r][c] ?? []).map((d) => run(d, osnova)).join('')}</w:p></w:tc>`;
  };
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>${sirine.map((x) => `<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid>`
    + redovi.map((_r, r) => `<w:tr>${r < zaglavlje ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${sirine.map((_x, c) => celija(r, c)).join('')}</w:tr>`).join('') + '</w:tbl>';
}

const polje = (instr: string, sadrzaj: string): string =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${sadrzaj}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;

export async function sloziDocx(rad: Rad): Promise<Uint8Array> {
  const osnova = { font: '', vel: rad.velicina };
  const [gore, desno, dolje, lijevo] = rad.margine;
  const dio = rad.brojUZaglavlju ? 'header' : 'footer';
  const imaBroj = rad.odsjecci.some((o) => o.oblik);
  const sekt = (o: Odsjecak, prvi: boolean): string => {
    const broj = o.oblik
      ? `<w:${dio}Reference w:type="default" r:id="rIdBroj"/>` : imaBroj ? `<w:${dio}Reference w:type="default" r:id="rIdPrazno"/>` : '';
    const nastavlja = prvi || o.pocetak === null;
    return `<w:sectPr>${broj}<w:pgSz w:w="${pt(rad.format[0])}" w:h="${pt(rad.format[1])}"/>`
      + `<w:pgMar w:top="${cm(gore)}" w:right="${cm(desno)}" w:bottom="${cm(dolje)}" w:left="${cm(lijevo)}" w:header="708" w:footer="708" w:gutter="0"/>`
      + (o.oblik ? `<w:pgNumType w:fmt="${o.oblik}"${nastavlja && o.pocetak === 1 || !nastavlja ? ` w:start="${o.pocetak ?? 1}"` : ''}/>` : '') + '</w:sectPr>';
  };

  let tijelo = '';
  let ods = 0;
  let id = 0;
  // Prijelom odsjecka ide u svojstva zadnjeg odlomka prije nove stranice.
  const zatvoriOdsjecak = (): void => {
    const s = sekt(rad.odsjecci[ods], ods === 0);
    const kraj = tijelo.lastIndexOf('</w:pPr>');
    const zadnjiP = tijelo.lastIndexOf('<w:p>');
    // Odlomak nosi najvise jedan sectPr: odsjecak bez sadrzaja dobiva vlastiti prazan odlomak.
    if (tijelo.endsWith('</w:p>') && kraj > zadnjiP && !tijelo.endsWith('</w:sectPr>', kraj)) tijelo = `${tijelo.slice(0, kraj)}${s}${tijelo.slice(kraj)}`;
    else tijelo += `<w:p><w:pPr>${s}</w:pPr></w:p>`;
    ods++;
  };
  const stavke = rad.elementi.flatMap((e, i) => (e.vrsta === 'p' && e.sadrzaj ? [i] : []));
  // Polje sadrzaja obuhvaca prvi neprekinuti niz stavki (popisi slika su iza drugog naslova).
  const pocetakToc = stavke[0] ?? -1;
  let krajToc = pocetakToc;
  while (stavke.includes(krajToc + 1)) krajToc++;

  rad.elementi.forEach((e, i) => {
    while (ods + 1 < rad.odsjecci.length && e.stranica >= rad.odsjecci[ods + 1].od && tijelo) zatvoriOdsjecak();
    if (e.vrsta === 't') {
      tijelo += tablica(e, osnova);
      return;
    }
    if (e.vrsta === 's') {
      id++;
      const w = Math.max(1, Math.round(e.w * 12700));
      const h = Math.max(1, Math.round(e.h * 12700));
      const crtez = e.medij !== undefined ? `<w:r>${slika(id, w, h, e.medij, e.rez)}</w:r>` : `<w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><mc:Choice Requires="wps">${mjestoSlike(id, w, h)}</mc:Choice></mc:AlternateContent></w:r>`;
      const pret = rad.elementi[i - 1];
      if (e.uRetku && pret?.vrsta === 's' && tijelo.endsWith('</w:p>')) tijelo = `${tijelo.slice(0, -6)}<w:r><w:t xml:space="preserve"> </w:t></w:r>${crtez}</w:p>`;
      else tijelo += `<w:p><w:pPr><w:jc w:val="${e.poravnanje ?? 'center'}"/></w:pPr>${crtez}</w:p>`;
      return;
    }
    const stil = e.naslov ? `Heading${e.naslov}` : e.sadrzaj ? `TOC${e.sadrzaj}` : '';
    const pPr = (stil ? `<w:pStyle w:val="${stil}"/>` : '') + (e.novaStranica ? '<w:pageBreakBefore/>' : '')
      + (e.popis ? uvlakaPopisa(e.popis) : e.visecaUvlaka ? '<w:ind w:left="709" w:hanging="709"/>' : '') + `<w:jc w:val="${e.poravnanje}"/>`;
    let runovi = e.dijelovi.map((d) => run(d, osnova)).join('');
    if (e.sadrzaj && e.stranicaStavke) runovi += `<w:r><w:tab/><w:t>${xml(e.stranicaStavke)}</w:t></w:r>`;
    if (i === pocetakToc && pocetakToc === krajToc) runovi = polje('TOC \\o "1-3"', runovi);
    else if (i === pocetakToc) runovi = polje('TOC \\o "1-3"', runovi).replace(/<w:r><w:fldChar w:fldCharType="end"\/><\/w:r>$/, '');
    else if (i === krajToc && pocetakToc >= 0) runovi += '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
    tijelo += `<w:p><w:pPr>${pPr}</w:pPr>${runovi}</w:p>`;
  });
  tijelo += sekt(rad.odsjecci[ods], ods === 0);

  const naslovi = [1, 2, 3, 4, 5, 6].map((n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="${n - 1}"/></w:pPr></w:style>`).join('');
  const stavkeStila = [1, 2, 3, 4].map((n) => `<w:style w:type="paragraph" w:styleId="TOC${n}"><w:name w:val="toc ${n}"/><w:basedOn w:val="Normal"/></w:style>`).join('');
  const stilovi = `${GLAVA}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr>${font(rad.font)}<w:sz w:val="${Math.round(rad.velicina * 2)}"/></w:rPr></w:rPrDefault></w:docDefaults>`
    + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:line="${Math.round(rad.prored * 240)}" w:lineRule="auto"/></w:pPr></w:style>`
    + `<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr>${rad.proredFusnota ? `<w:spacing w:line="${Math.round(rad.proredFusnota * 240)}" w:lineRule="auto"/>` : ''}</w:pPr></w:style>`
    + `<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/></w:style>${naslovi}${stavkeStila}</w:styles>`;
  const biljeske = `${GLAVA}<w:footnotes ${W}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>`
    + rad.fusnote.map((f) => `<w:footnote w:id="${f.id}"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>${f.dijelovi.map((d) => run(d, osnova)).join('')}</w:p></w:footnote>`).join('') + '</w:footnotes>';
  const oznaka = dio === 'header' ? 'hdr' : 'ftr';
  const rubni = (sadrzaj: string): string => `${GLAVA}<w:${oznaka} ${W}><w:p><w:pPr><w:jc w:val="${rad.polozajBroja}"/></w:pPr>${sadrzaj}</w:p></w:${oznaka}>`;

  const dijelovi: [string, string, string | null, string | null][] = [
    ['word/document.xml', `${GLAVA}<w:document ${W}><w:body>${tijelo}</w:body></w:document>`, `${SEKCIJA}.document.main+xml`, null],
    ['word/styles.xml', stilovi, `${SEKCIJA}.styles+xml`, 'styles'],
    ['docProps/app.xml', `${GLAVA}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Pages>${rad.stranica}</Pages></Properties>`, 'application/vnd.openxmlformats-officedocument.extended-properties+xml', null],
  ];
  if (rad.fusnote.length) dijelovi.push(['word/footnotes.xml', biljeske, `${SEKCIJA}.footnotes+xml`, 'footnotes']);
  const popisi = rad.popisi ?? [];
  if (popisi.length) dijelovi.push(['word/numbering.xml', `${GLAVA}<w:numbering ${W}>${popisi.map(popisXml).join('')}${popisi.map((n) => `<w:num w:numId="${n.id}"><w:abstractNumId w:val="${n.id}"/></w:num>`).join('')}</w:numbering>`, `${SEKCIJA}.numbering+xml`, 'numbering']);
  if (imaBroj) {
    dijelovi.push([`word/${dio}1.xml`, rubni(polje('PAGE', '<w:r><w:t>1</w:t></w:r>')), `${SEKCIJA}.${dio}+xml`, dio]);
    dijelovi.push([`word/${dio}2.xml`, rubni(''), `${SEKCIJA}.${dio}+xml`, dio]);
  }
  const idVeze = (ime: string): string => (/(?:header|footer)1/.test(ime) ? 'rIdBroj' : /(?:header|footer)2/.test(ime) ? 'rIdPrazno' : `rId${ime.replace(/\W/g, '')}`);
  // Slike koje raspored nije upotrijebio (podloga, znak u zaglavlju) ne ulaze u paket.
  const koristeni = [...new Set(rad.elementi.flatMap((e) => (e.vrsta === 's' && e.medij !== undefined ? [e.medij] : [])))].sort((a, b) => a - b);
  const mediji = rad.mediji ?? [];
  const tipovi = `${GLAVA}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...new Set(mediji.map((m) => m.vrsta))].map((v) => `<Default Extension="${v}" ContentType="image/${v}"/>`).join('')}${dijelovi.map(([ime, , tip]) => `<Override PartName="/${ime}" ContentType="${tip}"/>`).join('')}</Types>`;
  const veze = (popis: string): string => `${GLAVA}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${popis}</Relationships>`;
  const kodiraj = new TextEncoder();
  const imeMedija = (i: number): string => `media/slika${i + 1}.${mediji[i].vrsta}`;
  return writeZip([
    ['[Content_Types].xml', tipovi],
    ['_rels/.rels', veze(`<Relationship Id="rId1" Type="${ODNOS}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="${ODNOS}/extended-properties" Target="docProps/app.xml"/>`)],
    ['word/_rels/document.xml.rels', veze(dijelovi.flatMap(([ime, , , vrsta]) => (vrsta ? [`<Relationship Id="${idVeze(ime)}" Type="${ODNOS}/${vrsta}" Target="${ime.replace('word/', '')}"/>`] : [])).concat(koristeni.map((i) => `<Relationship Id="rIdSlika${i + 1}" Type="${ODNOS}/image" Target="${imeMedija(i)}"/>`)).join(''))],
    ...dijelovi.map(([ime, sadrzaj]) => [ime, sadrzaj]),
  ].map(([name, sadrzaj]) => ({ name, data: kodiraj.encode(sadrzaj) })).concat(koristeni.map((i) => ({ name: `word/${imeMedija(i)}`, data: mediji[i].bajtovi as Uint8Array<ArrayBuffer> }))));
}
