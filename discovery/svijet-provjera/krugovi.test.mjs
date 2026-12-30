import assert from 'node:assert/strict';
import { test } from 'vitest';
import { odaberiMjerila, izmjeri, lazni, nalazi, promjene } from './krugovi.mjs';

const sjeme = [{ drzava: 'HR', id: 'a', url: 'https://a.hr' }];
const podaci = { sjeme, webovi: [{ ...sjeme[0], stanje: 'u redu' }], stranice: [], upute: [] };
const upute = ['1', '2'].map((ime) => ({ url: 'https://a.hr/' + ime, oblikovanje: true, drzava: 'HR' }));
const mjerilo = { zemlja: 'HR', fakulteti: [{ id: 'a', ishod: 'nadjeno', upute }] };

test('isti zbroj ne skriva gubitak druge upute', () => {
  const krug = (nalaz) => izmjeri(mjerilo, { ...podaci, upute: [nalaz] });
  const { dobiveno, izgubljeno } = promjene(krug(upute[0]), krug(upute[1]));
  assert.deepEqual(dobiveno.map((x) => x.url), ['https://a.hr/2']);
  assert.deepEqual(izgubljeno.map((x) => x.url), ['https://a.hr/1']);
});

test('prazan ili nepotpun obilazak i pogresna drzava ne daju rezultat', () => {
  assert.throws(() => izmjeri(mjerilo, { ...podaci, sjeme: [] }), /nedostaje/);
  assert.throws(() => izmjeri(mjerilo, { ...podaci, webovi: [] }), /nedostaje/);
  assert.throws(() => izmjeri(mjerilo, { ...podaci, upute: [{ drzava: 'SI' }] }), /drzava/);
  assert.equal(izmjeri(mjerilo, podaci).po.nadjeno, 0);
});

test('ponovljeni lazni nalaz broji se jednom, neslaganje i neprovjereni se izostavljaju', () => {
  const ocjene = [{ sha: 'a', tocno: false }, { sha: 'b', tocno: false }, { sha: 'b', tocno: true },
    { sha: 'c', tocno: null }, { tocno: false }];
  assert.equal(lazni(ocjene, ocjene), 1);
  assert.equal(lazni([{ sha: 'a' }, { sha: 'a' }], ocjene), 1);
  assert.equal(lazni([{ sha: 'd' }], ocjene), 0);
});

test('samo pozitivna ocjena istog sadrzaja pretvara sken u pogodak', () => {
  const sken = { presuda: 'sken', sha: 'abc' };
  const sve = [sken, { presuda: 'vanjsko' }, { presuda: 'mozda' }, { presuda: 'upute' }];
  assert.deepEqual(nalazi(sve, [{ sha256: 'abc1', presuda: 'ne' }, { sha256: 'abd1', presuda: 'upute' }]), sve.slice(2));
  assert.deepEqual(nalazi([sken], [{ sha256: 'abc1', presuda: 'mozda' }]), [sken]);
});

test('izbor zemalja ne preskace zemlju kojoj nedostaje mjerilo', () => {
  assert.deepEqual(odaberiMjerila([mjerilo], 'hr'), [mjerilo]);
  assert.throws(() => odaberiMjerila([mjerilo], 'HR,AT'), /mjerilo/);
  assert.throws(() => odaberiMjerila([mjerilo]), /mjerilo/);
});
