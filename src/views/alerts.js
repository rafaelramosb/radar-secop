// Alertas: búsquedas guardadas y bandeja de avisos.
import { sb, fn, q } from '../lib/supa.js';
import { state, refreshCounts } from '../lib/store.js';
import { $, $$, esc, toast, toastError, busy, fmtDateTime, ago, confirmDialog, icon } from '../lib/ui.js';
import { wireCards } from './cards.js';

const KIND = { match: ['Coincidencia de alerta', 'acc'], profile: ['Afín a tu perfil', 'ok'], analysis: ['Análisis', 'warn'], deadline: ['Cierre próximo', 'bad'], system: ['Aviso', ''] };
const FILTERS = [['all', 'Todos'], ['unread', 'Sin leer'], ['match', 'Alertas'], ['profile', 'Perfil'], ['analysis', 'Análisis'], ['deadline', 'Cierres']];

function describe(p) {
  const parts = [];
  if (p.q) parts.push('«' + p.q + '»');
  if (p.city) parts.push('ciudad ' + p.city);
  if (p.entity) parts.push('entidad ' + p.entity);
  if (p.department) parts.push(p.department);
  if (p.mode) parts.push(p.mode);
  if (p.unspsc) parts.push('UNSPSC ' + p.unspsc);
  if (p.min) parts.push('desde $' + Number(p.min).toLocaleString('es-CO'));
  if (p.max) parts.push('hasta $' + Number(p.max).toLocaleString('es-CO'));
  if (p.services === '1') parts.push('prestación de servicios');
  return parts.join(' · ') || 'Todos los procesos vigentes';
}

