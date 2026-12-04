import {provideHttpClient} from '@angular/common/http';
import {provideHttpClientTesting, HttpTestingController} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {Session} from './session';

describe('Inicio con Cognito', () => {
  let session: Session, http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    session = TestBed.inject(Session);
    http = TestBed.inject(HttpTestingController);
    history.replaceState({}, '', '/auth/callback?code=example&state=matching');
  });
  afterEach(() => {http.verify(); sessionStorage.clear(); history.replaceState({}, '', '/');});

  it('rechaza un estado incorrecto antes del intercambio y limpia la URL', async () => {
    sessionStorage.setItem('trazavisita.oauth.pkce', JSON.stringify({state:'other', verifier:'proof', started:Date.now()}));
    await session.finishLogin();
    expect(session.member()).toBeNull();
    expect(session.error()).toContain('iniciar sesión');
    expect(location.search).toBe('');
    expect(sessionStorage.length).toBe(0);
  });

  it('intercambia el código una vez y autoriza la UI mediante membresía del backend', async () => {
    sessionStorage.setItem('trazavisita.oauth.pkce', JSON.stringify({state:'matching', verifier:'proof', started:Date.now()}));
    const result = session.finishLogin();
    http.expectOne('/app-config.json').flush({clientId:'example', cognitoDomain:'https://example.test'});
    await new Promise(resolve => setTimeout(resolve, 0));
    const exchange = http.expectOne('https://example.test/oauth2/token');
    expect(new URLSearchParams(exchange.request.body).get('code_verifier')).toBe('proof');
    exchange.flush({access_token:'synthetic', token_type:'Bearer', expires_in:3600});
    await new Promise(resolve => setTimeout(resolve, 0));
    const access = http.expectOne('/api/session');
    expect(access.request.headers.get('Authorization')).toBe('Bearer synthetic');
    access.flush({sub:'operator-1', role:'operator', organizationId:'test-org', unitIds:['A']});
    await result;
    expect(session.member()?.role).toBe('operator');
    expect(sessionStorage.length).toBe(0);
  });
});
