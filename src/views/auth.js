// Ingreso, registro y recuperación de contraseña.
import { sb, fn } from '../lib/supa.js';
import { $, esc, LOGO, toast } from '../lib/ui.js';

export function renderAuth(root, mode = 'login') {
  document.title = 'Radar SECOP · Ingresar';
  root.innerHTML = `
  <div class="auth">
    <section class="auth-art">
      <svg class="auth-sweep" viewBox="0 0 400 400" aria-hidden="true"><g fill="none" stroke="#fff" stroke-width="2"><circle cx="200" cy="200" r="190"/><circle cx="200" cy="200" r="130"/><circle cx="200" cy="200" r="70"/></g><path d="M200 200L360 90" stroke="#FFD23F" stroke-width="6" stroke-linecap="round"/></svg>
      <div class="row" style="gap:12px">${LOGO.replace('viewBox', 'width="40" height="40" viewBox')}<b style="font:800 20px var(--display);font-stretch:118%">Radar SECOP</b></div>
      <div class="stack" style="gap:18px">
        <h1>Encuentra los procesos de SECOP II que sí puedes ganar.</h1>
        <p>Radar consulta el conjunto oficial de Datos Abiertos, prioriza los procesos según tu catálogo de productos y servicios, y te ayuda a revisar el pliego antes de preparar la oferta.</p>
        <ul>
          <li>Procesos vigentes filtrados por objeto, entidad, ciudad, modalidad, UNSPSC y presupuesto.</li>
          <li>Afinidad explicada frente a tu catálogo y alertas diarias de procesos nuevos.</li>
          <li>Lectura del pliego con requisitos citados, cumplimiento acreditado e informe Word.</li>
        </ul>
      </div>
      <p class="small" style="opacity:.75">La oferta se presenta siempre en SECOP II con tu usuario de proveedor. Radar no pide ni guarda tus credenciales de SECOP.</p>
    </section>
    <section class="auth-form">
      <form id="auth-form" novalidate>
        <div><h2 id="auth-title" style="font-size:26px"></h2><p class="muted" id="auth-sub" style="margin-top:6px"></p></div>
        <label class="f" id="f-name">Nombre o empresa<input type="text" id="a-name" autocomplete="organization" maxlength="120"></label>
        <label class="f">Correo<input type="email" id="a-email" autocomplete="email" required maxlength="254"></label>
        <label class="f" id="f-pass">Contraseña<input type="password" id="a-pass" autocomplete="current-password" minlength="10" maxlength="72"><span class="hint" id="pass-hint"></span></label>
        <button class="btn pri" type="submit" id="a-submit"></button>
        <div class="row small" style="justify-content:space-between"><a href="#" id="a-switch"></a><a href="#" id="a-forgot">Olvidé mi contraseña</a></div>
        <p class="small muted" id="a-msg" role="alert"></p>
      </form>
    </section>
  </div>`;
  const set = (m) => {
    mode = m;
    $('#auth-title').textContent = { login: 'Ingresa a tu cuenta', signup: 'Crea tu cuenta', reset: 'Recupera tu contraseña' }[m];
    $('#auth-sub').textContent = { login: 'Usa el correo y la contraseña de Radar.', signup: 'Gratis. Configura tu perfil en dos minutos.', reset: 'Te enviaremos un enlace para elegir una nueva contraseña.' }[m];
    $('#f-name').hidden = m !== 'signup';
    $('#f-pass').hidden = m === 'reset';
    $('#a-pass').autocomplete = m === 'signup' ? 'new-password' : 'current-password';
    $('#pass-hint').textContent = m === 'signup' ? 'Mínimo 10 caracteres, con letras y números.' : '';
    $('#a-submit').textContent = { login: 'Ingresar', signup: 'Crear cuenta', reset: 'Enviar enlace' }[m];
    $('#a-switch').textContent = m === 'login' ? '¿No tienes cuenta? Regístrate' : 'Ya tengo cuenta';
    $('#a-forgot').hidden = m !== 'login';
    $('#a-msg').textContent = '';
  };
  set(mode);
  $('#a-switch').onclick = (e) => { e.preventDefault(); set(mode === 'login' ? 'signup' : 'login'); };
  $('#a-forgot').onclick = (e) => { e.preventDefault(); set('reset'); };
  $('#auth-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#a-submit'); const msg = $('#a-msg');
    const email = $('#a-email').value.trim(); const password = $('#a-pass').value;
    msg.textContent = '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Escribe un correo válido.'; return; }
    btn.disabled = true; const label = btn.textContent; btn.textContent = 'Un momento…';
    try {
      if (mode === 'reset') {
        await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + '#/cuenta' });
        msg.textContent = 'Si el correo está registrado, recibirás un enlace para cambiar la contraseña.';
        return;
      }
      if (mode === 'signup') {
        await fn('signup', { email, password, name: $('#a-name').value.trim() }, { auth: false });
        toast('Cuenta creada. Bienvenido a Radar SECOP.');
      }
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error(/Invalid login/i.test(error.message) ? 'Correo o contraseña incorrectos.' : error.message);
      if (mode === 'signup') location.hash = '#/mi-perfil';
    } catch (err) {
      msg.innerHTML = esc(err.message || err);
    } finally { btn.disabled = false; btn.textContent = label; }
  };
}
