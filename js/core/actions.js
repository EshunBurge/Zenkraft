// Event delegation: elements declare data-action="name"; modules register handlers once.
const handlers = new Map();
export const on = (name, fn) => handlers.set(name, fn);
export function install(root = document) {
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    const fn = handlers.get(el.dataset.action);
    if (fn) { if (el.tagName === 'A' && !el.dataset.native) e.preventDefault(); fn(el, e); }
  });
  root.addEventListener('submit', (e) => {
    const f = e.target.closest('form[data-submit]');
    if (!f) return;
    e.preventDefault();
    const fn = handlers.get(f.dataset.submit);
    if (fn) fn(f, e);
  });
  root.addEventListener('change', (e) => {
    const el = e.target.closest('[data-change]');
    const fn = el && handlers.get(el.dataset.change);
    if (fn) fn(el, e);
  });
  root.addEventListener('input', (e) => {
    const el = e.target.closest('[data-input]');
    const fn = el && handlers.get(el.dataset.input);
    if (fn) fn(el, e);
  });
  root.addEventListener('keydown', (e) => {
    const el = e.target.closest('[data-keys]');
    const fn = el && handlers.get(el.dataset.keys);
    if (fn) fn(el, e);
  });
}
