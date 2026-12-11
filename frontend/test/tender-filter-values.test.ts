import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  expandStates, formatFilterValue, formatMaskedValue, isInverted, normalizeMunicipalityQuery,
  parseMaskedValue, parseUrlValue, regions,
} from '../src/app/tenders/tender-filter-values.ts';

test('expands multiple regions and combines them with individual states without duplicates', () => {
  assert.deepEqual(expandStates(['DF', 'SP'], ['S', 'SE']), ['DF', 'ES', 'MG', 'PR', 'RJ', 'RS', 'SC', 'SP']);
  assert.equal(expandStates([], regions.map(region => region.code)).length, 27);
});

test('masks typed digits and pasted currency and preserves the precision of the bounds', () => {
  assert.equal(formatMaskedValue(parseMaskedValue('1')!), '0,01');
  assert.equal(formatMaskedValue(parseMaskedValue('123456')!), '1.234,56');
  assert.equal(parseMaskedValue(' R$ 125.300,50 '), '125300.5');
  assert.equal(parseMaskedValue('0,00'), '0');
  assert.equal(parseMaskedValue(''), '');
  assert.equal(parseMaskedValue('-1'), null);
  assert.equal(parseMaskedValue('1a0'), null);
  assert.equal(parseMaskedValue('9999999999999999'), '99999999999999.99');
  assert.equal(parseMaskedValue('10000000000000000'), null);
  assert.equal(parseUrlValue('125300.50'), '125300.5');
  assert.equal(parseUrlValue('1e3'), '');
  assert.equal(isInverted('99999999999999.99', '99999999999999.98'), true);
  assert.equal(isInverted('10', '10.00'), false);
  assert.equal(isInverted('10', ''), false);
  assert.equal(formatFilterValue('125300.5'), 'R$ 125.300,50');
});

test('the local catalog has unique IBGE codes and includes municipalities across all states', () => {
  const catalog: [string, string, string][] = JSON.parse(
    readFileSync(new URL('../public/municipios-ibge.json', import.meta.url), 'utf8'),
  );
  assert.ok(catalog.length > 5500);
  assert.equal(new Set(catalog.map(([code]) => code)).size, catalog.length);
  assert.ok(catalog.every(([code, name]) => /^\d{7}$/.test(code) && name.length > 0));
  assert.deepEqual([...new Set(catalog.map(([, , uf]) => uf))].sort(), expandStates([], regions.map(region => region.code)));
  assert.deepEqual(catalog.find(([code]) => code === '5101837'), ['5101837', 'Boa Esperança do Norte', 'MT']);
  assert.equal(normalizeMunicipalityQuery('  São PAULO  '), 'sao paulo');
});
