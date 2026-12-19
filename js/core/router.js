// Hash router: #/home, #/plan/:id, #/session/:id/:concept? ...
import { set, state } from './store.js';
const ROUTES = [
  ['home', /^\/?(home)?$/], ['learning', /^\/learning$/], ['create', /^\/create(?:\/([^/]+))?$/, ['planId']], ['library', /^\/library$/],
  ['progress', /^\/progress(?:\/([^/]+))?$/, ['planId']], ['settings', /^\/settings$/], ['auth', /^\/auth(?:\/(signup|signin))?$/, ['mode']],
  ['plan', /^\/plan\/([^/]+)$/, ['planId']], ['session', /^\/session\/([^/]+)(?:\/([^/]+))?$/, ['planId', 'conceptId']],
];
let guard = null;
export const setGuard = (f) => { guard = f; };
export function parse(hash = location.hash) {
  const path = hash.replace(/^#/, '').split('?')[0] || '/home';
  for (const [name, re, keys = []] of ROUTES) {
    const m = path.match(re);
    if (m) return { name, params: Object.fromEntries(keys.map((k, i) => [k, m[i + 1] ? decodeURIComponent(m[i + 1]) : undefined])), path };
  }
  return { name: 'home', params: {}, path: '/home' };
}
export const go = (path) => { location.hash = '#' + path; };
export function start(render) {
  const run = async () => {
    let r = parse();
    if (guard) { const redirect = await guard(r); if (redirect) { if (redirect !== r.path) { go(redirect); return; } } }
    set({ route: r });
    await render(r);
  };
  addEventListener('hashchange', run);
  return run();
}
export const current = () => state.route;
