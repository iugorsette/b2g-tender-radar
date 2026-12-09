import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const account = process.argv[2] ?? 'operator';
if (process.argv.length > 3 || !['operator', 'reader'].includes(account)) {
  throw new Error('Uso: node scripts/seed-participations.mjs [operator|reader]');
}

try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const password = process.env[`RADAR_AUTH_${account.toUpperCase()}_PASSWORD`];
if (!password) throw new Error(`Configure a senha local da conta ${account}.`);

const api = 'http://127.0.0.1:8080/api/v1';
const rabbit = 'http://127.0.0.1:15672/api/exchanges/%2F/radar.tenders/publish';
const cookies = new Map();
const now = Date.now();
const hour = 3600000;
const at = hours => new Date(now + hours * hour).toISOString();
const item = (label, submitted = false, outcome = null) => ({ id: randomUUID(), label, submitted, outcome });
const task = (title, hours, status = 'OPEN', itemId = null) => ({
  id: randomUUID(), title, status, itemId, dueAt: hours === null ? null : at(hours),
});
const entry = (title, publisher, uf, ibgeCode, value, work, amendment) => ({
  title, publisher, uf, ibgeCode, value, work, amendment,
});
const chairs = item('Lote 1 · 120 cadeiras ergonômicas');
const switches = item('Item 2 · 18 switches de rede', true);
const uniforms = item('Lote 1 · Camisetas e calças de serviço', true, 'WON');
const jackets = item('Lote 2 · Jaquetas impermeáveis', true);
const gloves = item('Lote 1 · Luvas e óculos de proteção', true, 'WON');
const helmets = item('Lote 2 · Capacetes e protetores auriculares', true, 'LOST');

const examples = new Map(Object.entries({
  '01': entry('Mobiliário para escolas municipais', 'Secretaria Municipal de Educação', 'SP', '3509502', 268500, {
    stage: 'PREPARING', decision: 'PARTICIPATE', items: [chairs],
    tasks: [task('Receber cotação das cadeiras', -27, 'OPEN', chairs.id),
      task('Conferir medidas do anexo técnico', -48, 'DONE', chairs.id),
      task('Revisar proposta comercial', 35)],
    notes: 'Validar frete para três endereços de entrega.',
  }),
  '02': entry('Equipamentos para expansão da rede', 'Instituto Federal de Tecnologia', 'PR', '4106902', 451000, {
    stage: 'FOLLOWING', decision: 'PARTICIPATE', items: [switches], sentAt: at(-50), protocol: 'DEMO-30291',
    sessionAt: at(-23), sessionDone: true,
    events: [{ id: randomUUID(), type: 'DILIGENCE', title: 'Responder diligência sobre ficha técnica', dueAt: at(-2), resolved: false }],
    notes: 'O órgão solicitou a ficha técnica do item 2.',
  }),
  '03': entry('Material de limpeza para unidades de saúde', 'Fundação Municipal de Saúde', 'MG', '3106200', 123900, {
    stage: 'TRIAGE', items: [item('Lote 3 · Higiene e limpeza')],
    tasks: [task('Conferir volume mínimo de entrega', 5), task('Ler edital e anexos', null)],
    decisionReason: 'A decisão depende do volume por unidade.',
  }),
  '04': entry('Tablets para atendimento em campo', 'Consórcio Intermunicipal de Serviços', 'SC', '4205407', 318000, {
    stage: 'SUBMITTED', decision: 'PARTICIPATE', items: [item('Item 1 · 80 tablets reforçados', true)],
    sentAt: at(-7), protocol: 'DEMO-30417', sessionAt: at(24), tasks: [task('Guardar comprovante de envio', -5, 'DONE')],
  }),
  '05': entry('Manutenção preventiva de ar-condicionado', 'Universidade Estadual', 'BA', '2927408', 78500, {
    stage: 'PREPARING', decision: 'PARTICIPATE', items: [item('Lote único · Manutenção em 4 prédios')],
    tasks: [task('Conferir o novo cronograma da vistoria', 29), task('Organizar documentos da equipe técnica', 49)],
    notes: 'Acompanhar o reenquadramento das datas no portal.',
  }, 'Edital suspenso pelo órgão para revisão do cronograma de vistoria.'),
  '06': entry('Uniformes para equipes de manutenção', 'Autarquia Municipal de Serviços', 'RS', '4314902', 195500, {
    stage: 'FOLLOWING', decision: 'PARTICIPATE', items: [uniforms, jackets], sentAt: at(-96), sessionAt: at(-72),
    sessionDone: true, tasks: [task('Conferir homologação do lote de jaquetas', 54, 'OPEN', jackets.id)],
    notes: 'Resultado parcial. Camisetas e calças já confirmadas.',
  }, 'Retificação de exemplo. O anexo de medidas foi atualizado.'),
  '07': entry('Material elétrico para pequenas obras', 'Secretaria de Infraestrutura', 'GO', '5208707', 91500, {
    stage: 'TRIAGE', tasks: [task('Comparar itens com o catálogo de fornecedores', null)],
  }),
  '08': entry('Licenças para inventário patrimonial', 'Câmara Municipal', 'ES', '3205309', 68900, {
    stage: 'TRIAGE', items: [item('Lote único · Licenças e suporte')],
  }),
  '09': entry('Equipamentos de proteção individual', 'Companhia Municipal de Saneamento', 'RJ', '3304557', 214000, {
    stage: 'CLOSED', decision: 'PARTICIPATE', items: [gloves, helmets], sentAt: at(-190),
    sessionAt: at(-165), sessionDone: true, tasks: [task('Registrar resultado dos lotes', -72, 'DONE')],
  }),
  '10': entry('Serviço de impressão departamental', 'Secretaria de Administração', 'PE', '2611606', 61400, {
    stage: 'CLOSED', decision: 'SKIP', closeReason: 'Prazo de atendimento incompatível com a cobertura da equipe.',
    items: [item('Lote único · Locação e suporte')],
  }),
}));

