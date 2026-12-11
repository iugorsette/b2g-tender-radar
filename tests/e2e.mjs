import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const frontend = 'http://frontend';
const api = frontend + '/api/v1';
const rabbit = 'http://rabbitmq:15672/api';
const rabbitAuth = 'Basic ' + Buffer.from('radar:radar-local').toString('base64');
const operator = new Map();

function sessionHeaders(cookies, csrf) {
  if (!cookies.size) return {};
  const headers = { Cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; ') };
  if (csrf && cookies.has('XSRF-TOKEN')) headers['X-XSRF-TOKEN'] = cookies.get('XSRF-TOKEN');
  return headers;
}

function saveCookies(response, cookies) {
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(';', 1)[0];
    const separator = pair.indexOf('=');
    const key = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    if (value) cookies.set(key, value);
    else cookies.delete(key);
  }
}

async function request(url, { method = 'GET', body, headers = {}, status = 200, session = operator, csrf = true } = {}) {
  const sessionRequest = url.startsWith(frontend + '/');
  const response = await fetch(url, {
    method,
    headers: {
      ...(sessionRequest ? sessionHeaders(session, csrf && method !== 'GET') : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  if (sessionRequest) saveCookies(response, session);
  const text = await response.text();
  assert.equal(response.status, status, `${method} ${url}: ${text}`);
  return text && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : text;
}

async function login(cookies, username, password, status = 204) {
  await request(api + '/session/csrf', { session: cookies, status: 204 });
  assert.ok(cookies.has('XSRF-TOKEN'));
  const response = await fetch(api + '/session/login', {
    method: 'POST',
    headers: sessionHeaders(cookies, true),
    body: new URLSearchParams({ username, password }),
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, status);
  saveCookies(response, cookies);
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
  const result = await request(`${rabbit}/exchanges/%2F/${exchange}/publish`, {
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

async function openAlertStream(disconnect) {
  const response = await fetch(api + '/alerts/stream', {
    headers: sessionHeaders(operator, false),
    signal: AbortSignal.any([disconnect.signal, AbortSignal.timeout(30_000)]),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  return response.body;
}

async function checkSecurity() {
  const guest = new Map();
  await until('API protegida iniciar', async () => {
    try {
      await request(api + '/tenders', { session: guest, status: 401 });
      return true;
    } catch {
      return false;
    }
  }, 45_000);
  await request(api + '/alerts/stream', { session: guest, status: 401 });
  await request(api + '/ops/dlq/reprocess', { method: 'POST', session: guest, status: 401 });
  assert.match(await request(frontend + '/login', { session: guest }), /<radar-app>/);
  await login(guest, 'operator', 'senha-incorreta', 401);
  await request(api + '/session', { session: guest, status: 401 });

  const reader = new Map();
  await login(reader, 'reader', 'e2e-reader-local');
  assert.deepEqual(await request(api + '/session', { session: reader }), { operator: false });
  await request(api + '/tenders', { session: reader });
  for (const path of ['/profiles', '/alerts', '/alerts/stream', '/ops/dlq']) {
    await request(api + path, { session: reader, status: 403 });
  }
  await request(api + '/ingestion/trigger', { method: 'POST', session: reader, status: 403 });
  await request(api + '/ops/dlq/reprocess', { method: 'POST', session: reader, status: 403 });
  await request(api + '/session/logout', { method: 'POST', session: reader, status: 204 });
  await request(api + '/tenders', { session: reader, status: 401 });

  await login(operator, 'operator', 'e2e-operator-local');
  assert.deepEqual(await request(api + '/session'), { operator: true });
  await request(api + '/ingestion/trigger', { method: 'POST', csrf: false, status: 403 });
  console.log('OK: login, permissões por papel, logout e proteção CSRF pelo Nginx.');
}

async function checkParticipation(tenderId) {
  const reader = new Map();
  await login(reader, 'reader', 'e2e-reader-local');
  const url = api + '/participations/' + tenderId;
  await request(api + '/participations', { session: new Map(), status: 401 });
  const followed = await request(url, { method: 'POST', session: reader });
  assert.equal(followed.entry.work.stage, 'TRIAGE');
  assert.equal(followed.history.length, 1);
  assert.equal((await request(url, { method: 'POST', session: reader })).entry.version, 0);
  await request(url, { status: 404 });
  await request(url, { method: 'POST', session: reader, csrf: false, status: 403 });
  const item = { id: randomUUID(), label: 'Lote 2', submitted: true, outcome: null };
  const second = { id: randomUUID(), label: 'Lote 3', submitted: true, outcome: null };
  const task = { id: randomUUID(), title: 'Validar documento', status: 'OPEN', itemId: item.id,
    dueAt: '2026-12-12T15:30:00Z', note: 'Pedir via portal' };
  const work = { ...followed.entry.work, stage: 'SUBMITTED', sentAt: '2026-12-12T12:00:00Z',
    notes: 'Envio registrado', items: [item, second], tasks: [task] };
  const submitted = await request(url, { method: 'PUT', session: reader, body: { version: 0, work } });
  assert.equal(submitted.entry.version, 1);
  assert.equal(submitted.entry.work.tasks[0].dueAt, task.dueAt);
  await request(url, { method: 'PUT', session: reader, status: 409, body: { version: 0, work } });
  const close = { ...work, stage: 'CLOSED', items: [{ ...item, outcome: 'WON' }, second] };
  await request(url, { method: 'PUT', session: reader, status: 400, body: { version: 1, work: close } });
  close.items[1] = { ...second, outcome: 'LOST' };
  const closed = await request(url, { method: 'PUT', session: reader, body: { version: 1, work: close } });
  assert.equal(closed.entry.work.stage, 'CLOSED');
  assert.equal(closed.history.length, 3);
  assert.equal((await request(api + '/participations')).length, 0);
  return reader;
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

  const page = await fetch(frontend + '/tenders', { signal: AbortSignal.timeout(10_000) });
  assert.equal(page.status, 200);
  assert.match(page.headers.get('cache-control') ?? '', /\bno-cache\b/);
  const document = await page.text();
  assert.match(document, /<title>Radar de Editais<\/title>/);
  assert.match(document, /src="main-[\w-]+\.js"/);
  assert.equal((await trigger('ORIGINAL')).published, 12);
  const original = await until('persistência dos editais da primeira coleta', async () => {
    const list = await request(api + '/tenders?q=notebooks&uf=SP');
    return list.items[0];
  });
  assert.equal(original.revision, 1);
  assert.equal(original.status, 'PUBLISHED');
  const participant = await checkParticipation(original.id);
  await until('gravação do lote original', async () =>
    (await request(api + '/tenders')).totalItems === 12);

  const recent = await request(api + '/tenders');
  const oldest = await request(api + '/tenders?sort=oldest');
  const updateTimes = page => page.items.map(item => item.updatedAt);
  assert.deepEqual(updateTimes(recent), updateTimes(oldest).toReversed());
  assert.notEqual(recent.items[0].id, oldest.items[0].id);
  const secondPage = await request(api + '/tenders?page=1&size=5');
  assert.equal(secondPage.page, 1);
  assert.equal(secondPage.totalPages, 3);
  assert.equal(secondPage.totalItems, 12);
  assert.deepEqual(secondPage.items.map(item => item.id), recent.items.slice(5, 10).map(item => item.id));
  const largePage = await request(api + '/tenders?size=100');
  assert.equal(largePage.totalPages, 1);
  assert.deepEqual(largePage.items.map(item => item.id), recent.items.map(item => item.id));
  await request(api + '/tenders?sort=invalid', { status: 400 });

  const byLocation = await request(api + '/tenders?uf=sp,RJ,SP&municipality=4106902,3550308&size=2');
  assert.equal(byLocation.totalItems, 3);
  assert.equal(byLocation.totalPages, 2);
  const allLocations = await request(api + '/tenders?uf=SP,RJ&municipality=4106902,3550308');
  assert.deepEqual(allLocations.items.map(item => item.snapshot.uf).sort(), ['PR', 'RJ', 'SP']);
  const byMunicipality = await request(api + '/tenders?municipality=4106902');
  assert.deepEqual(byMunicipality.items.map(item => item.snapshot.ibgeCode), ['4106902']);
  const byValue = await request(api + '/tenders?uf=SP,RJ&municipality=4106902&minValue=122000&maxValue=315000');
  assert.deepEqual(byValue.items.map(item => item.snapshot.estimatedValue).sort((a, b) => a - b), [122000, 315000]);
  const byTextAndStatus = await request(api + '/tenders?uf=SP,RJ&minValue=480000&q=notebooks&status=PUBLISHED');
  assert.deepEqual(byTextAndStatus.items.map(item => item.id), [original.id]);
  const atMost = await request(api + '/tenders?maxValue=86500');
  assert.deepEqual(atMost.items.map(item => item.snapshot.uf), ['RS']);
  for (const filters of ['uf=SP,XX', 'municipality=123', 'minValue=-1', 'maxValue=1.234', 'minValue=2&maxValue=1']) {
    await request(api + '/tenders?' + filters, { status: 400 });
  }

  const profile = await request(api + '/profiles', {
    method: 'POST',
    status: 201,
    body: { name: 'Teste de notebooks', active: true, keywords: ['notebooks'], ufs: ['SP'], minValue: 400000, maxValue: 600000 },
  });

  const disconnect = new AbortController();
  try {
    const stream = await openAlertStream(disconnect);
    assert.equal((await trigger('AMENDED')).published, 12);
    const alert = await readAlert(stream, profile.id);
    assert.equal(alert.status, 'AMENDED');
    assert.equal(alert.tenderId, original.id);
    assert.equal(alert.revision, 2);
    assert.equal(alert.source, 'MOCK');

    const detail = await request(api + '/tenders/' + original.id);
    assert.deepEqual(detail.versions.map(version => version.status), ['AMENDED', 'PUBLISHED']);
    assert.deepEqual(detail.versions.map(version => version.snapshot.estimatedValue), [520000, 480000]);
    assert.ok((await request(api + '/alerts')).some(item => item.id === alert.id));
    const url = api + '/participations/' + original.id;
    const { entry } = await request(url, { session: participant });
    assert.equal(entry.reviewedTenderRevision, 1);
    assert.equal(entry.tenderRevision, 2);
    const reviewed = await request(url + '/review', { method: 'POST', session: participant,
      body: { version: entry.version, tenderRevision: entry.tenderRevision, officialRevision: entry.officialRevision } });
    assert.equal(reviewed.entry.reviewedTenderRevision, 2);
    assert.equal(reviewed.entry.work.notes, 'Envio registrado');
  } finally {
    disconnect.abort();
  }

  assert.equal((await trigger('SUSPENDED')).published, 12);
  const missed = await until('alerta persistido durante a desconexão', async () =>
    (await request(api + '/alerts')).find(alert => alert.profileId === profile.id && alert.revision === 3));
  assert.equal(missed.status, 'SUSPENDED');

  const reconnect = new AbortController();
  try {
    const stream = await openAlertStream(reconnect);
    assert.ok((await request(api + '/alerts')).some(alert => alert.id === missed.id));
    assert.equal((await trigger('ORIGINAL')).published, 12);
    const alert = await readAlert(stream, profile.id);
    assert.equal(alert.tenderId, original.id);
    assert.equal(alert.revision, 4);
  } finally {
    reconnect.abort();
  }

  console.log('OK: versionamento, alerta SSE pelo Nginx e histórico após reconexão.');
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

  const binding = `${rabbit}/bindings/%2F/e/radar.tenders/q/radar.tenders.raw`;
  const headers = { Authorization: rabbitAuth };
  await request(binding + '/tender.raw.published', { method: 'DELETE', headers, status: 204 });
  try {
    await request(api + '/ops/dlq/reprocess', { method: 'POST', status: 503 });
    assert.equal((await waitForFailure(recoveryId)).replayCount, 0);
  } finally {
    await request(binding, {
      method: 'POST', headers, body: { routing_key: 'tender.raw.published', arguments: {} }, status: 201,
    });
  }

  await replay();
  await until('edital recuperado da DLQ no PostgreSQL', async () => {
    const list = await request(`${api}/tenders?q=${encodeURIComponent(processNumber)}`);
    return list.items.some(item => item.snapshot.processNumber === processNumber && item.revision === 1);
  });
  const withoutValue = await request(`${api}/tenders?q=${encodeURIComponent(processNumber)}&minValue=0`);
  assert.equal(withoutValue.totalItems, 0);
  assert.deepEqual(await request(api + '/ops/dlq'), []);

  const invalidId = randomUUID();
  const invalidCorrelation = randomUUID();
  await publish('radar.tenders', 'tender.raw.published', invalidId, invalidCorrelation, { incomplete: true });
  const rejected = await waitForFailure(invalidId);
  assert.equal(rejected.reason, 'rejected');
  assert.equal(rejected.correlationId, invalidCorrelation);
  assert.equal(rejected.replayCount, 0);
  await replay();
  const rejectedAgain = await waitForFailure(invalidId);
  assert.equal(rejectedAgain.reason, 'rejected');
  assert.equal(rejectedAgain.correlationId, invalidCorrelation);
  assert.equal(rejectedAgain.replayCount, 1);
  await replay();
  assert.equal((await waitForFailure(invalidId)).replayCount, 2);

  console.log('OK: recuperação de evento válido e retorno à DLQ quando a falha persiste.');
}

async function checkOperatorLogout() {
  const disconnect = new AbortController();
  try {
    const stream = await openAlertStream(disconnect);
    const reader = stream.getReader();
    const first = await reader.read();
    assert.match(new TextDecoder().decode(first.value), /conectado/);
    await request(api + '/session/logout', { method: 'POST', status: 204 });
    await request(api + '/alerts/stream', { status: 401 });
    while (!(await reader.read()).done) {
      // The next heartbeat closes the stream opened before logout.
    }
  } finally {
    disconnect.abort();
  }
  console.log('OK: encerramento do SSE já aberto após logout.');
}

try {
  await checkSecurity();
  await checkWorkflow();
  await checkDlq();
  await checkOperatorLogout();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
