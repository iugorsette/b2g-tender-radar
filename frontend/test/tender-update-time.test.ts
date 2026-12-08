import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatUpdatedAgo } from '../src/app/tenders/tender-update-time.ts';

const now = Date.parse('2026-12-08T16:38:00Z');

test('informa quanto tempo passou desde a atualização', () => {
  assert.equal(formatUpdatedAgo('2026-12-08T16:37:01Z', now), 'agora');
  assert.equal(formatUpdatedAgo('2026-12-08T16:37:00Z', now), 'há 1 minuto');
  assert.equal(formatUpdatedAgo('2026-12-08T13:36:00-03:00', now), 'há 2 minutos');
  assert.equal(formatUpdatedAgo('2026-12-08T15:38:01Z', now), 'há 59 minutos');
  assert.equal(formatUpdatedAgo('2026-12-08T15:38:00Z', now), 'há 1 hora');
  assert.equal(formatUpdatedAgo('2026-12-07T16:38:00Z', now), 'há 1 dia');
});

test('trata horários à frente do relógio e datas inválidas', () => {
  assert.equal(formatUpdatedAgo('2026-12-08T16:38:10Z', now), 'agora');
  assert.equal(formatUpdatedAgo('2026-12-08T16:40:00Z', now), 'em 2 minutos');
  assert.equal(formatUpdatedAgo('', now), '');
});
