// Análisis de viabilidad: bandeja de casos por colores, piloto automático, estimaciones, dictámenes y ofertas.
import { sb, fn, q } from '../lib/supa.js';
import { state, loadCases, refreshCounts, hasCatalog } from '../lib/store.js';
import { $, $$, esc, toast, toastError, busy, download, ago, moneyShort, dueLabel } from '../lib/ui.js';
import { caseState } from '../shared/casestate.js';
import { journey, journeyHTML } from '../shared/journey.js';
import { openProcess } from './sheet.js';
import { procStatus } from '../shared/procurement.js';

// Tablero por etapas: lo que te toca primero, luego lo que hace Radar y lo cerrado.
const BOARD = [
  ['all', 'Todos', () => true],
  ['you', 'Te toca', (j) => j.actor === 'tú' && j.state === 'active'],
  ['docs', 'Cargar documentos', (j) => j.stage === 2 && j.state === 'active'],
  ['radar', 'Radar analizando', (j) => j.state === 'waiting'],
  ['verdict', 'Completar dictamen', (j) => j.stage === 3 && j.state === 'active'],
  ['approval', 'Ofertas por aprobar', (j) => j.stage === 4],
  ['submit', 'Por presentar en SECOP', (j) => j.stage === 6 && j.state === 'active'],
  ['submitted', 'Presentadas y ganadas', (j) => j.state === 'done'],
  ['closed', 'Cerrados, adjudicados y pausados', (j) => j.state === 'closed'],
];
const LEGEND = [['var(--appr)', 'Oferta por aprobar'], ['var(--ok)', 'Viable · aprobada · presentada'], ['var(--accent-2)', 'En análisis'], ['var(--warn)', 'Por verificar · estimación media'], ['var(--orange)', 'Estimación baja'], ['var(--bad)', 'No viable · descartado · muy baja'], ['var(--muted)', 'Pausado']];

