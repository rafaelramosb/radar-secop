// Radar SECOP · arranque, sesión, navegación y diseño general.
import './styles.css';
import { sb } from './lib/supa.js';
import { state, loadSession, onChange, refreshCounts } from './lib/store.js';
import { $, $$, esc, icon, LOGO, toastError } from './lib/ui.js';
import { renderAuth } from './views/auth.js';
import { openProcess } from './views/sheet.js';

const ROUTES = {
  inicio: { title: 'Inicio', icon: 'home', load: () => import('./views/home.js') },
  explorar: { title: 'Explorar procesos', icon: 'search', load: () => import('./views/search.js'), mode: 'explore' },
  'para-mi-perfil': { title: 'Para mi perfil', icon: 'target', load: () => import('./views/search.js'), mode: 'profile' },
  servicios: { title: 'Servicios profesionales', icon: 'brief', load: () => import('./views/search.js'), mode: 'services' },
  seguimiento: { title: 'Mi seguimiento', icon: 'star', load: () => import('./views/tracking.js') },
  alertas: { title: 'Alertas', icon: 'bell', load: () => import('./views/alerts.js'), badge: 'unread' },
  'mi-perfil': { title: 'Mi perfil', icon: 'user', load: () => import('./views/profile.js') },
  analisis: { title: 'Análisis de viabilidad', icon: 'doc', load: () => import('./views/analysis.js'), badge: 'activeCases' },
  historial: { title: 'Historial SECOP', icon: 'brief', load: () => import('./views/history.js') },
  cuenta: { title: 'Mi cuenta', icon: 'key', load: () => import('./views/account.js') },
  guia: { title: 'Guía SECOP', icon: 'book', load: () => import('./views/guide.js') },
  recibir: { title: 'Enviar a Radar', icon: 'upload', load: () => import('./views/receive.js') },
};
const NAV = [
  ['Oportunidades', ['inicio', 'explorar', 'para-mi-perfil', 'servicios']],
  ['Mi trabajo', ['seguimiento', 'alertas', 'analisis', 'historial']],
  ['Configuración', ['mi-perfil', 'cuenta', 'guia']],
];
const TABS = ['inicio', 'explorar', 'para-mi-perfil', 'alertas', 'analisis'];

const app = document.getElementById('app');
let current = null;
let renderToken = 0;

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [route, ...rest] = h.split('/');
  return { route: ROUTES[route] ? route : (route === 'proceso' ? 'proceso' : 'inicio'), arg: decodeURIComponent(rest.join('/') || '') };
}

function shell() {
  const navLink = (key) => {
    const r = ROUTES[key];
    return `<a href="#/${key}" data-route="${key}">${icon(r.icon)}<span>${esc(r.title)}</span>${r.badge ? `<span class="badge" data-badge="${r.badge}" hidden></span>` : ''}</a>`;
  };
  app.innerHTML = `
  <div class="shell">
    <aside class="side" id="side">
      <a class="brand" href="#/inicio">${LOGO}<div><b>Radar SECOP</b><span>Contratación pública a tu medida</span></div></a>
      <nav class="nav" aria-label="Secciones">${NAV.map(([sec, keys]) => `<div class="nav-sec">${sec}</div>${keys.map(navLink).join('')}`).join('')}</nav>
      <div class="side-foot"><span id="side-user" class="small"></span><span class="small">Datos: SECOP II · Datos Abiertos Colombia</span></div>
    </aside>
    <header class="topbar"><button class="icon-btn menu-btn" id="menu-btn" aria-label="Abrir menú">${icon('menu')}</button><a class="brand" href="#/inicio">${LOGO}<div><b>Radar SECOP</b></div></a></header>
    <main class="main" id="view" tabindex="-1"></main>
    <nav class="tabbar" aria-label="Accesos rápidos">${TABS.map((k) => `<a href="#/${k}" data-route="${k}">${icon(ROUTES[k].icon)}<span>${esc(ROUTES[k].title.split(' ')[0] === 'Para' ? 'Mi perfil' : ROUTES[k].title.split(' ')[0])}</span>${ROUTES[k].badge ? `<span class="badge hot" data-badge="${ROUTES[k].badge}" hidden></span>` : ''}</a>`).join('')}</nav>
  </div>`;
  const side = $('#side');
  $('#menu-btn').onclick = () => {
    side.classList.add('open');
    const scrim = document.createElement('div'); scrim.className = 'scrim';
    scrim.onclick = () => { side.classList.remove('open'); scrim.remove(); };
    document.body.appendChild(scrim);
    side.addEventListener('click', (e) => { if (e.target.closest('a')) { side.classList.remove('open'); scrim.remove(); } }, { once: true });
  };
  paintBadges();
}