export async function render(view) {
  let filter = 'all';
  view.innerHTML = `<div class="page-head"><h1>Alertas</h1><p>Radar revisa tus búsquedas cada hora contra los procesos vigentes de SECOP II y deja aquí las coincidencias nuevas, los candidatos afines a tu catálogo, los resultados de análisis y los cierres próximos de lo que sigues.</p></div>
  <section class="panel stack">
    <div class="row"><h2 style="font-size:18px">Mis búsquedas</h2><span class="badge" id="a-nrules"></span><span class="spacer"></span><button class="btn pri" id="a-scan" type="button">Consultar alertas ahora</button></div>
    <div id="a-rules" class="stack"></div>
    <p class="small muted">Para crear una alerta, ejecuta una búsqueda en <a href="#/explorar">Explorar procesos</a>, <a href="#/para-mi-perfil">Para mi perfil</a> o <a href="#/servicios">Servicios profesionales</a> y pulsa «Crear alerta». Máximo 10.</p>
  </section>
  <section class="panel stack" style="margin-top:14px;padding:0">
    <div class="row" style="padding:14px 16px 0"><h2 style="font-size:18px">Bandeja</h2><span class="spacer"></span><button class="btn sm" id="a-readall" type="button">Marcar todo como leído</button></div>
    <div class="row" style="padding:0 16px"><div class="seg" id="a-seg">${FILTERS.map(([k, v]) => `<button type="button" data-f="${k}" aria-pressed="${k === filter}">${v}</button>`).join('')}</div></div>
    <div id="a-inbox"></div>
  </section>`;

  async function paintRules() {
    const rules = await q(sb.from('alert_rules').select('*').order('created_at'));
    if (!$('#a-rules')) return;
    $('#a-nrules').textContent = `${rules.length}/10`;
    $('#a-rules').innerHTML = rules.length ? rules.map((r) => `<div class="row" style="border:1px solid var(--line);border-radius:var(--r);padding:10px 12px">
        <div style="flex:1;min-width:220px"><b>${esc(r.name)}</b> ${r.enabled ? '<span class="tag ok">Activa</span>' : '<span class="tag">Pausada</span>'}${r.only_affinity ? ' <span class="tag acc">Solo afines</span>' : ''}
        <div class="small muted" style="overflow-wrap:anywhere">${esc(describe(r.params || {}))}</div>
        <div class="small muted">Última consulta: ${r.last_run_at ? esc(fmtDateTime(new Date(r.last_run_at))) + ' · ' + r.last_count + ' coincidencias' : 'pendiente'}</div></div>
        <button class="btn sm" type="button" data-toggle="${r.id}" data-on="${r.enabled}">${r.enabled ? 'Pausar' : 'Activar'}</button>
        <button class="btn sm danger" type="button" data-del="${r.id}">Eliminar</button></div>`).join('') : '<p class="muted">No tienes búsquedas guardadas.</p>';
    for (const b of $$('[data-toggle]', view)) b.onclick = (e) => busy(e.currentTarget, async () => { await q(sb.from('alert_rules').update({ enabled: b.dataset.on !== 'true' }).eq('id', b.dataset.toggle)); paintRules(); });
    for (const b of $$('[data-del]', view)) b.onclick = async () => { if (!(await confirmDialog({ title: 'Eliminar alerta', body: 'La búsqueda deja de revisarse. Los avisos ya recibidos se conservan.', confirmText: 'Eliminar', danger: true }))) return; try { await q(sb.from('alert_rules').delete().eq('id', b.dataset.del)); paintRules(); toast('Alerta eliminada'); } catch (e) { toastError(e); } };
  }

  async function paintInbox() {
    let query = sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(200);
    if (filter === 'unread') query = query.is('read_at', null); else if (filter !== 'all') query = query.eq('kind', filter);
    const items = await q(query);
    const box = $('#a-inbox');
    if (!box) return;
    if (!items.length) { box.innerHTML = `<div class="empty" style="border:0"><p>${filter === 'all' ? 'Sin avisos todavía. Crea una alerta o pulsa «Consultar alertas ahora».' : 'Nada en este filtro.'}</p></div>`; return; }
    inboxRows.clear(); items.filter((n) => n.payload?.row?.id_del_proceso).forEach((n) => inboxRows.set(n.payload.row.id_del_proceso, n.payload.row));
    box.innerHTML = items.map((n) => { const [l, k] = KIND[n.kind] || [n.kind, '']; return `<div class="inbox-item ${n.read_at ? '' : 'unread'}" data-n="${n.id}">
      <span class="tag ${k}">${esc(l)}</span>
      <div style="min-width:0"><h3>${n.process_id ? `<a href="#/proceso/${encodeURIComponent(n.process_id)}" data-open="${esc(n.process_id)}" data-read="${n.id}" style="color:inherit">${esc(n.title)}</a>` : esc(n.title)}</h3><p class="small muted" style="overflow-wrap:anywhere">${esc(n.body)}</p></div>
      <div class="stack" style="gap:4px;justify-items:end"><span class="small muted">${esc(ago(n.created_at))}</span>${n.read_at ? '' : `<button class="btn sm ghost" type="button" data-markread="${n.id}">Marcar leído</button>`}</div></div>`; }).join('');
  }

  const inboxRows = new Map();
  const inbox = $('#a-inbox');
  wireCards(inbox, inboxRows);
  inbox.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-read],[data-markread]'); if (!t) return;
    const id = t.dataset.read || t.dataset.markread;
    try { await q(sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id)); refreshCounts(); if (t.dataset.markread) paintInbox(); else t.closest('.inbox-item')?.classList.remove('unread'); } catch { /* sin efecto */ }
  });

  for (const b of $$('[data-f]', view)) b.onclick = () => { filter = b.dataset.f; $$('[data-f]', view).forEach((x) => x.setAttribute('aria-pressed', x === b)); paintInbox().catch(toastError); };
  $('#a-scan').onclick = (e) => busy(e.currentTarget, async () => { const r = await fn('sync-secop', { action: 'scan' }); toast(`Consulta lista · ${r.newNotifications} avisos nuevos sobre ${r.openProcesses.toLocaleString('es-CO')} procesos vigentes`); await Promise.all([paintRules(), paintInbox()]); refreshCounts(); });
  $('#a-readall').onclick = (e) => busy(e.currentTarget, async () => { await q(sb.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)); await paintInbox(); refreshCounts(); toast('Bandeja al día'); });
  await Promise.all([paintRules(), paintInbox()]).catch(toastError);
  void icon; void state;
}
