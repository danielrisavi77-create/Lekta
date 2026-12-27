// npx vitest run discovery/svijet-provjera
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { signali } from './dohvat.mjs';
import { zapis } from './pregledano.mjs';
import { uzorak } from './uzorak.mjs';
import { domena, usporedi } from './usporedi.mjs';

const u = (ime) => ({ url: `https://${ime}`, oblikovanje: true });
const mjerilo = [{
  zemlja: 'XX',
  fakulteti: [
    { id: 'a', web: 'https://fa.uni.hr/', ishod: 'nadjeno', upute: [u('fa.uni.hr/1.pdf'), u('fa.uni.hr/2.pdf'), u('fa.uni.hr/3.pdf'), u('fa.uni.hr/4.pdf'), { ...u('fa.uni.hr/5.pdf'), sha: 'abc' }] },
    { id: 'b', web: 'https://b.hr/', ishod: 'nadjeno', upute: [u('b.hr/1.pdf')] },
    { id: 'c', web: 'https://c.hr/', ishod: 'nadjeno', upute: [u('c.hr/1.pdf'), { url: 'https://c.hr/postupak.pdf', oblikovanje: false }] },
  ],
}];
const podaci = {
  upute: [{ url: 'https://www.fa.uni.hr/1.pdf', sha: 'x' }, { url: 'https://fa.uni.hr/drugdje.pdf', sha: 'abc' }],
  stranice: [{ url: 'https://fa.uni.hr/2.pdf', sha: 'y', veze: [{ url: 'https://fa.uni.hr/3.pdf' }] }],
  webovi: [{ id: 'r1', stanje: 'u redu' }, { id: 'r2', stanje: 'isteklo vrijeme' }],
  sjeme: [{ id: 'r1', url: 'https://uni.hr/' }, { id: 'r2', url: 'https://www.b.hr/' }],
};

test('svaki propust dobiva svoj razlog, a postupovnik ne ulazi u mjeru', () => {
  const [r] = usporedi(mjerilo, podaci);
  assert.deepEqual(r.redovi.map((x) => x.razlog), ['nadjeno', 'krivo presudjeno', 'vidjeno, nije procitano', 'poveznica nije vidjena', 'nadjeno', 'web nedostupan', 'fakultet nije u popisu']);
  assert.equal(r.fakultetaPogodjeno, 1);
});

test('bez nalaza nista nije nadjeno', () => {
  const [r] = usporedi(mjerilo, { ...podaci, upute: [] });
  assert.equal(r.po.nadjeno, 0);
});

test('bez stranice.jsonl razlog se ne izmislja', () => {
  const [r] = usporedi(mjerilo, { ...podaci, stranice: [] });
  assert.deepEqual(r.redovi.slice(1, 4).map((x) => x.razlog), ['nije poznato', 'nije poznato', 'nije poznato']);
});

test('domena i ponovljiv uzorak', () => {
  assert.equal(domena('https://www.etf.bg.ac.rs/x'), 'bg.ac.rs');
  const sve = ['a', 'b', 'c', 'd'];
  assert.deepEqual(uzorak(sve, (x) => x, 2), uzorak([...sve].reverse(), (x) => x, 2));
});

test('signali oblikovanja', () => {
  assert.deepEqual(signali('Font Times New Roman, prored 1,5'), ['font', 'prored']);
  assert.deepEqual(signali('Raspored ispita'), []);
});

test('pregledano.jsonl razlikuje krivu presudu, sken i neprocitano', () => {
  const z = (url, presuda) => ({ url: `https://fa.uni.hr/${url}`, presuda });
  const [r] = usporedi(mjerilo, { ...podaci, stranice: [], pregledano: [z('2.pdf', 'ne'), z('3.pdf', 'sken')] });
  assert.deepEqual(r.redovi.slice(1, 4).map((x) => x.razlog), ['krivo presudjeno', 'sken, nije ocitan', 'nije procitano']);
});

test('odbijena stranica ostaje bez adrese, a propust se i dalje prepozna', () => {
  const pregledano = [['2.pdf', 'ne'], ['3.pdf', 'sken']].map(([ime, presuda]) => zapis({ ustanova: 'r1', url: `https://www.fa.uni.hr/${ime}`, vrsta: 'dokument', presuda, naziv: 'Ime Prezime' }));
  assert.ok(!JSON.stringify(pregledano[0]).includes('2.pdf') && !JSON.stringify(pregledano).includes('Prezime'));
  assert.equal(pregledano[1].url, 'https://www.fa.uni.hr/3.pdf');
  const [r] = usporedi(mjerilo, { ...podaci, stranice: [], pregledano });
  assert.deepEqual(r.redovi.slice(1, 3).map((x) => x.razlog), ['krivo presudjeno', 'sken, nije ocitan']);
});

test('isti dokument na drugoj adresi istog weba je nadjen, a kratko ime ili drugi web nije dokaz', () => {
  const nalaz = (...url) => ({ ...podaci, upute: url.map((x) => ({ url: x, sha: x })) });
  const ishod = (trazeno, nadjeno) => usporedi([{ zemlja: 'XX', fakulteti: [{ id: 'a', web: 'https://fa.uni.hr/', ishod: 'nadjeno', upute: [u(trazeno)] }] }], nalaz(nadjeno))[0].po.nadjeno;
  assert.equal(ishod('fa.uni.hr/stari/Pravila_izrade_rada.pdf', 'https://fa.uni.hr/novi/Pravila_izrade_rada.pdf'), 1);
  assert.equal(ishod('fa.uni.hr/stari/Upute.pdf', 'https://fa.uni.hr/novi/Upute.pdf'), 0);
  assert.equal(ishod('fa.uni.hr/stari/Pravila_izrade_rada.pdf', 'https://fb.uni.hr/novi/Pravila_izrade_rada.pdf'), 0);
});

test('pocetna pozitivna presuda koju zavrsni filtar izostavi nije pogodak', () => {
  const [prva, druga, treca] = mjerilo[0].fakulteti[0].upute;
  const pregledano = [{ ...prva, presuda: 'upute' }, { ...druga, presuda: 'mozda' }, { ...treca, presuda: 'upute' }];
  const [r] = usporedi(mjerilo, { ...podaci, stranice: [], pregledano });
  assert.deepEqual(r.redovi.slice(0, 3).map((x) => x.razlog), ['nadjeno', 'izostavljeno iz nalaza', 'izostavljeno iz nalaza']);
  assert.equal(r.po.nadjeno, 2); // prva po adresi, peta po otisku sadrzaja
  assert.equal(r.po['izostavljeno iz nalaza'], 2);
  const [bezNalaza] = usporedi(mjerilo, { ...podaci, upute: [], stranice: pregledano });
  assert.equal(bezNalaza.po.nadjeno, 0);
  assert.equal(bezNalaza.po['izostavljeno iz nalaza'], 3);
  assert.equal(bezNalaza.fakultetaPogodjeno, 0);
});
