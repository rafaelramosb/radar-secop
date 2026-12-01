// Explorar procesos · Para mi perfil · Servicios profesionales (consulta directa a la fuente oficial).
import { sb, fn, q } from '../lib/supa.js';
import { state, hasCatalog } from '../lib/store.js';
import { $, esc, toast, toastError, busy, download, toCSV, confirmDialog, fmtDateTime, money } from '../lib/ui.js';
import { searchProcesses, MODALITIES, DEPARTMENTS, PAGE_SIZE } from '../shared/secop.js';
import { profileAffinity, profileTerms, normalize } from '../shared/affinity.js';
import { estimateViability } from '../shared/estimate.js';
import { processCard, enrichCards, wireCards } from './cards.js';
import { loadOpenProcesses } from '../lib/mirror.js';

const COPY = {
  explore: { title: 'Explorar procesos', lead: 'Consulta el conjunto oficial de SECOP II. Los términos separados por comas se combinan como alternativas sobre el objeto del contrato.' },
  profile: { title: 'Para mi perfil', lead: 'Radar revisa todos los procesos vigentes contra tu catálogo y tus palabras clave. Primero ves los afines, ordenados por viabilidad estimada; la afinidad prioriza, no acredita requisitos.' },
  services: { title: 'Servicios profesionales', lead: 'Procesos con tipo de contrato «Prestación de servicios». El valor es el presupuesto total del contrato, no un salario mensual. Los concursos de empleo público se gestionan en la CNSC.' },
};

const key = (mode) => 'radar:filters:' + mode;
const loadFilters = (mode) => { try { return JSON.parse(sessionStorage.getItem(key(mode)) || 'null'); } catch { return null; } };
const saveFilters = (mode, f) => { try { sessionStorage.setItem(key(mode), JSON.stringify(f)); } catch { /* sin almacenamiento */ } };