function paintBadges() {
  for (const el of $$('[data-badge]')) {
    const n = state[el.dataset.badge] || 0;
    el.textContent = n > 99 ? '99+' : String(n); el.hidden = !n;
    // Las ofertas por aprobar resaltan la bandeja de análisis.
    const hot = el.dataset.badge === 'unread' ? n > 0 : el.dataset.badge === 'activeCases' && state.pendingApproval > 0;
    el.classList.toggle('hot', hot);
    if (el.dataset.badge === 'activeCases') el.title = state.pendingApproval ? `${state.pendingApproval} oferta(s) por aprobar` : 'Casos activos';
  }
  const u = $('#side-user'); if (u && state.user) u.textContent = state.user.email;
}

// El evento hashchange puede llegar después de que el arranque ya dibujó ese mismo hash
// (por ejemplo, tras el registro): no se vuelve a dibujar para no perder lo que se está editando.
let renderedHash = null;
async function route() {
  if (!state.user) return;
  if (location.hash === renderedHash) return;
  renderedHash = location.hash;
  const { route: key, arg } = parseHash();
  if (key === 'proceso') {
    if (!current) await renderRoute('inicio');
    openProcess(arg);
    return;
  }
  await renderRoute(key);
}

// Una misma sección pedida dos veces a la vez (hashchange + arranque de sesión) se dibuja una sola vez:
// dos render concurrentes mezclarían manejadores de eventos de distintas instancias.
let inflight = null;
function renderRoute(key) {
  if (inflight?.key === key) return inflight.promise;
  const promise = doRender(key).finally(() => { if (inflight?.promise === promise) inflight = null; });
  inflight = { key, promise };
  return promise;
}

async function doRender(key) {
  const r = ROUTES[key];
  const token = ++renderToken;
  current = key;
  for (const a of $$('[data-route]')) { if (a.dataset.route === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  document.title = `${r.title} · Radar SECOP`;
  const view = $('#view');
  view.innerHTML = '<div class="stack"><div class="skeleton"></div><div class="skeleton"></div></div>';
  try {
    const mod = await r.load();
    if (token !== renderToken) return;
    await mod.render(view, { mode: r.mode, key });
    view.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    try { sessionStorage.removeItem('radar:reloaded'); } catch { /* sin almacenamiento */ }
  } catch (e) {
    console.error(e);
    // Tras publicar una versión nueva, los fragmentos de la anterior ya no existen: se recarga una vez.
    if (/dynamically imported module|Importing a module script failed|error loading dynamically/i.test(String(e?.message || e))) {
      let tried = false; try { tried = sessionStorage.getItem('radar:reloaded') === '1'; sessionStorage.setItem('radar:reloaded', '1'); } catch { /* sin almacenamiento */ }
      if (!tried) { location.reload(); return; }
    }
    view.innerHTML = `<div class="empty"><h2>No se pudo abrir esta sección</h2><p>${esc(e.message || e)}</p><button class="btn pri" type="button" id="view-reload">Recargar</button></div>`;
    $('#view-reload', view)?.addEventListener('click', () => location.reload());
    return;
  }
}

// Vite avisa cuando un fragmento de la versión anterior ya no existe (se publicó una nueva): recarga una vez.
window.addEventListener('vite:preloadError', (ev) => {
  let tried = false; try { tried = sessionStorage.getItem('radar:reloaded') === '1'; sessionStorage.setItem('radar:reloaded', '1'); } catch { /* sin almacenamiento */ }
  if (!tried) { ev.preventDefault(); location.reload(); }
});

// Supabase puede emitir SIGNED_IN más de una vez (inicio, foco de pestaña, otra pestaña):
// se arranca una sola vez por usuario para no redibujar y borrar lo que el usuario está escribiendo.
let starting = null;
async function start(session) {
  if (!session) { starting = null; renderedHash = null; state.user = null; current = null; renderAuth(app); return; }
  if (starting?.uid === session.user.id) return starting.promise;
  if (state.user?.id === session.user.id && state.ready) return;
  const run = (async () => {
    shell();
    try { await loadSession(session.user); } catch (e) { toastError(e); }
    await route();
  })();
  starting = { uid: session.user.id, promise: run };
  return run;
}

onChange(paintBadges);
window.addEventListener('hashchange', route);
// Pulsar el enlace de la sección en la que ya estás la vuelve a cargar (datos frescos).
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-route]');
  if (a && a.getAttribute('href') === location.hash) { e.preventDefault(); renderedHash = null; route(); }
});
// Cerrar la ficha de un proceso refresca la sección para reflejar decisiones, análisis y ofertas.
window.addEventListener('radar:sheet-closed', () => {
  const key = location.hash.replace(/^#\/?/, '').split('/')[0];
  if (['analisis', 'seguimiento', 'inicio'].includes(key)) { renderedHash = null; route(); }
});
setInterval(() => { if (state.user && document.visibilityState === 'visible') refreshCounts().catch(() => {}); }, 60000);

sb.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT') { state.ready = false; start(null); }
  else if (event === 'SIGNED_IN' && session) start(session);
  else if (event === 'PASSWORD_RECOVERY') location.hash = '#/cuenta';
});
sb.auth.getSession().then(({ data }) => start(data.session));
