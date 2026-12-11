import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  expandStates, formatFilterValue, isInverted, normalizeMunicipalityQuery, parseUrlValue, parseValueInput, regions,
} from '../src/app/tenders/tender-filter-values.ts';

test('expands multiple regions and combines them with individual states without duplicates', () => {
  assert.deepEqual(expandStates(['DF', 'SP'], ['S', 'SE']), ['DF', 'ES', 'MG', 'PR', 'RJ', 'RS', 'SC', 'SP']);
  assert.equal(expandStates([], regions.map(region => region.code)).length, 27);
});

test('parses Brazilian currency and preserves cent precision in bounds and labels', () => {
  assert.equal(parseValueInput(' 125.300,50 '), '125300.5');
  assert.equal(parseValueInput('123.50'), '123.5');
  assert.equal(parseValueInput('1.000'), '1000');
  assert.equal(parseValueInput('0,00'), '0');
  assert.equal(parseValueInput(''), '');
  assert.equal(parseValueInput('-1'), null);
  assert.equal(parseValueInput('10,123'), null);
  assert.equal(parseValueInput('1.000.000.000.000.000'), null);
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