export async function render(view, { mode }) {
  const copy = COPY[mode];
  const defaults = { q: '', city: '', entity: '', department: '', mode: '', unspsc: '', min: '', max: '', status: 'eligible', offset: 0, onlyAffinity: false, hideClosed: true, minScore: '', sort: 'score' };
  let f = { ...defaults, ...(loadFilters(mode) || {}) };
  // Los términos de «Para mi perfil» siguen siempre a la versión vigente del perfil: si el perfil cambió, se reemplazan.
  const profileQ = profileTerms(state.profile).slice(0, 40).join(', ');
  if (mode === 'profile' && (!f.q || f.profileQ !== profileQ)) { f.q = profileQ; f.profileQ = profileQ; f.offset = 0; }
  let rows = [], rowsById = new Map(), hasMore = false, consultedAt = null;
  let pool = null; let poolStats = null; // modo «Para mi perfil» sobre el espejo de vigentes

  if (mode === 'profile' && !profileTerms(state.profile).length) {
    view.innerHTML = `<div class="page-head"><h1>${copy.title}</h1></div>
      <div class="empty"><h2>Cuéntale a Radar qué ofreces</h2><p>Registra tus palabras clave y al menos un producto o servicio en tu catálogo. Con eso Radar busca procesos afines y te explica por qué encajan.</p><a class="btn pri" href="#/mi-perfil">Completar mi perfil</a></div>`;
    return;
  }

  view.innerHTML = `
  <div class="page-head"><h1>${copy.title}</h1><p>${copy.lead}</p></div>
  ${mode === 'profile' && !hasCatalog() ? '<div class="note warn" style="margin-bottom:14px">Tu catálogo está vacío: Radar busca con tus palabras clave pero no puede acreditar afinidad suficiente. <a href="#/mi-perfil">Agrega productos o servicios</a>.</div>' : ''}
  <form class="panel stack" id="sf" autocomplete="off">
    <div class="filters">
      <label class="f wide">${mode === 'profile' ? 'Términos de tu perfil' : 'Palabras clave del objeto'}<input type="search" id="s-q" value="${esc(f.q)}" placeholder="Ej.: mesa de ayuda, licenciamiento, interventoría"><span class="hint">Separa alternativas con comas.</span></label>
      <label class="f">Disponibilidad<select id="s-status">
        <option value="eligible">Cierre posterior a hoy</option><option value="verify">Publicados sin fecha de cierre</option><option value="all">Todos · incluye históricos</option></select></label>
      <label class="f">Modalidad<select id="s-mode"><option value="">Todas</option>${MODALITIES.map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>
      ${mode === 'profile' ? `<label class="f">Viabilidad estimada<select id="s-min-score"><option value="">Todas</option><option value="80">Alta · 80 % o más</option><option value="60">Media o alta · 60 % o más</option><option value="40">40 % o más</option><option value="1">Solo con estimación</option></select></label>
      <label class="f">Ordenar por<select id="s-sort"><option value="score">Mayor viabilidad estimada</option><option value="deadline">Cierre más próximo</option><option value="budget">Mayor presupuesto</option><option value="recent">Publicación más reciente</option></select></label>` : ''}
    </div>
    ${mode === 'profile' ? `<p class="small muted" style="margin:-4px 0 0">Los términos se toman de tu perfil guardado. <button class="linkish" type="button" id="s-reset-q">Usar los términos actuales de mi perfil</button></p>` : ''}
    <details class="more" ${f.city || f.entity || f.department || f.unspsc || f.min || f.max ? 'open' : ''}><summary>Más filtros</summary>
      <div class="filters" style="margin-top:12px">
        <label class="f">Ciudad de la entidad<input type="text" id="s-city" value="${esc(f.city)}" placeholder="Ej.: Bogotá"></label>
        <label class="f">Entidad<input type="text" id="s-entity" value="${esc(f.entity)}" placeholder="Nombre o parte"></label>
        <label class="f">Departamento<select id="s-dep"><option value="">Todos</option>${DEPARTMENTS.map((d) => `<option>${esc(d)}</option>`).join('')}</select></label>
        <label class="f">UNSPSC (prefijo)<input type="text" id="s-unspsc" inputmode="numeric" maxlength="8" value="${esc(f.unspsc)}" placeholder="2 a 8 dígitos"></label>
        <label class="f">Presupuesto mínimo (COP)<input type="number" id="s-min" min="0" step="1000000" value="${esc(f.min)}"></label>
        <label class="f">Presupuesto máximo (COP)<input type="number" id="s-max" min="0" step="1000000" value="${esc(f.max)}"></label>
      </div>
    </details>
    <div class="row" style="gap:6px 22px">
      ${mode === 'profile' ? `<label class="check"><input type="checkbox" id="s-only" ${f.onlyAffinity ? 'checked' : ''}><span>Mostrar solo correspondencias suficientes con mi catálogo</span></label>` : ''}
      <label class="check"><input type="checkbox" id="s-hide" ${f.hideClosed !== false ? 'checked' : ''}><span>Ocultar procesos que ya descarté o marqué no viables</span></label>
    </div>
    <div class="row"><button class="btn pri" type="submit" id="s-go">Buscar procesos</button><button class="btn" type="button" id="s-clear">Limpiar filtros</button><span class="spacer"></span>
      <button class="btn" type="button" id="s-alert">Crear alerta</button><button class="btn" type="button" id="s-csv">Exportar CSV</button></div>
  </form>
  <div class="row" style="margin:16px 0 10px"><b id="s-count" class="num"></b><span class="muted small" id="s-meta"></span></div>
  <div id="s-results" class="list"></div>
  <div class="pager" id="s-pager"></div>`;
  $('#s-status').value = f.status; $('#s-mode').value = f.mode; $('#s-dep').value = f.department;
  if ($('#s-min-score')) { $('#s-min-score').value = f.minScore || ''; $('#s-sort').value = f.sort || 'score'; }

  const read = () => ({
    q: $('#s-q').value.trim(), status: $('#s-status').value, mode: $('#s-mode').value, city: $('#s-city').value.trim(), entity: $('#s-entity').value.trim(),
    department: $('#s-dep').value, unspsc: $('#s-unspsc').value.trim(), min: $('#s-min').value, max: $('#s-max').value, onlyAffinity: !!$('#s-only')?.checked,
    hideClosed: !!$('#s-hide')?.checked, minScore: $('#s-min-score')?.value || '', sort: $('#s-sort')?.value || 'score', profileQ: f.profileQ,
  });
  const closed = (id) => { const c = state.cases.get(id); return !!c && (c.status === 'discarded' || (c.verdict && /No viable/.test(c.verdict))); };

  /** «Para mi perfil»: afinidad sobre todos los vigentes del espejo, afines primero por viabilidad estimada. */
  async function runMirror() {
    const all = await loadOpenProcesses();
    const terms = f.q.split(',').map((x) => normalize(x)).filter((t) => t.length >= 2);
    const city = normalize(f.city), entity = normalize(f.entity);
    const out = []; let kw = 0, el = 0, hidden = 0, byScore = 0;
    for (const { row, norm } of all) {
      if (f.department && row.departamento_entidad !== f.department) continue;
      if (f.mode && row.modalidad_de_contratacion !== f.mode) continue;
      if (city && !normalize(row.ciudad_entidad).includes(city)) continue;
      if (entity && !normalize(row.entidad).includes(entity)) continue;
      if (f.unspsc && !String(row.codigo_principal_de_categoria || '').replace(/^V1\./, '').startsWith(f.unspsc)) continue;
      const budget = Number(row.precio_base) || 0;
      if (f.min && budget < Number(f.min)) continue;
      if (f.max && budget > Number(f.max)) continue;
      const aff = profileAffinity(row, state.profile);
      const padded = ' ' + norm + ' ';
      const hit = terms.some((t) => padded.includes(' ' + t + ' ') || (t.length > 6 && norm.includes(t)));
      if (!aff.eligible && !hit) continue;
      if (aff.eligible) el++; else kw++;
      if (f.onlyAffinity && !aff.eligible) continue;
      if (f.hideClosed && closed(row.id_del_proceso)) { hidden++; continue; }
      // La viabilidad mostrada es la del caso (afinada por IA) si existe; si no, la estimación por reglas.
      const cc = state.cases.get(row.id_del_proceso);
      const est = aff.eligible ? estimateViability(row, state.profile) : null;
      const score = typeof cc?.score === 'number' ? cc.score : est ? est.score : null;
      if (f.minScore && (score === null || score < Number(f.minScore))) { byScore++; continue; }
      out.push({ row, aff, est, score });
    }
    const dl = (r) => String(r.fecha_de_recepcion_de || '9999');
    const SORTS = {
      score: (a, b) => (b.aff.eligible - a.aff.eligible) || ((b.score ?? -1) - (a.score ?? -1)) || dl(a.row).localeCompare(dl(b.row)),
      deadline: (a, b) => (b.aff.eligible - a.aff.eligible) || dl(a.row).localeCompare(dl(b.row)),
      budget: (a, b) => (b.aff.eligible - a.aff.eligible) || (Number(b.row.precio_base) || 0) - (Number(a.row.precio_base) || 0),
      recent: (a, b) => (b.aff.eligible - a.aff.eligible) || String(b.row.fecha_de_publicacion_del || '').localeCompare(String(a.row.fecha_de_publicacion_del || '')),
    };
    out.sort(SORTS[f.sort] || SORTS.score);
    pool = out; poolStats = { total: all.length, eligible: el, keyword: kw, hidden, byScore };
  }

  const results = $('#s-results');
  wireCards(results, rowsById);

  let runToken = 0;
  async function run(offset = 0) {
    const token = ++runToken;
    f = { ...read(), offset };
    if (f.unspsc && !/^\d{2,8}$/.test(f.unspsc)) { toast('El código UNSPSC debe tener entre 2 y 8 dígitos.', 'err'); return; }
    if (f.min && f.max && Number(f.min) > Number(f.max)) { toast('El presupuesto mínimo supera al máximo.', 'err'); return; }
    saveFilters(mode, f);
    results.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    $('#s-pager').innerHTML = ''; $('#s-count').textContent = 'Consultando SECOP II…'; $('#s-meta').textContent = '';
    try {
      if (mode === 'profile' && f.status === 'eligible') {
        await runMirror();
        if (token !== runToken) return;
        rows = pool.slice(offset, offset + PAGE_SIZE).map((x) => x.row); hasMore = offset + PAGE_SIZE < pool.length; consultedAt = new Date().toISOString();
        rowsById.clear(); rows.forEach((x) => rowsById.set(x.id_del_proceso, x));
        paint();
        return;
      }
      pool = null; poolStats = null;
      const terms = f.q.split(',').map((x) => x.trim()).filter(Boolean);
      const r = await searchProcesses({ ...f, q: terms.slice(0, mode === 'profile' ? 40 : 100).join(','), services: mode === 'services' ? '1' : '' });
      if (token !== runToken) return; // llegó una consulta más reciente
      rows = r.rows; hasMore = r.hasMore; consultedAt = r.consultedAt;
      rowsById.clear(); rows.forEach((x) => rowsById.set(x.id_del_proceso, x));
      paint();
    } catch (e) {
      if (token !== runToken) return;
      results.innerHTML = `<div class="empty"><h2>No se pudo consultar SECOP II</h2><p>${esc(e.message)}</p><button class="btn pri" type="button" id="s-retry">Reintentar</button></div>`;
      $('#s-count').textContent = '';
      $('#s-retry').onclick = () => run(offset);
    }
  }

  const estTag = (row) => {
    if (state.cases.has(row.id_del_proceso)) return '';
    const e = estimateViability(row, state.profile);
    return `<span class="tag ${e.cls}" title="${esc(e.recommendation)}">Viabilidad estimada ${e.score} %</span>`;
  };
  function paint() {
    if (pool) return paintPool();
    let list = rows.map((row) => ({ row, aff: mode === 'profile' || hasCatalog() ? profileAffinity(row, state.profile) : null }));
    const excluded = f.onlyAffinity ? list.filter((x) => !x.aff?.eligible).length : 0;
    if (f.onlyAffinity) list = list.filter((x) => x.aff?.eligible);
    const hidden = f.hideClosed ? list.filter((x) => closed(x.row.id_del_proceso)).length : 0;
    if (f.hideClosed) list = list.filter((x) => !closed(x.row.id_del_proceso));
    const eligible = list.filter((x) => x.aff?.eligible).length;
    $('#s-count').textContent = rows.length ? `${list.length} proceso${list.length === 1 ? '' : 's'} en esta página` : 'Sin resultados';
    $('#s-meta').textContent = `· consultado ${fmtDateTime(new Date(consultedAt))}` + (mode === 'profile' ? ` · ${eligible} con afinidad suficiente${excluded ? ` · ${excluded} ocultos por el filtro` : ''}` : '') + (hidden ? ` · ${hidden} descartados ocultos` : '');
    if (!list.length) {
      results.innerHTML = `<div class="empty"><h2>Sin procesos para estos filtros</h2><p>${rows.length && f.onlyAffinity ? 'Hay resultados, pero ninguno con correspondencia suficiente con tu catálogo. Desmarca el filtro o amplía el catálogo.' : 'Prueba con menos filtros, otros términos o la opción «Todos · incluye históricos».'}</p></div>`;
    } else {
      results.innerHTML = list.map(({ row, aff }) => processCard(row, { affinity: mode === 'profile' ? (aff?.eligible ? aff : { ...aff, reason: 'Revisión manual: coincide con tu búsqueda, sin correspondencia suficiente con el catálogo. ' + (aff?.reason || '') }) : (aff?.eligible ? aff : null), extraTags: aff?.eligible ? estTag(row) : '' })).join('');
      enrichCards(results, list.map((x) => x.row));
    }
    pager();
  }
  function paintPool() {
    const st = poolStats;
    const page = pool.slice(f.offset, f.offset + PAGE_SIZE);
    $('#s-count').textContent = st.eligible ? `${st.eligible} proceso${st.eligible === 1 ? ' afín' : 's afines'} a tu catálogo` : 'Ningún proceso vigente afín a tu catálogo hoy';
    $('#s-meta').textContent = `· entre ${st.total.toLocaleString('es-CO')} vigentes · ${st.keyword} coincidencias solo por palabra clave${st.hidden ? ` · ${st.hidden} descartados ocultos` : ''}${st.byScore ? ` · ${st.byScore} bajo la viabilidad elegida` : ''} · mostrando ${pool.length}`;
    const advice = !st.eligible ? `<div class="note warn" style="margin-bottom:10px"><b>Hoy ningún proceso vigente corresponde a tu catálogo.</b> Radar exige que el objeto exprese una necesidad que tú ofreces. Para encontrar más oportunidades: describe el alcance de cada producto (la descripción también cuenta), agrega servicios relacionados que sí prestas —por ejemplo «Desarrollo de software a la medida», «Implementación de sistemas de información», «Mesa de ayuda»— y crea una alerta: Radar revisa cada hora los procesos nuevos. <a href="#/mi-perfil">Ajustar catálogo</a></div>` : '';
    results.innerHTML = advice + (page.length ? page.map(({ row, aff, est }) => processCard(row, {
      affinity: aff.eligible ? aff : { ...aff, reason: 'Revisión manual: coincide con tus palabras clave, sin correspondencia suficiente con el catálogo. ' + aff.reason },
      extraTags: est && !state.cases.has(row.id_del_proceso) ? `<span class="tag ${est.cls}" title="${esc(est.recommendation)}">Viabilidad estimada ${est.score} %</span>` : '',
    })).join('') : `<div class="empty"><h2>Sin procesos para estos filtros</h2><p>${f.onlyAffinity && st.keyword ? 'Hay coincidencias por palabra clave, pero ninguna afín al catálogo. Desmarca el filtro para revisarlas.' : 'Prueba con menos filtros o amplía tu catálogo.'}</p></div>`);
    pager();
    enrichCards(results, page.map((x) => x.row));
  }
  function pager() {
    const page = Math.floor(f.offset / PAGE_SIZE) + 1;
    if (pool) hasMore = f.offset + PAGE_SIZE < pool.length;
    $('#s-pager').innerHTML = rows.length || f.offset ? `<button class="btn" type="button" id="p-prev" ${f.offset ? '' : 'disabled'}>Anterior</button><span class="muted small">Página ${page}</span><button class="btn" type="button" id="p-next" ${hasMore ? '' : 'disabled'}>Siguiente</button>` : '';
    $('#p-prev')?.addEventListener('click', () => run(Math.max(0, f.offset - PAGE_SIZE)));
    $('#p-next')?.addEventListener('click', () => run(f.offset + PAGE_SIZE));
  }

  $('#sf').onsubmit = (e) => { e.preventDefault(); run(0); };
  $('#s-only')?.addEventListener('change', () => { f.onlyAffinity = $('#s-only').checked; saveFilters(mode, { ...f }); if (pool) run(0); else if (rows.length) paint(); });
  for (const id of ['#s-min-score', '#s-sort']) $(id)?.addEventListener('change', () => { Object.assign(f, read()); saveFilters(mode, { ...f }); run(0); });
  $('#s-reset-q')?.addEventListener('click', () => { $('#s-q').value = profileTerms(state.profile).slice(0, 40).join(', '); f.q = $('#s-q').value; f.profileQ = f.q; saveFilters(mode, { ...f }); run(0); });
  $('#s-hide').addEventListener('change', () => { f.hideClosed = $('#s-hide').checked; saveFilters(mode, { ...f }); if (pool) run(0); else if (rows.length) paint(); });
  $('#s-clear').onclick = () => { sessionStorage.removeItem(key(mode)); render(view, { mode }); };
  $('#s-csv').onclick = () => {
    if (!rows.length) return toast('Primero ejecuta una búsqueda con resultados.', 'err');
    const csv = toCSV(['Referencia', 'ID', 'Entidad', 'Objeto', 'Presupuesto', 'Ciudad', 'Departamento', 'Modalidad', 'Estado', 'Fase', 'Cierre registrado'],
      (pool ? pool.map((x) => x.row) : rows).map((r) => [r.referencia_del_proceso, r.id_del_proceso, r.entidad, r.descripci_n_del_procedimiento, money(r.precio_base), r.ciudad_entidad, r.departamento_entidad, r.modalidad_de_contratacion, r.estado_del_procedimiento, r.fase, fmtDateTime(r.fecha_de_recepcion_de)]));
    download(`radar-secop-${mode}-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
  };
  $('#s-alert').onclick = (e) => busy(e.currentTarget, async () => {
    const cur = read();
    if (!cur.q && !cur.city && !cur.entity && !cur.mode && !cur.unspsc && !cur.department && mode !== 'services') return toast('Define al menos un criterio antes de crear la alerta.', 'err');
    const name = await confirmDialog({ title: 'Crear alerta', body: 'Radar revisará estos filtros todos los días y te avisará en la bandeja cuando aparezcan procesos nuevos con cierre posterior a hoy.', confirmText: 'Crear alerta', input: { label: 'Nombre de la alerta', placeholder: 'Ej.: Licencias en Bogotá', max: 80, min: 1 } });
    if (!name) return;
    const params = Object.fromEntries(Object.entries({ q: cur.q, city: cur.city, entity: cur.entity, department: cur.department, mode: cur.mode, unspsc: cur.unspsc, min: cur.min, max: cur.max, services: mode === 'services' ? '1' : '' }).filter(([, v]) => v));
    await q(sb.from('alert_rules').insert({ user_id: state.user.id, name: name.trim().slice(0, 80), params, only_affinity: mode === 'profile' && cur.onlyAffinity }));
    toast('Alerta creada. Consultando coincidencias…');
    try { const r = await fn('sync-secop', { action: 'scan' }); toast(`Alerta creada · ${r.newNotifications} avisos nuevos en tu bandeja`); } catch (err) { toastError(err); }
  });

  // Al cerrar una ficha se repintan las tarjetas con el estado actualizado de los casos (sin volver a consultar).
  const onClosed = () => { if (!document.body.contains(results)) { window.removeEventListener('radar:sheet-closed', onClosed); return; } if (pool) run(f.offset); else if (rows.length) paint(); };
  window.addEventListener('radar:sheet-closed', onClosed);
  run(f.offset || 0);
}
