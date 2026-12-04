import { randomUUID } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const hosts = {
  development: 'trazavisita-dev.lynxpardelle.com',
  testing: 'trazavisita-testing.lynxpardelle.com',
  production: 'trazavisita.lynxpardelle.com'
};

function check(ok, message) {
  if (!ok) throw new Error(message);
}

async function request(url, options = {}) {
  return fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(30000) });
}

function s3URL(value) {
  const url = new URL(value);
  check(url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    /(?:^|\.)s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(url.hostname), 'El enlace de evidencia debe apuntar a Amazon S3 por HTTPS');
  return url;
}

export async function publicSmoke(stage) {
  check(Object.hasOwn(hosts, stage), 'Ambiente desconocido');
  const origin = 'https://' + hosts[stage];
  const [home, healthResponse, configResponse, privateResponse] = await Promise.all([
    request(origin + '/'), request(origin + '/api/health'), request(origin + '/app-config.json'), request(origin + '/api/session')
  ]);
  check(home.ok, 'La página de inicio respondió HTTP ' + home.status);
  const html = await home.text();
  check(/trazavisita/i.test(html) && /<app-root[\s>]/i.test(html), 'No se encontró la aplicación Angular esperada');
  const script = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+\.js)"[^>]*>/g)].map(match => new URL(match[1], origin)).find(url => url.origin === origin);
  check(script && (await request(script, { method: 'HEAD' })).ok, 'El bundle público no está disponible');
  check(healthResponse.ok && configResponse.ok, 'Health o configuración no disponible');
  const health = await healthResponse.json();
  const config = await configResponse.json();
  check(health.stage === stage && health.service === 'trazavisita' && health.status === 'ok', 'Health corresponde a otro servicio o ambiente');
  check(config.clientId && config.cognitoDomain && new URL(config.cognitoDomain).protocol === 'https:', 'Configuración pública de Cognito inválida');
  check(privateResponse.status === 401, 'La sesión requiere autenticación');
  return { stage, host: hosts[stage], angular: home.status, bundle: 200, health: health.status, config: configResponse.status, anonymousSession: privateResponse.status };
}

export async function loadCredentials(file) {
  const dir = await realpath(tmpdir());
  const path = await realpath(file);
  const under = relative(dir, path);
  check(under && !under.startsWith('..') && !isAbsolute(under), 'Las credenciales deben estar en una carpeta temporal privada');
  const metadata = await stat(path);
  check(metadata.isFile() && metadata.size < 64 * 1024, 'Archivo de credenciales inválido');
  if (process.platform !== 'win32') check((metadata.mode & 0o077) === 0, 'El archivo de credenciales debe tener permisos 0600');
  let data;
  try { data = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, '')); }
  catch { throw new Error('No se pudo leer el archivo de credenciales del piloto'); }
  check(['development', 'testing'].includes(data.stage) && data.host === hosts[data.stage], 'El piloto de escritura requiere el host de development o testing');
  check(typeof data.unitId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(data.unitId), 'Unidad sintética requerida');
  check([data.coordinatorToken, data.operatorToken, data.otherOrganizationToken].every(t => typeof t === 'string' && t.length > 100 && !/\s/.test(t)), 'Falta una sesión sintética');
  return data;
}

// Only API paths constructed by this script can receive a bearer token.
function productApi(host) {
  check([hosts.development, hosts.testing].includes(host), 'Ambiente de escritura no permitido');
  return async (token, method, path, body, idempotencyKey, expected = 200) => {
    const response = await request('https://' + host + path, { method, headers: { authorization: 'Bearer ' + token,
      ...(body && { 'content-type': 'application/json' }), ...(idempotencyKey && { 'idempotency-key': idempotencyKey }) },
      ...(body && { body: JSON.stringify(body) }) });
    let data = {};
    try { data = await response.json(); } catch { /* Some gateway failures have no body. */ }
    // Log only route, HTTP status and known, non-secret domain error codes.
    const code = /^[A-Z_]{2,40}$/.test(data.error ?? '') ? data.error : '';
    check(expected === null || response.status === expected, method + ' ' + path + ' HTTP ' + response.status + ' ' + code);
    return { status: response.status, data };
  };
}

