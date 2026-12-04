export function fail(message, statusCode) {
  throw Object.assign(new Error(message), { statusCode });
}

export function parseBody(event) {
  if (typeof event.body !== 'string' || event.body.length > 8192 || event.isBase64Encoded) fail('INVALID_REQUEST', 400);
  try {
    const body = JSON.parse(event.body);
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail('INVALID_REQUEST', 400);
    return body;
  } catch { fail('INVALID_REQUEST', 400); }
}

const errors = { INVALID_SCHEDULE: 400, INVALID_ASSIGNMENT: 400, INVALID_TRANSITION: 409, UNIT_BUSY: 409,
  VERSION_CONFLICT: 409, EVIDENCE_REQUIRED: 400, FORBIDDEN: 403 };

export async function jsonResponse(action) {
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };
  try {
    return { statusCode: 200, headers, body: JSON.stringify(await action()) };
  } catch (error) {
    const statusCode = error.statusCode ?? errors[error.message] ?? 500;
    if (statusCode >= 500) console.error('Request failed', { name: error.name, code: error.Code });
    return { statusCode, headers, body: JSON.stringify({ error: statusCode < 500 ? error.message : 'SERVICE_UNAVAILABLE' }) };
  }
}
