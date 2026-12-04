import { resolveActor } from '../shared/identity.mjs';
import { fail, parseBody, jsonResponse } from '../shared/http.mjs';
import { dynamoStore } from '../shared/operation-store.mjs';
import { orderRepository } from './repository.mjs';

export function dispatchHandler({ repository, authenticate = resolveActor }) {
  return event => jsonResponse(async () => {
    const actor = await authenticate(event);
    const id = event.pathParameters?.orderId;
    switch (event.routeKey) {
      case 'GET /api/orders': return repository.list(actor, event.queryStringParameters?.cursor);
      case 'GET /api/orders/{orderId}/history': return repository.history(actor, id);
      default: {
        const action = { 'POST /api/orders': 'create', 'POST /api/orders/{orderId}/assign': 'assign',
          'POST /api/orders/{orderId}/transition': 'transition' }[event.routeKey];
        if (!action) fail('NOT_FOUND', 404);
        const token = event.headers?.['idempotency-key'] ?? event.headers?.['Idempotency-Key'];
        return { order: await repository.command(actor, action, id, parseBody(event), token) };
      }
    }
  });
}

let runtime;
export const handler = event => (runtime ??= dispatchHandler({ repository: orderRepository(dynamoStore()) }))(event);
