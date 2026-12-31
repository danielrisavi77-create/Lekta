import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';

type Pravilo = (p: { izlaz: string; ulaz: string; korijen: string }) => string | null;

/** Popis problema garda izlaza skupnog testiranja nad stvarnim direktorijima u `dir`; prazan je cisto. */
export function problemiIzlaza(razlog: Pravilo, dir: string): string[] {
  const korijen = join(dir, 'repo');
  const ulaz = join(dir, 'ulaz');
  for (const d of [korijen, ulaz, join(dir, 'drugi-klon', '.git'), join(dir, 'repo-izlaz')]) mkdirSync(d, { recursive: true });
  symlinkSync(korijen, join(dir, 'veza'), 'junction');
  const scenariji: Array<[string, string, string | null]> = [
    ['korijen repozitorija', korijen, 'u-repozitoriju'],
    ['novi direktorij u repozitoriju', join(korijen, 'a', 'b'), 'u-repozitoriju'],
    ['simbolicka veza u repozitorij', join(dir, 'veza', 'a'), 'u-repozitoriju'],
    ['drugi git klon', join(dir, 'drugi-klon', 'izlaz'), 'u-git-stablu'],
    ['unutar ulaza', join(ulaz, 'izlaz'), 'preklapa-ulaz'],
    ['iznad ulaza', dir, 'preklapa-ulaz'],
    ['susjed sa slicnim imenom', join(dir, 'repo-izlaz'), null],
    ['novi direktorij izvan', join(dir, 'novi', 'izlaz'), null],
  ];
  return scenariji.flatMap(([ime, izlaz, ocekivano]) => {
    const dobiveno = razlog({ izlaz, ulaz, korijen });
    return dobiveno === ocekivano ? [] : [`${ime}: ${dobiveno}`];
  });
}
