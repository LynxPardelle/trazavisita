import {loadActiveMembership} from '../identity/memberships.mjs';

export class AccessError extends Error {
  constructor(statusCode) {
    super(statusCode === 401 ? 'UNAUTHENTICATED' : 'FORBIDDEN');
    this.statusCode = statusCode;
  }
}

// API Gateway has already verified the signature, issuer, audience, expiry and scope.
// The event's authorizer context is the only accepted source of identity.
export async function resolveActor(event, loadMembership = loadActiveMembership) {
  const claims = event?.requestContext?.authorizer?.jwt?.claims;
  if (claims?.token_use !== 'access' || typeof claims.sub !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(claims.sub)) {
    throw new AccessError(401);
  }
  const membership = await loadMembership(claims.sub);
  if (!membership || membership.status !== 'active' ||
      !['coordinator', 'operator'].includes(membership.role) ||
      !validId(membership.organizationId) || !Array.isArray(membership.unitIds) ||
      !membership.unitIds.every(validId)) {
    throw new AccessError(403);
  }
  return {
    sub: claims.sub,
    organizationId: membership.organizationId,
    role: membership.role,
    unitIds: membership.unitIds,
  };
}

function validId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function requireCoordinator(actor) {
  if (actor?.role !== 'coordinator') throw new AccessError(403);
}

export function authorizeOrder(actor, order) {
  if (!actor?.organizationId || actor.organizationId !== order?.organizationId) throw new AccessError(403);
  if (actor.role === 'coordinator') return;
  if (actor.role !== 'operator' || !actor.unitIds.includes(order.assignment?.unitId)) throw new AccessError(403);
}
