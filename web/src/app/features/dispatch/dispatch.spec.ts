import {TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {HttpErrorResponse} from '@angular/common/http';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {Dispatch} from './dispatch';
import {Member, Session} from './session';
import {Order, schedule} from './orders';

const requested: Order = {id: 'one', client: 'Cliente A', service: 'Instalación', address: 'Sitio A', status: 'requested', version: 1};
const second: Order = {...requested, id: 'two', service: 'Inspección'};
function render(role: 'coordinator' | 'operator', api: (...args: any[]) => Promise<any>) {
  TestBed.configureTestingModule({imports: [Dispatch], providers: [{provide: Session, useValue: {
    member: signal<Member>({sub: 'synthetic', organizationId: 'example', role, unitIds: ['U-1']}), api
  }}]});
  return TestBed.createComponent(Dispatch);
}
afterEach(() => {vi.unstubAllGlobals();});

describe('Agenda de visitas', () => {
  it('conserva la asignación cuando otra orden ya ocupa el horario', async () => {
    const api = vi.fn(async (method: string, path: string, body?: any, key?: string) => {
      if (method === 'GET' && path === '/api/orders') return {orders: [requested, second]};
      if (path.endsWith('/history')) return {events: []};
      if (path.endsWith('/assign')) {
        expect(body).toEqual({expectedVersion: 1, ...schedule('U-1', '2026-05-04T09:00', '2026-05-04T09:30')});
        expect(key).toBeTruthy();
        throw new HttpErrorResponse({status: 409, error: {error: 'UNIT_BUSY'}});
      }
      throw new Error('Petición inesperada');
    });
    const fixture = render('coordinator', api);
    const page = fixture.componentInstance;
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Instalación');
    expect(fixture.nativeElement.textContent).toContain('Inspección');
    page.select('two');
    page.assignment = {unitId: 'U-1', starts: '2026-05-04T09:00', ends: '2026-05-04T09:30'};
    page.assign();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('input[name="unit"]').value).toBe('U-1');
    expect(fixture.nativeElement.textContent).toContain('ya tiene otra visita');
  });

  it('omite el alta al operador y cierra su visita después de confirmar la carga', async () => {
    const visiting: Order = {...requested, status: 'in_progress', version: 3};
    const events: string[] = [];
    const api = vi.fn(async (method: string, path: string, body?: any) => {
      if (path === '/api/orders') return {orders: [visiting]};
      if (path.endsWith('/history')) return {events: []};
      if (path.endsWith('/evidence')) {
        expect(body).toEqual({contentType: 'image/png', size: 1});
        events.push('prepare'); return {url: 'https://example.test/upload', fields: {key: 'example'}, evidenceId: 'proof'};
      }
      if (path.endsWith('/proof/confirm')) {events.push('confirm'); return {evidenceId: 'proof'};}
      if (path.endsWith('/transition')) {
        events.push('close');
        expect(body).toEqual({expectedVersion: 3, evidenceId: 'proof', to: 'completed'});
        return {order: {...visiting, status: 'completed', version: 4, evidenceId: 'proof'}};
      }
      throw new Error('Petición inesperada');
    });
    vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
      events.push('upload');
      expect([...options.body.keys()]).toEqual(['key', 'file']);
      expect(options.credentials).toBe('omit');
      return {ok: true};
    }));
    const fixture = render('operator', api);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).not.toContain('Nueva orden');
    const page = fixture.componentInstance;
    await page.store.transition(visiting, 'completed', new File(['x'], 'sintetica.png', {type: 'image/png'}));
    expect(events).toEqual(['prepare','upload','confirm','close']);
    expect(page.store.orders()[0].status).toBe('completed');
  });

  it('reutiliza la misma clave al repetir un alta tras una respuesta perdida', async () => {
    let fail = true;
    const keys: string[] = [];
    const api = vi.fn(async (method, path, _body, key) => {
      if (method === 'GET') return path.endsWith('/history') ? {events: []} : {orders: []};
      keys.push(key);
      if (fail) {fail = false; throw new HttpErrorResponse({status: 0});}
      return {order: requested};
    });
    const fixture = render('coordinator', api);
    await fixture.whenStable();
    const page = fixture.componentInstance;
    page.draft = {client: 'A', service: 'Instalación', address: 'Sitio'};
    await page.create();
    expect(page.draft.client).toBe('A');
    await page.create();
    expect(keys.length).toBe(2);
    expect(keys[1]).toBe(keys[0]);
    expect(page.store.selected()).toBe('one');
  });
});
