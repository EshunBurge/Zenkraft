// Thin client for the serverless API. Every failure becomes an Error with { code, recovery, retryable } and nothing is ever faked.
import { config } from './config.js';
import { currentToken } from './auth.js';

export class ApiError extends Error {
  constructor(code, message, recovery = '', retryable = false, status = 0) { super(message); this.code = code; this.recovery = recovery; this.retryable = retryable; this.status = status; }
}

export async function api(name, body, { signal, auth = true, method = 'POST', timeoutMs = 75000 } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (auth) { const t = await currentToken(); if (t) headers.authorization = 'Bearer ' + t; }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  if (signal) signal.addEventListener('abort', () => ctl.abort());
  let res;
  try {
    res = await fetch(`${config.apiBase}/api/${name}`, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body || {}), signal: ctl.signal });
  } catch (e) {
    clearTimeout(timer);
    if (signal?.aborted) throw new ApiError('cancelled', 'Cancelled.', '', false);
    if (!navigator.onLine) throw new ApiError('offline', 'You appear to be offline.', 'Your work is saved. Reconnect and try again.', true);
    throw new ApiError('network', config.staticHost ? 'This site has no server attached, so AI features are unavailable here.' : 'Could not reach the Zenkraft server.',
      config.staticHost ? 'Set apiBase in config.js to your Zenkraft API deployment (see docs/SETUP.md).' : 'Check your connection and try again.', !config.staticHost);
  }
  clearTimeout(timer);
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (res.status === 405 || res.status === 404) throw new ApiError('no_api', 'The Zenkraft API is not available at this address.', 'The site is probably hosted somewhere that cannot run the API. Set apiBase in config.js (see docs/SETUP.md).', false, res.status);
  if (!res.ok || !data || data.ok === false) {
    const e = data?.error || {};
    throw new ApiError(e.code || 'server_error', e.message || `The server returned an error (${res.status}).`, e.recovery || '', !!e.retryable || res.status >= 500, res.status);
  }
  return data;
}

export const health = () => api('health', null, { auth: false, method: 'GET', timeoutMs: 8000 });
