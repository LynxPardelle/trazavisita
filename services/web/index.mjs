import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { reqHandler } from './server/server.mjs';
import assets from './assets.json' with { type: 'json' };

const types = { '.js': 'text/javascript', '.css': 'text/css', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const publicFiles = new Set(assets);
const privateHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };

export async function handler(event) {
  const method = event.requestContext?.http?.method;
  const path = event.rawPath;
  if (!['GET', 'HEAD'].includes(method)) return { statusCode: 405, headers: privateHeaders };
  if (!path?.startsWith('/') || path.startsWith('//') || path.includes('\\') || path === '/api' || path.startsWith('/api/')) {
    return { statusCode: 404, headers: privateHeaders };
  }
  if (path === '/app-config.json') {
    const { COGNITO_DOMAIN: cognitoDomain, COGNITO_CLIENT_ID: clientId } = process.env;
    if (!cognitoDomain || !clientId) return { statusCode: 503, headers: privateHeaders };
    return { statusCode: 200, headers: { ...privateHeaders, 'content-type': 'application/json' },
      body: method === 'HEAD' ? '' : JSON.stringify({ cognitoDomain, clientId }) };
  }
  if (publicFiles.has(path)) {
    const immutable = /[-.][a-z0-9]{8,}\.(js|css|woff2)$/i.test(path);
    const headers = { 'content-type': types[extname(path)] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      'x-content-type-options': 'nosniff' };
    return { statusCode: 200, headers, isBase64Encoded: true,
      body: method === 'HEAD' ? '' : (await readFile(new URL('./browser' + path, import.meta.url))).toString('base64') };
  }
  if (extname(path)) return { statusCode: 404, headers: privateHeaders };
  // OAuth query parameters belong to the browser. SSR needs only the path and the configured origin.
  const url = new URL(process.env.PUBLIC_ORIGIN);
  url.pathname = path;
  const response = await reqHandler(new Request(url));
  if (!response) return { statusCode: 404, headers: privateHeaders };
  return { statusCode: response.status, headers: { ...Object.fromEntries(response.headers), ...privateHeaders },
    body: method === 'HEAD' ? '' : await response.text() };
}
