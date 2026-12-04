import {HttpClient, HttpErrorResponse, HttpHeaders} from '@angular/common/http';
import {Injectable, inject, signal} from '@angular/core';
import {firstValueFrom} from 'rxjs';

type Config = {cognitoDomain: string; clientId: string};
type Challenge = {state: string; verifier: string; started: number};
export type Member = {sub: string; organizationId: string; role: 'coordinator' | 'operator'; unitIds: string[]};

const challengeKey = 'trazavisita.oauth.pkce';

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

@Injectable({providedIn: 'root'})
export class Session {
  private readonly http = inject(HttpClient);
  readonly member = signal<Member | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);
  private config?: Config;
  private accessToken?: string;
  private expiresAt = 0;
  private expiryTimer?: ReturnType<typeof setTimeout>;

  private async settings() {
    if (!this.config) {
      const cfg = await firstValueFrom(this.http.get<Config>('/app-config.json'));
      const domain = new URL(cfg.cognitoDomain);
      if (domain.protocol !== 'https:' || domain.username || domain.password || !cfg.clientId) {
        throw new Error('Invalid configuration');
      }
      this.config = {cognitoDomain: domain.origin, clientId: cfg.clientId};
    }
    return this.config;
  }

  async login() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const cfg = await this.settings();
      const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));
      const verifier = random();
      const state = random();
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      sessionStorage.setItem(challengeKey, JSON.stringify({verifier, state, started: Date.now()}));
      const url = new URL('/oauth2/authorize', cfg.cognitoDomain);
      url.search = new URLSearchParams({
        client_id: cfg.clientId, response_type: 'code', scope: 'openid', state,
        redirect_uri: location.origin + '/auth/callback',
        code_challenge_method: 'S256', code_challenge: base64Url(new Uint8Array(hash))
      }).toString();
      location.assign(url.href);
    } catch {
      this.error.set('El acceso aún no está disponible en este ambiente. Vuelve a intentar más tarde.');
    } finally {
      this.busy.set(false);
    }
  }

  async finishLogin() {
    if (location.pathname !== '/auth/callback' || this.busy()) return;
    this.busy.set(true);
    try {
      const query = new URLSearchParams(location.search);
      history.replaceState({}, '', '/');
      const saved = sessionStorage.getItem(challengeKey);
      sessionStorage.removeItem(challengeKey);
      if (!saved || !query.get('code')) throw new Error('Missing callback');
      const pending: Challenge = JSON.parse(saved);
      if (!pending.state || !pending.verifier || !Number.isFinite(pending.started) ||
          pending.state !== query.get('state') || Date.now() - pending.started > 10 * 60_000) {
        throw new Error('Invalid callback');
      }
      const cfg = await this.settings();
      const response = await firstValueFrom(this.http.post<{access_token: string; token_type: string; expires_in: number}>(
        cfg.cognitoDomain + '/oauth2/token',
        new URLSearchParams({grant_type: 'authorization_code', client_id: cfg.clientId,
          code: query.get('code')!, redirect_uri: location.origin + '/auth/callback',
          code_verifier: pending.verifier}).toString(),
        {headers: {'Content-Type': 'application/x-www-form-urlencoded'}}
      ));
      if (response.token_type?.toLowerCase() !== 'bearer' || !response.access_token ||
          !Number.isFinite(response.expires_in) || response.expires_in <= 0) throw new Error('Invalid token');
      this.accessToken = response.access_token;
      this.expiresAt = Date.now() + response.expires_in * 1000;
      const member = await this.api<Member>('GET', '/api/session');
      if (!member.sub || !member.organizationId || !['operator','coordinator'].includes(member.role) ||
          !Array.isArray(member.unitIds)) throw new Error('Invalid membership');
      this.member.set(member);
      this.expiryTimer = setTimeout(() => this.expire(), Math.max(0, this.expiresAt - Date.now()));
    } catch (err) {
      this.clear();
      this.error.set(err instanceof HttpErrorResponse && err.status === 403
        ? 'Tu cuenta aún no tiene una membresía activa. Contacta a tu coordinador.'
        : 'No se pudo completar el acceso. Vuelve a iniciar sesión.');
    } finally {
      this.busy.set(false);
    }
  }

  private clear() {
    clearTimeout(this.expiryTimer);
    this.accessToken = undefined;
    this.expiresAt = 0;
    this.member.set(null);
  }

  private expire() {
    this.clear();
    this.error.set('Tu sesión terminó. Inicia sesión para continuar.');
  }

  logout() {
    this.clear();
    if (!this.config) return;
    const url = new URL('/logout', this.config.cognitoDomain);
    url.search = new URLSearchParams({client_id: this.config.clientId, logout_uri: location.origin + '/'}).toString();
    location.replace(url.href);
  }

  async api<T>(method: 'GET' | 'POST', path: string, body?: unknown, key?: string): Promise<T> {
    if (!path.startsWith('/api/') || !this.accessToken || Date.now() >= this.expiresAt) {
      this.expire();
      throw new Error('Sesión caducada.');
    }
    let headers = new HttpHeaders({Authorization: 'Bearer ' + this.accessToken});
    if (key) headers = headers.set('Idempotency-Key', key);
    try {
      return await firstValueFrom(this.http.request<T>(method, path, {headers, body, transferCache: false}));
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 401) this.expire();
      throw err;
    }
  }
}
