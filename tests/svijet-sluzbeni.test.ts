import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error alat je obican .mjs bez tipova
import { izAkokvo, izAkvo, izNakvisa, izVodica, kljuc, neprocitano, popis, uskladi } from '../discovery/svijet/sluzbeni.mjs';

type Zapis = { ustanova: string; naziv: string; web: string | null; dozvola: boolean };
const zapis = (ustanova: string, naziv: string, web: string | null = null, dozvola = true): Zapis => ({ ustanova, naziv, web, dozvola });
const nas = (naziv: string, ...sastavnice: [string, string, string][]) => ({ naziv, sastavnice: sastavnice.map(([id, n, web]) => ({ id, naziv: n, web })) });

const VODIC = `САДРЖАЈ
ПРОБНИ ФАКУЛТЕТ ........ 3
ДРУГИ ФАКУЛТЕТ ........ 4
УСТАНОВЕ СА ОДУЗЕТИМ ДОЗВОЛАМА .... 9
УНИВЕРЗИТЕТИ И ФАКУЛТЕТИ ЧИЈИ ЈЕ ОСНИВАЧ РЕПУБЛИКА

УНИВЕРЗИТЕТ У ПРОБИ

Пробни факултет
стари назив:
Некадашњи факултет
Адреса: Улица 1
WWW: www.proba.example

УСТАНОВЕ СА ОДУЗЕТИМ ДОЗВОЛАМА

Угашена школа
Адреса: Улица 2
WWW: www.ugasena.example
`;

describe('popis fakulteta iz sluzbenog registra', () => {
  it('vodic cita s adresom, bez starog naziva, a ugasenu ustanovu oznaci', () => {
    const z = izVodica(VODIC) as Zapis[];
    expect(z).toEqual([zapis('УНИВЕРЗИТЕТ У ПРОБИ', 'Пробни факултет', 'https://www.proba.example'), zapis('Угашена школа', 'Угашена школа', 'https://www.ugasena.example', false)]);
  });

  it('jedinica iz sadrzaja vodica koja nije procitana javlja se poimence', () => {
    expect(neprocitano(VODIC, izVodica(VODIC))).toEqual(['ДРУГИ ФАКУЛТЕТ']);
    expect(neprocitano(VODIC.replace(/ДРУГИ.*\n/, ''), izVodica(VODIC))).toEqual([]);
  });

  it('cita tablice triju ostalih registara', () => {
    expect(izAkokvo('<h2>УСТАНОВЕ ВИСОКОГ ОБРАЗОВАЊА</h2><h3>Универзитет Проба - УП</h3><td>Правни факултет</td><td>01.02.2024.</td><h3>Самостални факултети</h3><td>Факултет за пробу</td><td>03.04.2024.</td>'))
      .toEqual([zapis('Универзитет Проба', 'Правни факултет'), zapis('Факултет за пробу', 'Факултет за пробу')]);
    expect(izNakvisa([{ _id: '1', naziv: 'Univerza Proba' }, { _id: '2', naziv: 'Fakulteta', univerza: '1' }, { _id: '3', naziv: 'Zaprta šola', veljavnost: false }]).map((z: Zapis) => [z.ustanova, z.dozvola]))
      .toEqual([['Univerza Proba', true], ['Univerza Proba', true], ['Zaprta šola', false]]);
    expect(izAkvo(' 1   Универзитет Проба     Скопје\n заглавие\n').map((z: Zapis) => z.naziv)).toEqual(['Универзитет Проба']);
  });

  it('isti naziv prepoznaje u oba pisma, a isti naziv na drugom sveucilistu ne spaja', () => {
    expect(kljuc('Правни факултет')).toBe(kljuc('Pravni fakultet'));
    const r = uskladi([zapis('Универзитет А', 'Правни факултет')], [nas('Univerzitet B', ['rs-b', 'Pravni fakultet', 'https://b.example/'])]);
    expect(r.nedostaje).toHaveLength(1);
    expect(r.izvanRegistra.map((s: { id: string }) => s.id)).toEqual(['rs-b']);
  });

  it('cuva postojece oznake, a jedinicu bez stranice ne presuti', () => {
    const p = popis('rs', [zapis('Универзитет А', 'Правни факултет', 'https://prav.a.example'), zapis('Универзитет А', 'Нови факултет'), zapis('Угашена', 'Угашена', 'https://u.example', false)],
      [nas('Univerzitet A', ['rs-a-prav', 'Pravni fakultet', 'https://prav.a.example/'])]);
    expect(p.ustanove).toHaveLength(1);
    expect(p.ustanove[0].sastavnice.map((s: { id: string }) => s.id)).toEqual(['rs-a-prav']);
    expect(p.ustanove[0].bezStranice).toEqual(['Нови факултет']);
  });

  it('privatna ustanova izvan registra ulazi samo uz obrazlozenu odluku i nosi oznaku', () => {
    const ustanove = [nas('Privatno učilište', ['rs-priv-sve', 'Privatno učilište', 'https://priv.example/'])];
    const bez = popis('rs', [zapis('Друга', 'Друга', 'https://d.example')], ustanove);
    expect(bez.odbaceno.map((s: { id: string }) => s.id)).toEqual(['rs-priv-sve']);
    const uz = popis('rs', [zapis('Друга', 'Друга', 'https://d.example')], ustanove, { izvan: { 'rs-priv-sve': 'vlastita stranica' } });
    expect(uz.ustanove.find((u: { izvanRegistra?: boolean }) => u.izvanRegistra)?.naziv).toBe('Privatno učilište');
  });

  it('nijedna spremljena drzava nema dvije iste oznake ni dvije jedinice bez adrese', () => {
    for (const k of ['rs', 'me', 'si', 'mk']) {
      const j = (JSON.parse(readFileSync(`discovery/svijet/ustanove/${k}.json`, 'utf8')) as { ustanove: { sastavnice: { id: string; web: string }[] }[] }).ustanove.flatMap((u) => u.sastavnice);
      expect(new Set(j.map((s) => s.id)).size, k).toBe(j.length);
      expect(j.every((s) => /^https?:\/\//.test(s.web)), k).toBe(true);
    }
  });
});