export async function render(view) {
  let filter = null; // al abrir: «Te toca» si hay pendientes; si no, todos
  view.innerHTML = `<div class="page-head"><h1>Análisis de viabilidad</h1><p>Con tu perfil guardado, Radar abre solo los casos de los procesos afines a tu catálogo y estima su viabilidad. Cuando cargas el pliego y los soportes, el análisis documental corre solo; si sale viable (más del 80 %), Radar diligencia los borradores de la oferta para tu aprobación.</p></div>
  <section class="panel stack" style="margin-bottom:12px">
    <div class="row"><div class="sec-title" style="margin:0">Piloto automático</div><span class="tag ${state.profile?.auto_analysis !== false ? 'ok' : 'muted'}">${state.profile?.auto_analysis !== false ? 'Activo · revisa cada 15 min' : 'Desactivado en Mi perfil'}</span><span class="spacer"></span>
      <button class="btn pri sm" id="an-run" type="button" ${hasCatalog() ? '' : 'disabled'}>Buscar y abrir casos afines ahora</button><button class="btn sm" id="an-refresh" type="button">Actualizar estados</button></div>
    <div id="an-pilot" class="small muted">${hasCatalog() ? 'Hasta 15 casos automáticos activos. Los que descartes no se vuelven a abrir.' : 'Registra al menos un producto o servicio en <a href="#/mi-perfil">Mi perfil</a> para activar el piloto.'}</div>
    <div class="legend">${LEGEND.map(([c, l]) => `<span><i style="background:${c}"></i>${esc(l)}</span>`).join('')}</div>
  </section>
  <div class="stage-board" id="an-seg" style="margin-bottom:12px" role="group" aria-label="Filtrar por etapa"></div>
  <div id="an-list" class="list"></div>`;

  let cases = [], reports = new Map(), docCount = new Map(), timer = null;
  async function load() {
    const docsQ = sb.from('case_documents').select('case_id').eq('kind', 'expediente').limit(5000);
    cases = await q(sb.from('cases').select('id,process_id,status,stage_note,snapshot,last_activity_at,created_at,auto,estimate_status,offer_status,offer_approved_at,award,score:estimate->score,levelLabel:estimate->>levelLabel').order('last_activity_at', { ascending: false }).limit(300));
    const ids = cases.map((c) => c.id);
    reports = new Map();
    docCount = new Map();
    for (const d of (await q(docsQ)) || []) docCount.set(d.case_id, (docCount.get(d.case_id) || 0) + 1);
    if (ids.length) {
      const reps = await q(sb.from('reports').select('id,case_id,verdict,viable,identified_score,pending_pct,coverage,created_at,engine').in('case_id', ids).order('created_at', { ascending: false }));
      for (const r of reps) if (!reports.has(r.case_id)) reports.set(r.case_id, r);
    }
    loadCases();
  }
  const procOf = (c) => (c._proc ??= procStatus(c.snapshot || {}, c.award, state.profile));
  const stateOf = (c) => { const r = reports.get(c.id); return caseState({ ...c, proc: procOf(c), score: typeof c.score === 'number' ? c.score : null, verdict: r?.verdict || null, viable: !!r?.viable, identified: r?.identified_score ?? null }); };
  const jOf = (c) => { const r = reports.get(c.id); return journey({ ...c, proc: procOf(c), score: typeof c.score === 'number' ? c.score : null, verdict: r?.verdict || null, viable: !!r?.viable, docs: docCount.get(c.id) || 0 }); };
  const inFilter = (c) => (BOARD.find(([k]) => k === filter) || BOARD[0])[2](jOf(c));

  function paint() {
    const list = $('#an-list'); if (!list) return;
    const js = new Map(cases.map((c) => [c.id, jOf(c)]));
    const counts = Object.fromEntries(BOARD.map(([k, , t]) => [k, cases.filter((c) => t(js.get(c.id))).length]));
    if (filter === null) filter = counts.you ? 'you' : 'all';
    $('#an-seg').innerHTML = BOARD.filter(([k]) => ['all', 'you'].includes(k) || counts[k]).map(([k, v]) => `<button type="button" data-f="${k}" aria-pressed="${filter === k}" class="${k === 'you' ? 'you' : ''}"><b class="num">${counts[k]}</b><span>${esc(v)}</span></button>`).join('');
    for (const b of $$('[data-f]', view)) b.onclick = () => { filter = b.dataset.f; paint(); };
    const shown = cases.filter(inFilter).sort((a, b) => (stateOf(a).rank - stateOf(b).rank) || ((b.score ?? -1) - (a.score ?? -1)));
    if (!shown.length) {
      list.innerHTML = `<div class="empty"><h2>${cases.length ? 'Nada en este filtro' : 'Aún no tienes casos'}</h2><p>${cases.length ? 'Cambia de filtro para ver el resto de tus casos.' : hasCatalog() ? 'Pulsa «Buscar y abrir casos afines ahora». Si hoy no hay procesos afines, Radar seguirá revisando cada 15 minutos y te avisará.' : 'Completa tu catálogo en Mi perfil para que Radar abra casos solo.'}</p>${cases.length ? '' : '<a class="btn" href="#/para-mi-perfil">Ver procesos para mi perfil</a>'}</div>`;
      return;
    }
    list.innerHTML = shown.map((c) => {
      const r = reports.get(c.id); const s = c.snapshot || {}; const cs = stateOf(c); const due = dueLabel(s.fecha_de_recepcion_de);
      const est = typeof c.score === 'number' ? c.score : null;
      const lv = est === null ? '' : est >= 80 ? 'ok' : est >= 60 ? 'warn' : est >= 40 ? 'orange' : 'bad';
      return `<article class="card st-${cs.key}${cs.key === 'estimated' ? ' lv-' + cs.cls : ''}"><div class="stack" style="gap:6px;min-width:0">
        <div class="ent">${esc(s.entidad || '')} · <span class="mono">${esc(s.referencia_del_proceso || c.process_id)}</span></div>
        <h3><a href="#/proceso/${encodeURIComponent(c.process_id)}" data-open="${esc(c.process_id)}">${esc(s.descripci_n_del_procedimiento || s.nombre_del_procedimiento || c.process_id)}</a></h3>
        <div class="tags"><span class="tag ${cs.cls}">${esc(cs.label)}</span>${c.auto ? '<span class="tag">Automático</span>' : ''}${r && r.engine !== 'decision' ? `<span class="tag">${r.coverage?.complete ? 'Cobertura completa' : 'Revisión parcial'}</span>` : ''}${c.estimate_status === 'pending' ? '<span class="tag acc">IA estimando…</span>' : ''}${s.modalidad_de_contratacion ? `<span class="tag">${esc(s.modalidad_de_contratacion)}</span>` : ''}</div>
        <div class="next-step">${journeyHTML(js.get(c.id), { compact: true })}<span class="who ${js.get(c.id).actor === 'Radar' ? 'radar' : ''}">${js.get(c.id).actor === 'Radar' ? 'Radar trabaja' : js.get(c.id).actor === 'tú' ? 'Te toca' : js.get(c.id).state === 'done' ? 'Ganado' : 'Cerrado'}</span><span>${esc(js.get(c.id).next)}</span></div>
        ${est !== null ? `<div class="row small lv-${lv}" style="gap:10px"><span class="muted" style="white-space:nowrap">Viabilidad estimada</span><div class="mini-bar" style="max-width:220px"><span style="width:${est}%"></span></div><b class="num">${est} %</b>${r?.identified_score !== null && r?.identified_score !== undefined && r.engine !== 'decision' ? `<span class="muted">· acreditado en pliego ${r.identified_score} %</span>` : ''}</div>` : ''}
        <p class="small muted">${esc(c.stage_note || cs.detail || '')} · actividad ${esc(ago(c.last_activity_at))}</p></div>
        <div class="side-info"><span class="money">${esc(moneyShort(s.precio_base))}</span><span class="due ${due.cls}">${esc(due.text)}</span>
        <div class="row" style="gap:6px">${r && r.engine !== 'decision' ? `<button class="btn sm" type="button" data-word="${c.id}">Informe</button>` : ''}<button class="btn sm ${cs.key === 'approval' ? 'pri' : ''}" type="button" data-open="${esc(c.process_id)}">${cs.key === 'approval' ? 'Revisar y aprobar' : 'Ver caso'}</button></div></div></article>`;
    }).join('');
  }

  $('#an-list').addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]'); if (o) { e.preventDefault(); openProcess(o.dataset.open, cases.find((c) => c.process_id === o.dataset.open)?.snapshot); return; }
    const w = e.target.closest('[data-word]');
    if (w) busy(w, async () => {
      const c = cases.find((x) => x.id === w.dataset.word);
      const [rep] = await q(sb.from('reports').select('*').eq('case_id', c.id).order('created_at', { ascending: false }).limit(1));
      const { buildReportDocx } = await import('../lib/report.js');
      download(`informe-radar-${(c.snapshot?.referencia_del_proceso || c.process_id).replace(/[^\w-]+/g, '_').slice(0, 60)}.docx`, await buildReportDocx({ report: rep, caseRow: c, profile: state.profile }));
    });
  });
  $('#an-refresh').onclick = (e) => busy(e.currentTarget, async () => { await load(); paint(); });
  $('#an-run').onclick = (e) => busy(e.currentTarget, async () => {
    $('#an-pilot').textContent = 'Revisando todos los procesos vigentes contra tu catálogo…';
    try {
      const r = await fn('autopilot', { action: 'run' });
      $('#an-pilot').innerHTML = esc(pilotSummary(r));
      toast(r.created ? `Radar abrió ${r.created} caso${r.created === 1 ? '' : 's'} nuevo${r.created === 1 ? '' : 's'}` : 'Sin casos nuevos por ahora');
    } catch (err) { $('#an-pilot').textContent = ''; toastError(err); }
    await load(); paint(); refreshCounts(); schedule();
  });

  function schedule() {
    clearTimeout(timer);
    if (cases.some((c) => c.estimate_status === 'pending' || ['queued', 'reading', 'comparing'].includes(c.status))) {
      timer = setTimeout(async () => { if (!$('#an-list')) return; try { await load(); paint(); } catch { /* reintenta */ } schedule(); }, 12000);
    }
  }
  try { await load(); paint(); schedule(); } catch (e) { toastError(e); }
}

