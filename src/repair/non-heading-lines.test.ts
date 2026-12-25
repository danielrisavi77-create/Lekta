import { expect, it } from 'vitest';
import { isMeasurementLine } from './non-heading-lines';

it('redak zapisnika s IP adresom nije naslov, a poglavlje s cetiri razine jest', () => {
  expect(['127.0.0.1 - lmodric [13/May/2020:16:36:46 +0200] "GET /projekt"', '192.168.1.12:8080 odgovor', '10.0.0.7'].map(isMeasurementLine)).toEqual([true, true, true]);
  expect(['2.3.1.2 Analiza zapisa', '1.1.1.1. Performanse', '4.10.2.1 Sigurnost'].map(isMeasurementLine)).toEqual([false, false, false]);
});
