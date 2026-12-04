import {AccessError, resolveActor} from '../shared/identity.mjs';

export async function handler(event) {
  const headers = {'content-type': 'application/json', 'cache-control': 'no-store'};
  try {
    const actor = await resolveActor(event);
    return {statusCode: 200, headers, body: JSON.stringify(actor)};
  } catch (error) {
    if (!(error instanceof AccessError)) throw error;
    return {statusCode: error.statusCode, headers, body: JSON.stringify({error: error.message})};
  }
}
