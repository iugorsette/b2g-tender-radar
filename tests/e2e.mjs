import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const frontend = 'http://frontend';
const api = frontend + '/api/v1';
const rabbit = 'http://rabbitmq:15672/api/exchanges/%2F';
const rabbitAuth = 'Basic ' + Buffer.from('radar:radar-local').toString('base64');

async function request(url, { method = 'GET', body, headers = {}, status = 200 } = {}) {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  assert.equal(response.status, status, `${method} ${url}: ${text}`);
  return text && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : text;
}

async function until(description, check, timeout = 20_000) {
  const end = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(250);
  } while (Date.now() < end);
  assert.fail(`Tempo limite: ${description}`);
}

function trigger(stage) {
  return request(`${api}/ingestion/trigger?stage=${stage}`, { method: 'POST', status: 202 });
}

async function publish(exchange, key, eventId, correlationId, payload) {
  const result = await request(`${rabbit}/${exchange}/publish`, {
    method: 'POST',
    headers: { Authorization: rabbitAuth },
    body: {
      properties: { message_id: eventId, correlation_id: correlationId, delivery_mode: 2, content_type: 'application/json' },
      routing_key: key,
      payload: JSON.stringify(payload),
      payload_encoding: 'string',
    },
  });
  assert.equal(result.routed, true, `RabbitMQ não roteou ${eventId}`);
}

async function waitForFailure(eventId) {
  return until('mensagem chegar à DLQ', async () => {
    const items = await request(api + '/ops/dlq');
    return items.find(item => item.eventId === eventId);
  });
}

async function replay() {
  const result = await request(api + '/ops/dlq/reprocess', { method: 'POST' });
  assert.equal(result.reprocessed, 1);
}

async function readAlert(stream, profileId) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) assert.fail('A conexão SSE encerrou antes do alerta.');
      text += value.replaceAll('\r', '');
      let end;
      while ((end = text.indexOf('\n\n')) >= 0) {
        const lines = text.slice(0, end).split('\n');
        text = text.slice(end + 2);
        const event = lines.find(line => line.startsWith('event:'))?.slice(6).trim();
        const content = lines.find(line => line.startsWith('data:'))?.slice(5).trim();
        if (event === 'tender-alert' && content) {
          const alert = JSON.parse(content);
          if (alert.profileId === profileId) {
            assert.equal(lines.find(line => line.startsWith('id:'))?.slice(3).trim(), alert.id);
            return alert;
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

async function checkWorkflow() {
  await until('API iniciar em modo simulado e com banco vazio', async () => {
    try {
      const list = await request(api + '/tenders');
      return list.source === 'MOCK' && list.totalItems === 0;
    } catch {
      return false;
    }
  }, 45_000);

  assert.match(await request(frontend + '/tenders'), /<title>Radar de Editais<\/title>/);
  assert.equal((await trigger('ORIGINAL')).published, 12);
  const original = await until('persistência dos editais da primeira coleta', async () => {
    const list = await request(api + '/tenders?q=notebooks&uf=SP');
    return list.items[0];
  });
  assert.equal(original.revision, 1);
  assert.equal(original.status, 'PUBLISHED');
  await until('gravação do lote original', async () =>
    (await request(api + '/tenders')).totalItems === 12);

  const recent = await request(api + '/tenders');
  const oldest = await request(api + '/tenders?sort=oldest');
  const updateTimes = page => page.items.map(item => item.updatedAt);
  assert.deepEqual(updateTimes(recent), updateTimes(oldest).toReversed());
  assert.notEqual(recent.items[0].id, oldest.items[0].id);
  await request(api + '/tenders?sort=invalid', { status: 400 });

  const profile = await request(api + '/profiles', {
    method: 'POST',
    status: 201,
    body: { name: 'Teste de notebooks', active: true, keywords: ['notebooks'], ufs: ['SP'], minValue: 400000, maxValue: 600000 },
  });

  const disconnect = new AbortController();
  try {
    const response = await fetch(api + '/alerts/stream', {
      signal: AbortSignal.any([disconnect.signal, AbortSignal.timeout(30_000)]),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/event-stream/);

    assert.equal((await trigger('AMENDED')).published, 12);
    const alert = await readAlert(response.body, profile.id);
    assert.equal(alert.status, 'AMENDED');
    assert.equal(alert.tenderId, original.id);
    assert.equal(alert.revision, 2);
    assert.equal(alert.source, 'MOCK');

    const detail = await request(api + '/tenders/' + original.id);
    assert.deepEqual(detail.versions.map(version => version.status), ['AMENDED', 'PUBLISHED']);
    assert.deepEqual(detail.versions.map(version => version.snapshot.estimatedValue), [520000, 480000]);
    assert.ok((await request(api + '/alerts')).some(item => item.id === alert.id));
  } finally {
    disconnect.abort();
  }

  console.log('OK: coleta, versionamento no Postgres e alerta SSE pelo Nginx.');
}

async function checkDlq() {
  const recoveryId = randomUUID();
  const recoveryCorrelation = randomUUID();
  const processNumber = 'E2E-' + randomUUID().toUpperCase();
  const tender = {
    ibgeCode: '3550308', processNumber, modality: 'PREGÃO ELETRÔNICO',
    title: 'Edital para teste de recuperação', description: 'Fixture isolada de reprocessamento.',
    uf: 'SP', estimatedValue: null, sourceUrl: null, source: 'MOCK',
  };
  const hashFields = [
    tender.ibgeCode, tender.processNumber, tender.modality, tender.title,
    tender.description, tender.uf, tender.estimatedValue, tender.sourceUrl,
  ];
  const contentHash = createHash('sha256').update(JSON.stringify(hashFields)).digest('hex');
  await publish('radar.tenders.dead', 'radar.tenders.raw.dlq', recoveryId, recoveryCorrelation, {
    eventId: recoveryId, correlationId: recoveryCorrelation, contentHash, observedAt: new Date().toISOString(), tender,
  });
  assert.equal((await waitForFailure(recoveryId)).correlationId, recoveryCorrelation);
  await replay();
  await until('edital recuperado da DLQ no PostgreSQL', async () => {
    const list = await request(`${api}/tenders?q=${encodeURIComponent(processNumber)}`);
    return list.items.some(item => item.snapshot.processNumber === processNumber && item.revision === 1);
  });
  assert.deepEqual(await request(api + '/ops/dlq'), []);

  const invalidId = randomUUID();
  const invalidCorrelation = randomUUID();
  await publish('radar.tenders', 'tender.raw.published', invalidId, invalidCorrelation, { incomplete: true });
  const rejected = await waitForFailure(invalidId);
  assert.equal(rejected.reason, 'rejected');
  assert.equal(rejected.correlationId, invalidCorrelation);
  await replay();
  const rejectedAgain = await waitForFailure(invalidId);
  assert.equal(rejectedAgain.reason, 'rejected');
  assert.equal(rejectedAgain.correlationId, invalidCorrelation);

  console.log('OK: recuperação de evento válido e retorno à DLQ quando a falha persiste.');
}

try {
  await checkWorkflow();
  await checkDlq();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
