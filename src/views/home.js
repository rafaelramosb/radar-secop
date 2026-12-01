// Inicio: panorama del día, candidatos afines y pendientes.
import { sb, fn, q } from '../lib/supa.js';
import { state, hasCatalog } from '../lib/store.js';
import { $, esc, ago, fmtDateTime } from '../lib/ui.js';
import { profileAffinity } from '../shared/affinity.js';
import { parseCO } from '../shared/secop.js';
import { processCard, wireCards, enrichCards } from './cards.js';
import { loadOpenProcesses } from '../lib/mirror.js';
import { caseState } from '../shared/casestate.js';
import { journey } from '../shared/journey.js';

export async function render(view) {
  const p = state.profile || {};
  const greeting = p.name ? esc(p.name) : esc(state.user.email.split('@')[0]);
  view.innerHTML = `
  <div class="page-head"><div><div class="eyebrow">Inicio</div><h1>Hola, ${greeting}</h1></div><p>Lo vigente en SECOP II hoy, lo que encaja con tu catálogo y lo que tienes pendiente.</p></div>
  <section class="kpis" id="h-kpis"><div><b>…</b><span>Procesos vigentes</span></div><div><b>…</b><span>Afines a tu catálogo</span></div><div><b>…</b><span>Guardados que cierran en 7 días</span></div><div><b>…</b><span>Avisos sin leer</span></div></section>
  <div class="status-line" id="h-sync" style="margin:10px 0 22px"></div>
  ${!hasCatalog() ? `<div class="note warn" style="margin-bottom:18px"><b>Completa tu perfil para ver candidatos afines.</b> Radar compara cada proceso con tu catálogo de productos y servicios. <a href="#/mi-perfil">Ir a Mi perfil</a></div>` : ''}
  <div class="row" style="margin-bottom:10px"><h2 style="font-size:20px">Candidatos afines a tu catálogo</h2><span class="spacer"></span><a class="btn sm" href="#/para-mi-perfil">Ver todos</a></div>
  <div class="list" id="h-matches"><div class="skeleton"></div><div class="skeleton"></div></div>
  <div class="grid2" style="margin-top:24px">
    <section class="panel stack"><div class="row"><h2 style="font-size:18px">Cierres próximos en Mi seguimiento</h2><span class="spacer"></span><a class="btn sm ghost" href="#/seguimiento">Mi seguimiento</a></div><div id="h-due" class="stack small"></div></section>
    <section class="panel stack"><div class="row"><h2 style="font-size:18px">Tus pendientes</h2><span class="spacer"></span><a class="btn sm ghost" href="#/analisis">Ver análisis</a></div><div id="h-cases" class="stack small"></div></section>
  </div>`;
  const rowsById = new Map();
  wireCards($('#h-matches'), rowsById);

  const [mirror, lastSync, cases] = await Promise.all([
    loadOpenProcesses().catch(() => []),
    q(sb.from('sync_runs').select('finished_at,ok').eq('ok', true).order('id', { ascending: false }).limit(1)).catch(() => []),
    q(sb.from('cases').select('id,process_id,status,stage_note,snapshot,last_activity_at,offer_status,score:estimate->score').or('status.in.(awaiting_documents,queued,reading,comparing,attention,ready),offer_status.in.(pending_approval,approved)').neq('status', 'discarded').order('last_activity_at', { ascending: false }).limit(30)).catch(() => []),
  ]);
  if (!$('#h-kpis')) return; // el usuario ya cambió de sección
  const matches = [];
  if (hasCatalog()) {
    for (const m of mirror) {
      const row = m.row;
      const aff = profileAffinity(row, p);
      if (!aff.eligible) continue;
      if ((p.departments || []).length && !p.departments.includes(m.department)) continue;
      matches.push({ row, aff });
    }
  }
  const soon = [...state.saved.values()].filter((s) => ['por_revisar', 'preparando'].includes(s.status)).map((s) => ({ s, d: parseCO(s.snapshot?.fecha_de_recepcion_de) })).filter((x) => x.d && x.d.getTime() > Date.now() && x.d.getTime() - Date.now() < 7 * 864e5).sort((a, b) => a.d - b.d);
  const k = $('#h-kpis');
  k.innerHTML = `<a href="#/explorar"><b>${mirror.length.toLocaleString('es-CO')}</b><span>Procesos vigentes</span></a><a href="#/para-mi-perfil"><b>${matches.length.toLocaleString('es-CO')}</b><span>Afines a tu catálogo</span></a><a href="#/seguimiento"><b>${soon.length}</b><span>Guardados que cierran en 7 días</span></a><a href="#/alertas"><b>${state.unread}</b><span>Avisos sin leer</span></a>`;
  [...k.children].forEach((a) => { const d = document.createElement('div'); a.replaceWith(d); d.appendChild(a); });
  const ls = lastSync?.[0]?.finished_at;
  $('#h-sync').innerHTML = `<span class="live ${ls ? '' : 'off'}"></span>${ls ? `Espejo de SECOP II actualizado ${esc(ago(ls))} (${esc(fmtDateTime(new Date(ls)))}). Se sincroniza cada hora.` : 'Sincronización pendiente.'}`;

  matches.sort((a, b) => (parseCO(b.row.fecha_de_publicacion_del) || 0) - (parseCO(a.row.fecha_de_publicacion_del) || 0));
  const top = matches.slice(0, 6); top.forEach((x) => rowsById.set(x.row.id_del_proceso, x.row));
  $('#h-matches').innerHTML = top.length ? top.map((x) => processCard(x.row, { affinity: x.aff })).join('') : `<div class="empty"><p>${hasCatalog() ? 'Hoy no hay procesos vigentes con correspondencia suficiente con tu catálogo. Revisa la redacción de tus productos o amplía los términos.' : 'Cuando registres tu catálogo, aquí verás los procesos que encajan.'}</p></div>`;
  enrichCards($('#h-matches'), top.map((x) => x.row));
  $('#h-due').innerHTML = soon.length ? soon.slice(0, 6).map(({ s, d }) => `<a href="#/proceso/${encodeURIComponent(s.process_id)}" data-open="${esc(s.process_id)}" style="color:inherit;text-decoration:none" class="row"><span class="due ${d.getTime() - Date.now() < 3 * 864e5 ? 'now' : 'soon'}">${esc(d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' }))}</span><span style="flex:1;min-width:0;overflow-wrap:anywhere">${esc(String(s.snapshot?.nombre_del_procedimiento || s.process_id).slice(0, 120))}</span></a>`).join('') : '<p class="muted">Nada cierra en los próximos 7 días.</p>';
  // Pendientes: primero lo que te toca hacer a ti, con el siguiente paso explícito.
  const ranked = (cases || []).map((c) => { const cc = { ...c, ...(state.cases.get(c.process_id) || {}), score: typeof c.score === 'number' ? c.score : (state.cases.get(c.process_id)?.score ?? null) }; return { c, cs: caseState(cc), j: journey(cc) }; })
    .sort((a, b) => ((b.j.actor === 'tú' && b.j.state === 'active') - (a.j.actor === 'tú' && a.j.state === 'active')) || a.cs.rank - b.cs.rank).slice(0, 7);
  $('#h-cases').innerHTML = ranked.length ? ranked.map(({ c, cs, j }) => `<a href="#/proceso/${encodeURIComponent(c.process_id)}" data-open="${esc(c.process_id)}" style="color:inherit;text-decoration:none;display:grid;gap:3px;padding:6px 0;border-bottom:1px solid var(--line)">
      <span class="row" style="gap:8px"><span class="tag ${cs.cls}">${esc(cs.label)}</span><span style="flex:1;min-width:0;overflow-wrap:anywhere">${esc(String(c.snapshot?.descripci_n_del_procedimiento || c.snapshot?.nombre_del_procedimiento || c.process_id).slice(0, 110))}</span></span>
      <span class="next-step small"><span class="who ${j.actor === 'Radar' ? 'radar' : ''}">${j.actor === 'Radar' ? 'Radar trabaja' : j.actor === 'tú' ? 'Te toca' : 'Cerrado'}</span><span>${esc(j.next)}</span></span></a>`).join('') : '<p class="muted">No tienes casos activos. Guarda tu perfil para que Radar abra los afines.</p>';
  wireCards($('#h-due'), new Map()); wireCards($('#h-cases'), new Map());
  void fn;
}
