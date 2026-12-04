import {HttpErrorResponse} from '@angular/common/http';
import {inject} from '@angular/core';
import {patchState, signalStore, withMethods, withState} from '@ngrx/signals';
import {Order, Status, validateFile} from './orders';
import {Session} from './session';

type OrderEvent = {version: number; status: Status; type: string; actor: string; at: string};
type Page<T> = {nextCursor?: string} & T;
type State = {
  orders: Order[]; cursor: string | null; selected: string | null; events: OrderEvent[];
  busy: boolean; historyBusy: boolean; loaded: boolean; historyError: string; error: string; notice: string;
};
const initial: State = {orders: [], cursor: null, selected: null, events: [], busy: false, historyBusy: false,
  loaded: false, historyError: '', error: '', notice: ''};

const messages: Record<string, string> = {
  UNIT_BUSY: 'La unidad ya tiene otra visita en ese horario. Cambia la unidad o el horario.',
  VERSION_CONFLICT: 'La orden cambió. Actualiza la agenda y revisa la nueva versión.',
  INVALID_ASSIGNMENT: 'Revisa el identificador de la unidad.',
  INVALID_SCHEDULE: 'Revisa la fecha, la hora y la duración de la visita.',
  INVALID_TRANSITION: 'La orden ya no admite ese cambio. Actualiza la agenda.',
  EVIDENCE_REQUIRED: 'Adjunta y confirma la evidencia antes de cerrar la visita.',
  FORBIDDEN: 'Tu membresía no permite esta operación.',
  UNAUTHENTICATED: 'Inicia sesión para continuar.',
  IDEMPOTENCY_CONFLICT: 'El servicio recibió datos distintos para esta operación. Actualiza la agenda.',
  INVALID_REQUEST: 'Revisa los datos de la solicitud.'
};
function reason(error: unknown) {
  if (error instanceof HttpErrorResponse) return messages[error.error?.error] || 'No se pudo completar la solicitud. Inténtalo de nuevo.';
  return error instanceof Error ? error.message : 'No se pudo completar la solicitud.';
}

export const DispatchStore = signalStore(
  withState<State>(initial),
  withMethods((state, session = inject(Session)) => {
    let historySequence = 0;
    const retryKeys = new Map<string, string>();
    let uploaded: {orderId: string; file: File; evidenceId: string; confirmed: boolean} | null = null;

    async function run(fn: () => Promise<void>) {
      if (state.busy()) return false;
      patchState(state, {busy: true, error: '', notice: ''});
      try { await fn(); return true; }
      catch (e) { patchState(state, {error: reason(e)}); return false; }
      finally { patchState(state, {busy: false}); }
    }

    async function mutate(path: string, body: unknown) {
      const signature = JSON.stringify([path, body]);
      const key = retryKeys.get(signature) ?? crypto.randomUUID();
      retryKeys.set(signature, key);
      const {order} = await session.api<{order: Order}>('POST', path, body, key);
      retryKeys.delete(signature);
      const exists = state.orders().some(previous => previous.id === order.id);
      const orders = exists ? state.orders().map(previous => previous.id === order.id ? order : previous) : [order, ...state.orders()];
      patchState(state, {orders});
      await select(order.id);
    }

    async function select(id: string | null) {
      const sequence = ++historySequence;
      patchState(state, {selected: id, events: [], historyBusy: !!id, historyError: ''});
      if (!id) return;
      try {
        const {events} = await session.api<{events: OrderEvent[]}>('GET', '/api/orders/' + encodeURIComponent(id) + '/history');
        if (sequence === historySequence) patchState(state, {events});
      } catch (err) {
        if (sequence === historySequence) patchState(state, {historyError: reason(err)});
      } finally {
        if (sequence === historySequence) patchState(state, {historyBusy: false});
      }
    }

    async function evidence(orderId: string, candidate: File | null) {
      const file = validateFile(candidate);
      const path = '/api/orders/' + encodeURIComponent(orderId) + '/evidence';
      if (uploaded?.orderId !== orderId || uploaded?.file !== file) {
        const ticket = await session.api<{evidenceId: string; url: string; fields: Record<string, string>}>(
          'POST', path, {contentType: file.type, size: file.size});
        const target = new URL(ticket.url);
        if (target.protocol !== 'https:') throw new Error('No se pudo validar el destino del archivo.');
        const data = new FormData();
        for (const [name, value] of Object.entries(ticket.fields)) data.append(name, value);
        data.append('file', file);
        const result = await fetch(target, {method: 'POST', body: data, credentials: 'omit', referrerPolicy: 'no-referrer'});
        if (!result.ok) throw new Error('La carga no terminó. Conserva el archivo y vuelve a intentar.');
        uploaded = {orderId, file, evidenceId: ticket.evidenceId, confirmed: false};
      }
      if (!uploaded.confirmed) {
        await session.api('POST', path + '/' + encodeURIComponent(uploaded.evidenceId) + '/confirm', {});
        uploaded.confirmed = true;
      }
      return uploaded.evidenceId;
    }

    return {
      select,
      async load(more = false) {
        if (more && !state.cursor()) return;
        await run(async () => {
          const previous = more ? state.orders() : [];
          const path = '/api/orders' + (more ? '?cursor=' + encodeURIComponent(state.cursor()!) : '');
          const page = await session.api<Page<{orders: Order[]}>>('GET', path);
          const orders = [...new Map([...previous, ...page.orders].map(order => [order.id, order])).values()];
          patchState(state, {orders, cursor: page.nextCursor ?? null, loaded: true});
          if (state.selected() && !orders.some(o => o.id === state.selected())) await select(null);
        });
      },
      create(body: {client: string; service: string; address: string}) {
        return run(async () => { await mutate('/api/orders', body); patchState(state, {notice: 'Orden creada.'}); });
      },
      assign(order: Order, getAssignment: () => {unitId: string; startsAt: string; endsAt: string}) {
        return run(async () => {
          await mutate('/api/orders/' + encodeURIComponent(order.id) + '/assign', {expectedVersion: order.version, ...getAssignment()});
          patchState(state, {notice: 'Unidad asignada.'});
        });
      },
      transition(order: Order, to: 'in_progress' | 'completed' | 'cancelled', file: File | null = null) {
        return run(async () => {
          const proof = to === 'completed' ? {evidenceId: await evidence(order.id, file)} : {};
          await mutate('/api/orders/' + encodeURIComponent(order.id) + '/transition', {expectedVersion: order.version, to, ...proof});
          if (to === 'completed') uploaded = null;
          patchState(state, {notice: to === 'completed' ? 'Visita cerrada con evidencia.' : to === 'cancelled' ? 'Orden cancelada.' : 'Visita iniciada.'});
        });
      },
      openEvidence(order: Order) {
        // Open during the click so the browser does not block the signed URL after the request.
        const tab = window.open('about:blank', '_blank');
        if (tab) tab.opener = null;
        return run(async () => {
          if (!tab) throw new Error('Permite abrir una pestaña para ver la evidencia.');
          try {
            const {url} = await session.api<{url: string}>('GET', '/api/orders/' + encodeURIComponent(order.id) +
              '/evidence/' + encodeURIComponent(order.evidenceId!));
            const target = new URL(url);
            if (target.protocol !== 'https:') throw new Error('No se pudo consultar el archivo.');
            tab.location.replace(target.href);
          } catch (err) {
            tab.close();
            throw err;
          }
        });
      }
    };
  })
);
