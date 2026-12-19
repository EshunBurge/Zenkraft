const c = window.ZENKRAFT_CONFIG || {};
export const config = {
  apiBase: String(c.apiBase || '').replace(/\/$/, ''),
  firebase: c.firebase && c.firebase.apiKey ? c.firebase : null,
  get staticHost() { return /github\.io$/.test(location.hostname) && !this.apiBase; },
};
