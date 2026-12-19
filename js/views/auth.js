import { html, icon, raw } from '../core/html.js';
import { on } from '../core/actions.js';
import { go } from '../core/router.js';
import { logoSVG } from '../ui/logo.js';
import { mascotSVG } from '../ui/mascot.js';
import { signIn, signUp, continueAsGuest, signInWithGoogle, resetPassword, googleAvailable, mode } from '../services/auth.js';
import { toast } from '../ui/shell.js';

export async function render(root, params) {
  let tab = params.mode === 'signup' ? 'signup' : 'signin', busy = false, error = '';
  const draw = () => {
    const up = tab === 'signup';
    root.innerHTML = String(html`<div class="auth-wrap"><main class="auth-card" id="main">
      <div class="row" style="justify-content:space-between"><span class="brand">${logoSVG(40)}<span>Zenkraft</span></span><span class="mascot-slot">${mascotSVG('idle', 54)}</span></div>
      <div><h1 style="font-size:1.7rem">${up ? 'Create your account' : 'Welcome back'}</h1><p class="muted">${up ? 'Your plans and progress are saved, so you can stop and pick up any time.' : 'Pick up where you left off.'}</p></div>
      <div class="seg" role="group" aria-label="Account"><button type="button" data-action="auth-tab" data-tab="signin" aria-pressed="${!up}">Sign in</button><button type="button" data-action="auth-tab" data-tab="signup" aria-pressed="${up}">Create account</button></div>
      <form class="stack" data-submit="auth-submit" novalidate style="--gap:.9rem">
        ${up ? html`<div class="field"><label for="a-name">First name</label><input class="input" id="a-name" name="name" autocomplete="given-name" required></div>` : ''}
        <div class="field"><label for="a-email">Email</label><input class="input" id="a-email" name="email" type="email" autocomplete="email" required></div>
        <div class="field"><label for="a-pw">Password</label><input class="input" id="a-pw" name="pw" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" required minlength="8" aria-describedby="a-pwh">${up ? html`<span class="hint-text" id="a-pwh">At least 8 characters.</span>` : html`<span id="a-pwh"></span>`}</div>
        <div role="alert" class="notice warn" ${error ? '' : raw('hidden')}>${icon('info')}<span>${error}</span></div>
        <button class="btn" type="submit" ${busy ? raw('disabled') : ''}>${busy ? 'One moment…' : up ? 'Create account' : 'Sign in'}</button>
        ${!up ? html`<button class="btn quiet sm" type="button" data-action="auth-reset">Forgot your password?</button>` : ''}
      </form>
      <div class="divider">or</div>
      <div class="stack" style="--gap:.6rem">
        ${googleAvailable() ? html`<button class="btn secondary" data-action="auth-google">Continue with Google</button>` : ''}
        <button class="btn secondary" data-action="auth-guest">Try it as a guest</button>
      </div>
      <p class="hint-text">${mode() === 'firebase' ? 'Your data is stored in your private cloud account.' : 'On this setup, your account and learning data are stored on this device only. Nothing is uploaded except the material you choose to turn into a plan.'}</p>
    </main></div>`);
    root.querySelector(up ? '#a-name' : '#a-email')?.focus();
  };
  const run = async (fn) => { busy = true; error = ''; draw(); try { await fn(); go('/home'); } catch (e) { busy = false; error = e.friendly ? e.message : 'Something did not work. Please try again.'; if (!e.friendly) console.error(e); draw(); } };
  on('auth-tab', (el) => { tab = el.dataset.tab; error = ''; draw(); });
  on('auth-submit', (f) => { const d = Object.fromEntries(new FormData(f)); run(() => (tab === 'signup' ? signUp(d.name || '', d.email || '', d.pw || '') : signIn(d.email || '', d.pw || ''))); });
  on('auth-guest', () => run(continueAsGuest));
  on('auth-google', () => run(signInWithGoogle));
  on('auth-reset', async () => { const em = root.querySelector('#a-email').value; try { await resetPassword(em); toast('If that email has an account, a reset link is on its way.'); } catch (e) { error = e.message; draw(); } });
  draw();
}