function uuidFor(key) {
  const hex = createHash('sha256').update('radar-demo-participations-v1/' + key).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function request(path, method = 'GET', body) {
  const headers = {};
  if (cookies.size) headers.Cookie = [...cookies].map(pair => pair.join('=')).join('; ');
  if (method !== 'GET' && cookies.has('XSRF-TOKEN')) headers['X-XSRF-TOKEN'] = cookies.get('XSRF-TOKEN');
  if (body !== undefined && !(body instanceof URLSearchParams)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch(api + path, {
    method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(10000),
  });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(';');
    const separator = pair.indexOf('=');
    const key = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    if (value) cookies.set(key, value);
    else cookies.delete(key);
  }
  if (!response.ok) throw new Error(`${method} ${path} respondeu ${response.status}.`);
  return response.status === 204 ? null : response.json();
}

async function publish(code, example, amendment = false) {
  const { uf, ibgeCode, publisher, title, value } = example;
  const tender = { ibgeCode, processNumber: 'DEMO-GESTAO-' + code, modality: 'PREGÃO ELETRÔNICO',
    title: title + ' (demonstração)', description: amendment ? example.amendment : 'Edital simulado para explorar a gestão de participações.',
    uf, estimatedValue: value, sourceUrl: null, source: 'MOCK', publisher };
  // O snapshot Java grava o valor com duas casas no JSON usado pelo SHA-256.
  const fields = [ibgeCode, tender.processNumber, tender.modality, tender.title, tender.description, uf]
    .map(field => JSON.stringify(field));
  const contentHash = createHash('sha256').update(`[${fields.join(',')},${value.toFixed(2)},null]`).digest('hex');
  const eventId = uuidFor(code + (amendment ? '/revision' : '/initial'));
  const correlationId = uuidFor('correlation');
  const payload = { eventId, correlationId, contentHash, observedAt: new Date().toISOString(), tender };
  const response = await fetch(rabbit, {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from('radar:radar-local').toString('base64') },
    body: JSON.stringify({ properties: { message_id: eventId, correlation_id: correlationId, delivery_mode: 2,
      content_type: 'application/json' }, routing_key: 'tender.raw.published', payload: JSON.stringify(payload), payload_encoding: 'string' }),
  });
  if (!response.ok || !(await response.json()).routed) {
    throw new Error(`RabbitMQ não encaminhou o edital de demonstração ${code}.`);
  }
}

function demoTenders() {
  const rows = execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'radar', '-d', 'tenders',
    '-Atc', "select process_number, id, revision from tenders where source = 'MOCK' and process_number like 'DEMO-GESTAO-%'"],
  { encoding: 'utf8' }).trim();
  return new Map(rows.split('\n').filter(Boolean).map(row => {
    const [processNumber, id, revision] = row.split('|');
    return [processNumber.slice(-2), { id, revision: Number(revision) }];
  }));
}

async function waitFor(check) {
  for (let attempt = 0; attempt < 35; attempt++) {
    const records = demoTenders();
    if (check(records)) return records;
    await delay(400);
  }
  throw new Error('Os editais de demonstração ainda não foram processados. Verifique a ingestão local.');
}

await request('/session/csrf');
await request('/session/login', 'POST', new URLSearchParams({ username: account, password }));
const saved = await request('/participations');
const existing = new Set(saved.filter(record => record.version > 0).map(record => record.tenderId));
const present = demoTenders();
for (const [code, example] of examples) {
  if (!present.has(code)) await publish(code, example);
}

const records = await waitFor(items => [...examples.keys()].every(code => items.has(code)));
for (const [code, example] of examples) {
  const { id } = records.get(code);
  if (existing.has(id)) continue;
  const path = '/participations/' + id;
  const { entry } = await request(path, 'POST');
  if (entry.version !== 0) continue;
  const work = { ...entry.work, ...example.work };
  await request(path, 'PUT', { version: entry.version, work });
}
for (const [code, example] of examples) {
  if (example.amendment && records.get(code).revision < 2) await publish(code, example, true);
}
await waitFor(items => [...examples].every(([code, example]) => !example.amendment || items.get(code)?.revision >= 2));

const ids = new Set([...examples.keys()].map(code => records.get(code).id));
const fixtures = (await request('/participations')).filter(record => ids.has(record.tenderId));
if (fixtures.length !== examples.size) throw new Error('A carteira não contém todos os exemplos esperados.');
const preserved = fixtures.filter(record => existing.has(record.tenderId)).length;
console.log(`${fixtures.length} participações de demonstração na conta ${account}, ${preserved} já preenchidas e preservadas.`);