export function pilotSummary(r) {
  const parts = [`Se revisaron ${Number(r.openProcesses || 0).toLocaleString('es-CO')} procesos vigentes.`];
  parts.push(r.candidates ? `${r.candidates} afines a tu catálogo.` : 'Ninguno corresponde hoy a tu catálogo.');
  if (r.created) parts.push(`Se abrieron ${r.created} casos nuevos con viabilidad estimada.`);
  else if (r.candidates && !r.slots) parts.push('Ya tienes el máximo de casos automáticos activos: descarta o pausa alguno para abrir más.');
  if (r.keywordOnly && !r.ai) parts.push(`${r.keywordOnly} coinciden solo por palabra clave; con la clave de IA, Radar las revisa una a una.`);
  if (r.screened) parts.push(`La IA confirmó ${r.screened} candidatos por palabra clave.`);
  if (r.official?.closed) parts.push(`${r.official.closed} caso${r.official.closed === 1 ? '' : 's'} salió de la bandeja porque el proceso ya no recibe ofertas (adjudicado, cancelado o vencido).`);
  if (r.refreshed) parts.push(`Se actualizaron ${r.refreshed} estimaciones con tu perfil actual.`);
  if (r.ai && r.created) parts.push('La IA está refinando las estimaciones.');
  return parts.join(' ');
}
