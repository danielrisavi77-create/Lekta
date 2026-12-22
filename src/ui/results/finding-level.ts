import type { VisualFindingModel } from './visual-result-model';

/**
 * RAZINA NALAZA: JEDAN IZVOR za sazetak, red cekanja, karticu Z8 i karticu Z34.
 *
 * Do sada je svaka od njih imala vlastito preslikavanje, pa je djelomicno provjeren profil u sazetku
 * pisao "3 traze tvoju provjeru", a kartice istih nalaza "Treba doraditi" i "KRITICNO". "Blokira" je
 * tvrdnja o fakultetovom pravilu: bez verificiranog izvora pogreska se spusta na provjeru.
 */
export type RazinaTon = 'blok' | 'dorada' | 'provjera';

export interface RazinaNalaza {
  readonly ton: RazinaTon;
  /** Puni natpis kartice Z34. */
  readonly natpis: string;
  /** Kratka oznaka u redu cekanja. */
  readonly oznaka: string;
  /** Oznaka na kartici Z8. */
  readonly kratko: string;
}

const BLOK: RazinaNalaza = { ton: 'blok', natpis: 'Blokira predaju', oznaka: 'KRITIČNO', kratko: 'Kritično' };
const PRIJE_PREDAJE: RazinaNalaza = { ton: 'provjera', natpis: 'Provjeri prije predaje', oznaka: 'PROVJERI', kratko: 'Provjeri prije predaje' };
const DORADA: RazinaNalaza = { ton: 'dorada', natpis: 'Treba doraditi', oznaka: 'VAŽNO', kratko: 'Važno' };
const PROVJERA: RazinaNalaza = { ton: 'provjera', natpis: 'Provjeri sam', oznaka: 'PROVJERI', kratko: 'Informativno' };

export function razinaNalaza(severity: VisualFindingModel['severity'], autoritativno: boolean): RazinaNalaza {
  if (severity === 'error') return autoritativno ? BLOK : PRIJE_PREDAJE;
  return severity === 'warning' ? DORADA : PROVJERA;
}
