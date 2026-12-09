import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Item, Work } from '../src/app/participations/participation-api.ts';
import { draftIssue } from '../src/app/participations/participation-draft.ts';

const work: Work = {
  stage: 'PREPARING', decision: null, decisionReason: null, notes: null, sentAt: null, protocol: null,
  sessionAt: null, sessionDone: false, closeReason: null, items: [], tasks: [], events: [],
};
const sentAt = '2026-12-09T14:00:00Z';
const sentItem: Item = { id: 'item', label: 'Lote 1', pncpNumber: null, submitted: true, outcome: null };

test('aguarda data e itens enviados antes de salvar a proposta', () => {
  assert.equal(draftIssue(work), null);
  assert.equal(draftIssue({ ...work, stage: 'SUBMITTED' })?.section, 'participation-fields');
  assert.equal(draftIssue({ ...work, stage: 'SUBMITTED', sentAt })?.section, 'participation-items');
  assert.equal(draftIssue({ ...work, items: [sentItem] })?.section, 'participation-fields');
  assert.equal(draftIssue({ ...work, stage: 'SUBMITTED', sentAt, items: [sentItem] }), null);
});

test('aguarda motivo ou desfechos antes de salvar o encerramento', () => {
  assert.equal(draftIssue({ ...work, stage: 'CLOSED' })?.section, 'participation-fields');
  assert.equal(draftIssue({ ...work, stage: 'CLOSED', closeReason: 'Sem interesse' }), null);
  assert.equal(draftIssue({ ...work, stage: 'CLOSED', sentAt, items: [sentItem] })?.section, 'participation-items');
  assert.equal(draftIssue({ ...work, stage: 'CLOSED', sentAt, items: [{ ...sentItem, outcome: 'WON' }] }), null);
});

test('aguarda os títulos e links válidos durante a edição dos registros', () => {
  const event = { id: 'evento', type: 'REQUEST', title: '', dueAt: null, resolved: false, note: null, link: null } as const;
  assert.equal(draftIssue({ ...work, events: [event] })?.section, 'participation-events');
  assert.equal(draftIssue({ ...work, events: [{ ...event, title: 'Convocação', link: 'https://' }] })?.section, 'participation-events');
  assert.equal(draftIssue({ ...work, events: [{ ...event, title: 'Convocação', link: 'https://example.com' }] }), null);
});
