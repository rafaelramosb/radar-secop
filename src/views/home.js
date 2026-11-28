// Inicio: panorama del día, candidatos afines y pendientes.
import { sb, fn, q } from '../lib/supa.js';
import { state, hasCatalog } from '../lib/store.js';
import { $, esc, ago, fmtDateTime } from '../lib/ui.js';
import { profileAffinity, profileTerms, normalize } from '../shared/affinity.js';
import { parseCO } from '../shared/secop.js';
import { processCard, wireCards } from './cards.js';

function fromMirror(m) {
  const fmt = (iso) => iso ? new Date(new Date(iso).getTime() - 5 * 3600e3).toISOString().slice(0, 19) : undefined;
  return { id_del_proceso: m.id, referencia_del_proceso: m.ref, entidad: m.entity, nit_entidad: m.entity_nit, codigo_entidad: m.entity_code, id_del_portafolio: m.portfolio_id, departamento_entidad: m.department, ciudad_entidad: m.city, nombre_del_procedimiento: m.title, descripci_n_del_procedimiento: m.description, fase: m.phase, estado_del_procedimiento: m.state, modalidad_de_contratacion: m.modality, tipo_de_contrato: m.contract_type, codigo_principal_de_categoria: m.unspsc ? 'V1.' + m.unspsc : undefined, precio_base: String(m.budget || 0), fecha_de_publicacion_del: fmt(m.published_at), fecha_de_recepcion_de: fmt(m.deadline), urlproceso: m.url };
}

// PostgREST entrega como máximo 1.000 filas por consulta: se pagina en paralelo.
const MIRROR_COLS = 'id,ref,entity,entity_nit,entity_code,portfolio_id,department,city,title,description,phase,state,modality,contract_type,unspsc,budget,published_at,deadline,url,norm';
async function loadMirror() {
  const now = new Date().toISOString();
  const base = () => sb.from('secop_processes').select(MIRROR_COLS, { count: 'exact' }).gt('deadline', now).order('published_at', { ascending: false }).order('id');
  const first = await base().range(0, 999);
  if (first.error) throw first.error;
  const total = Math.min(first.count || 0, 6000);
  const pages = [];
  for (let from = 1000; from < total; from += 1000) pages.push(q(base().range(from, from + 999)));
  return [...first.data, ...(await Promise.all(pages)).flat()];
}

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
    <section class="panel stack"><div class="row"><h2 style="font-size:18px">Análisis en curso</h2><span class="spacer"></span><a class="btn sm ghost" href="#/analisis">Ver análisis</a></div><div id="h-cases" class="stack small"></div></section>
  </div>`;
  const rowsById = new Map();
  wireCards($('#h-matches'), rowsById);

  const [mirror, lastSync, cases] = await Promise.all([
    loadMirror().catch(() => []),
    q(sb.from('sync_runs').select('finished_at,ok').eq('ok', true).order('id', { ascending: false }).limit(1)).catch(() => []),
    q(sb.from('cases').select('id,process_id,status,stage_note,snapshot,last_activity_at').in('status', ['awaiting_documents', 'queued', 'reading', 'comparing', 'attention']).order('last_activity_at', { ascending: false }).limit(6)).catch(() => []),
  ]);
  if (!$('#h-kpis')) return; // el usuario ya cambió de sección
  const terms = profileTerms(p).map(normalize).filter((t) => t.length >= 3);
  const matches = [];
  if (hasCatalog()) {
    for (const m of mirror) {
      if (terms.length && !terms.some((t) => (m.norm || '').includes(t))) continue;
      const row = fromMirror(m);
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
  $('#h-due').innerHTML = soon.length ? soon.slice(0, 6).map(({ s, d }) => `<a href="#/proceso/${encodeURIComponent(s.process_id)}" data-open="${esc(s.process_id)}" style="color:inherit;text-decoration:none" class="row"><span class="due ${d.getTime() - Date.now() < 3 * 864e5 ? 'now' : 'soon'}">${esc(d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' }))}</span><span style="flex:1;min-width:0;overflow-wrap:anywhere">${esc(String(s.snapshot?.nombre_del_procedimiento || s.process_id).slice(0, 120))}</span></a>`).join('') : '<p class="muted">Nada cierra en los próximos 7 días.</p>';
  $('#h-cases').innerHTML = (cases || []).length ? cases.map((c) => `<a href="#/proceso/${encodeURIComponent(c.process_id)}" data-open="${esc(c.process_id)}" style="color:inherit;text-decoration:none" class="row"><span class="tag ${c.status === 'attention' ? 'bad' : c.status === 'awaiting_documents' ? 'warn' : 'acc'}">${esc({ awaiting_documents: 'Esperando documentos', queued: 'En cola', reading: 'Leyendo', comparing: 'Comparando', attention: 'Requiere atención' }[c.status])}</span><span style="flex:1;min-width:0;overflow-wrap:anywhere">${esc(String(c.snapshot?.nombre_del_procedimiento || c.process_id).slice(0, 110))}</span></a>`).join('') : '<p class="muted">No tienes análisis activos.</p>';
  wireCards($('#h-due'), new Map()); wireCards($('#h-cases'), new Map());
  void fn;
}