export async function syntheticPilot(fixture) {
  const { stage, host, coordinatorToken: coordinator, operatorToken: operator, otherOrganizationToken: foreign, unitId } = fixture;
  const started = Date.now();
  check((stage === 'development' || stage === 'testing') && host === hosts[stage], 'El piloto requiere un ambiente inferior y su host exacto');
  const smoke = await publicSmoke(stage);
  const api = productApi(host);
  const run = randomUUID();
  const key = s => run + '-' + s;
  const route = id => '/api/orders/' + encodeURIComponent(id);
  const session = async t => (await api(t, 'GET', '/api/session')).data;
  const [coord, op, other] = await Promise.all([session(coordinator), session(operator), session(foreign)]);
  check(coord.role === 'coordinator' && other.role === 'coordinator' && op.role === 'operator', 'Los roles de prueba no coinciden');
  check(coord.organizationId && coord.organizationId === op.organizationId && coord.organizationId !== other.organizationId &&
    new Set([coord.sub, op.sub, other.sub]).size === 3 && op.unitIds.includes(unitId), 'Las identidades no están aisladas según el fixture');

  const detail = label => ({ client: 'Piloto sintético ' + run, service: 'Visita de prueba ' + label, address: 'Dirección sintética del piloto' });
  const created = async (label, token) => (await api(coordinator, 'POST', '/api/orders', detail(label), token)).data.order;
  const [a, retryA, b] = await Promise.all([created('A', key('a')), created('A', key('a')), created('B', key('b'))]);
  check(a.id && a.id === retryA.id && a.id !== b.id, 'Un reintento duplicó la orden');
  // Independent runs on the same synthetic unit should target different future slots.
  const slotOffset = Number.parseInt(run.slice(0, 4), 16) % (30 * 96);
  const start = (Math.ceil((Date.now() + 86400000) / 900000) + slotOffset) * 900000;
  const slot = { unitId, expectedVersion: 1, startsAt: new Date(start).toISOString(), endsAt: new Date(start + 1800000).toISOString() };
  const attempts = await Promise.all([a, b].map(order => api(coordinator, 'POST', route(order.id) + '/assign', slot, key('assign-' + order.id), null)));
  const success = attempts.filter(r => r.status === 200);
  const conflict = attempts.filter(r => r.status === 409 && r.data.error === 'UNIT_BUSY');
  check(success.length === 1 && conflict.length === 1, 'Competencia de agenda inesperada: ' + attempts.map(r => r.status).join(', '));
  const winner = success[0].data.order;
  const loser = winner.id === a.id ? b : a;
  const base = route(winner.id);
  const transition = (t, path, body, label, status = 200) => api(t, 'POST', path + '/transition', body, key(label), status);
  async function ownOrders(token) {
    const ids = new Set();
    const seenCursors = new Set();
    let cursor;
    do {
      const suffix = cursor ? '?cursor=' + encodeURIComponent(cursor) : '';
      const { data } = await api(token, 'GET', '/api/orders' + suffix);
      check(Array.isArray(data.orders), 'La lista de órdenes tiene un formato inesperado');
      for (const order of data.orders) ids.add(order.id);
      cursor = data.nextCursor;
      if (cursor) {
        check(!seenCursors.has(cursor) && seenCursors.size < 100, 'Paginación inesperada para una cuenta de prueba');
        seenCursors.add(cursor);
      }
    } while (cursor);
    return ids;
  }
  const [teamOrders, operatorOrders, foreignOrders] = await Promise.all([ownOrders(coordinator), ownOrders(operator), ownOrders(foreign)]);
  check(teamOrders.has(winner.id) && teamOrders.has(loser.id), 'Faltan las órdenes del piloto al coordinador');
  check(operatorOrders.has(winner.id) && !operatorOrders.has(loser.id), 'La lista personal no refleja la unidad asignada');
  check(!foreignOrders.has(winner.id) && !foreignOrders.has(loser.id), 'Las listas de las organizaciones se solapan');
  const stale = await transition(operator, base, { expectedVersion: 1, to: 'in_progress' }, 'stale', 409);
  check(stale.data.error === 'VERSION_CONFLICT', 'La orden aceptó una versión obsoleta');
  await transition(operator, base, { expectedVersion: 2, to: 'in_progress' }, 'start');
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j6ioAAAAASUVORK5CYII=', 'base64');
  const evidence = base + '/evidence';
  const { evidenceId, url, fields } = (await api(operator, 'POST', evidence, { size: bytes.length, contentType: 'image/png' })).data;
  check(evidenceId && url && fields, 'Faltan los campos de subida de evidencia');
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append('file', new Blob([bytes], { type: 'image/png' }), 'piloto-sintetico.png');
  const uploaded = await request(s3URL(url), { method: 'POST', body: form });
  check(uploaded.ok, 'S3 no aceptó la evidencia: HTTP ' + uploaded.status);
  const resource = evidence + '/' + encodeURIComponent(evidenceId);
  await api(operator, 'POST', resource + '/confirm', {});
  const closed = await transition(operator, base, { expectedVersion: 3, to: 'completed', evidenceId }, 'close');
  check(closed.data.order?.status === 'completed' && closed.data.order?.evidenceId === evidenceId, 'El cierre no quedó asociado a la evidencia');
  const signedRead = s3URL((await api(operator, 'GET', resource)).data.url);
  check(signedRead.searchParams.has('versionId'), 'Falta la versión de la evidencia');
  const downloaded = await request(signedRead);
  check(downloaded.ok && bytes.equals(Buffer.from(await downloaded.arrayBuffer())), 'El contenido descargado no coincide con la evidencia');
  const { events } = (await api(operator, 'GET', base + '/history')).data;
  check(events.map(e => e.status).join(',') === 'requested,assigned,in_progress,completed' && events[3].actor === op.sub, 'Historial inconsistente');
  await transition(coordinator, route(loser.id), { expectedVersion: 1, to: 'cancelled' }, 'cancel-other');
  return { ...smoke, run, organizationId: coord.organizationId, completedOrderId: winner.id, finishedAt: new Date().toISOString(), createdOrders: 2, successfulAssignments: success.length, schedulingConflicts: conflict.length,
    duplicateOrders: 0, rejectedStaleVersions: 1, scopedListsVerified: 3, confirmedEvidenceBytes: bytes.length,
    historyEvents: events.length, completedOrders: 1, cancelledOrders: 1, durationMs: Date.now() - started };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const { values } = parseArgs({ options: { smoke: { type: 'string' }, 'credentials-file': { type: 'string' } } });
    check(Boolean(values.smoke) !== Boolean(values['credentials-file']), 'Indica --smoke <ambiente> o --credentials-file <ruta temporal>');
    const report = values.smoke ? await publicSmoke(values.smoke) : await syntheticPilot(await loadCredentials(values['credentials-file']));
    console.log(JSON.stringify(report, null, 2));
  } catch (err) {
    // Stack traces from fetch errors may contain signed URLs.
    console.error(err.name === 'TypeError' ? 'Falló una conexión HTTPS, el formato de respuesta o el archivo del piloto.' : err.message);
    process.exitCode = 1;
  }
}
