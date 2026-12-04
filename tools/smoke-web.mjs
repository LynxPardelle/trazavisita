import assert from 'node:assert/strict';
process.env.PUBLIC_ORIGIN = 'https://trazavisita-dev.lynxpardelle.com';
process.env.COGNITO_DOMAIN = 'https://example.test';
process.env.COGNITO_CLIENT_ID = 'synthetic';
const { handler } = await import('../web/dist/trazavisita/index.mjs');
const request = (rawPath, method = 'GET') => handler({ version: '2.0', rawPath, rawQueryString: 'code=synthetic-code',
  headers: { host: 'untrusted.invalid' }, requestContext: { http: { method } } });
for (const path of ['/', '/auth/callback']) {
  const page = await request(path);
  assert.equal(page.statusCode, 200, path);
  assert.match(page.body, /ng-server-context=/);
  assert.match(page.body, /TrazaVisita/);
  assert.doesNotMatch(page.body, /untrusted\.invalid|synthetic-code/);
  assert.match(page.headers['cache-control'], /no-store/);
}
const config = await request('/app-config.json');
assert.equal(JSON.parse(config.body).clientId, 'synthetic');
const page = await request('/');
const main = page.body.match(/src="(\/?main-[^"]+\.js)"/)[1].replace(/^\//, '');
const asset = await request('/' + main);
assert.equal(asset.statusCode, 200);
assert.match(asset.headers['content-type'], /javascript/);
assert.ok(Buffer.from(asset.body,'base64').length > 100);
assert.equal((await request('/api/session')).statusCode, 404);
assert.equal((await request('/server/server.mjs')).statusCode, 404);
assert.equal((await request('/', 'POST')).statusCode, 405);
console.log('SSR, callback, configuración pública, bundle y separación de rutas verificados en el paquete Lambda.');
