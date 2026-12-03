// Ficha del proceso y caso de análisis documental.
import { sb, fn, q } from '../lib/supa.js';
import { state, toggleSaved, updateSaved, refreshCounts, loadCases } from '../lib/store.js';
import { $, $$, esc, icon, money, fmtDate, fmtDateTime, dueLabel, toast, toastError, busy, download, ics, confirmDialog, ago } from '../lib/ui.js';
import { getProcess, resolveProcessLink, DOC_TYPE_LABELS, guessDocType, openForOffer, parseCO } from '../shared/secop.js';
import { profileAffinity } from '../shared/affinity.js';
import { CATEGORIES } from '../shared/verdict.js';
import { STATUS_LABEL } from './cards.js';
import { caseState } from '../shared/casestate.js';
import { estimateViability, levelOf } from '../shared/estimate.js';
import { journey, journeyHTML } from '../shared/journey.js';
import { procStatus, awardInfo, marketHistory, flowStep, docRole, NEED_LABEL } from '../shared/procurement.js';
import { bookmarkletCode, pullFromSecop, connectSecop } from '../lib/secopbridge.js';
import { ASK_CATEGORIES, consolidateAsks } from '../shared/docsummary.js';

const CASE_STATUS = {
  awaiting_documents: ['Esperando documentos', 'warn'], queued: ['En cola', 'acc'], reading: ['Leyendo documentos', 'acc'], comparing: ['Comparando con tu perfil', 'acc'],
  ready: ['Informe disponible', 'ok'], attention: ['Requiere atención', 'bad'], paused: ['Pausado por la empresa', ''], discarded: ['No viable por decisión empresarial', 'bad'],
};
const REQ_STATUS = { pass: ['Cumple', 'ok'], fail: ['No cumple', 'bad'], unknown: ['Pendiente', 'warn'], not_applicable: ['No aplica', ''] };
const SRC_STATUS = { read: ['Leído', 'ok'], partial: ['Lectura parcial', 'warn'], blocked: ['Acceso restringido o ilegible', 'bad'], not_found: ['No se consiguió · validar', 'warn'], not_published: ['Publicación pendiente', ''] };
const ATTESTATIONS = [
  ['identity', 'Confirmé en SECOP II la referencia, la entidad y que la fase vigente es la de presentación de ofertas.'],
  ['schedule', 'Revisé el cronograma vigente del proceso en SECOP II.'],
  ['questionnaire', 'Revisé el cuestionario electrónico de la oferta en SECOP II.'],
  ['adendas', 'Revisé las adendas publicadas (o confirmé que no hay).'],
  ['formats', 'Revisé los formatos y anexos de la oferta.'],
];
const SECOP_LOGIN = 'https://community.secop.gov.co/STS/Users/Login/Index';
const ACTIVE = ['queued', 'reading', 'comparing'];

let dlg; let ctx = null; let pollTimer = null;
const normName = (v) => String(v || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s*\(\d+\)(?=\.\w+$)/, '').replace(/[^a-z0-9.]+/g, '');

function ensureDialog() {
  if (dlg) return dlg;
  dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.setAttribute('aria-label', 'Ficha del proceso');
  document.body.appendChild(dlg);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    clearTimeout(pollTimer); clearTimeout(estTimer); ctx = null;
    if (location.hash.startsWith('#/proceso/')) history.replaceState(null, '', '#/' + (sessionStorage.getItem('radar:lastRoute') || 'inicio'));
    // Las listas abiertas reflejan lo que cambió en la ficha (estado del caso, oferta, descarte).
    loadCases().finally(() => window.dispatchEvent(new CustomEvent('radar:sheet-closed')));
  });
  return dlg;
}

export async function openProcess(id, rowHint) {
  if (!/^CO1\.REQ\.\d+$/.test(id || '')) { toast('Identificador de proceso inválido.', 'err'); return; }
  const cur = location.hash.replace(/^#\/?/, '').split('/')[0];
  if (cur && cur !== 'proceso') sessionStorage.setItem('radar:lastRoute', cur);
  if (!location.hash.startsWith('#/proceso/')) history.pushState(null, '', '#/proceso/' + encodeURIComponent(id));
  const d = ensureDialog();
  ctx = { id, row: rowHint || state.saved.get(id)?.snapshot || null, caseRow: null, docs: [], report: null, decisions: [], link: null, award: null, proc: null, market: null };
  d.innerHTML = `<div class="sheet-head"><span class="mono">${esc(id)}</span><button class="icon-btn" id="sh-close" aria-label="Cerrar">${icon('close')}</button></div><div class="sheet-body"><div class="skeleton"></div><div class="skeleton"></div></div>`;
  $('#sh-close', d).onclick = () => d.close();
  if (!d.open) d.showModal();
  try {
    const fresh = await getProcess(id);
    if (fresh) ctx.row = fresh;
    if (!ctx.row) throw new Error('No encontramos este proceso en la fuente oficial.');
  } catch (e) {
    if (!ctx?.row) { $('.sheet-body', d).innerHTML = `<div class="empty"><h2>No se pudo abrir el proceso</h2><p>${esc(e.message)}</p></div>`; return; }
  }
  await loadCase();
  ctx.award = ctx.caseRow?.award?.checkedAt ? ctx.caseRow.award : null;
  ctx.proc = procStatus(ctx.row, ctx.award, state.profile);
  paint();
  // Resultado oficial (adjudicación y contratos firmados) desde Datos Abiertos.
  awardInfo(ctx.row, state.profile).then((a) => { if (!ctx || ctx.id !== id) return; ctx.award = a; ctx.proc = procStatus(ctx.row, a, state.profile); paintResult(); paintJourney(); paintEstimate(); paintCase(); }).catch(() => {});
  resolveProcessLink(ctx.row).then((l) => { if (ctx && ctx.id === id) { ctx.link = l; paintLink(); } }).catch(() => { if (ctx) { ctx.link = { error: 'No se pudo recuperar el enlace en este momento.' }; paintLink(); } });
  maybeAutoOpenCase();
}

async function loadCase() {
  const c = await q(sb.from('cases').select('*').eq('process_id', ctx.id).maybeSingle());
  ctx.caseRow = c;
  if (c) {
    const [docs, reports, decisions] = await Promise.all([
      q(sb.from('case_documents').select('*').eq('case_id', c.id).order('created_at')),
      q(sb.from('reports').select('*').eq('case_id', c.id).order('created_at', { ascending: false }).limit(1)),
      q(sb.from('decisions').select('*').eq('case_id', c.id).order('created_at', { ascending: false })),
    ]);
    ctx.docs = docs || []; ctx.report = reports?.[0] || null; ctx.decisions = decisions || [];
  }
}

async function maybeAutoOpenCase() {
  if (!ctx || ctx.caseRow || state.profile?.auto_analysis === false || !ctx.proc?.canBid) return;
  const aff = profileAffinity(ctx.row, state.profile);
  const deadline = parseCO(ctx.row.fecha_de_recepcion_de);
  if (!aff.eligible || !deadline || deadline.getTime() < Date.now()) return;
  try {
    const r = await fn('case-open', { processId: ctx.id, origin: 'profile' });
    if (ctx && r.case) { ctx.caseRow = r.case; paintEstimate(); paintCase(); refreshCounts(); loadCases(); }
  } catch { /* el usuario puede abrir el caso manualmente */ }
}

function paint() {
  const r = ctx.row; const d = dlg;
  const due = dueLabel(r.fecha_de_recepcion_de);
  const saved = state.saved.get(ctx.id);
  const aff = profileAffinity(r, state.profile);
  d.innerHTML = `
  <div class="sheet-head">
    <span class="mono">${esc(r.referencia_del_proceso || ctx.id)}</span>
    <button class="icon-btn" id="sh-copy" title="Copiar referencia" aria-label="Copiar referencia">${icon('copy')}</button>
    <button class="icon-btn star" id="sh-star" aria-pressed="${saved ? 'true' : 'false'}" title="${saved ? 'Quitar de Mi seguimiento' : 'Guardar en Mi seguimiento'}" aria-label="Guardar en Mi seguimiento">${icon('star')}</button>
    <button class="icon-btn" id="sh-close" aria-label="Cerrar">${icon('close')}</button>
  </div>
  <div class="sheet-body">
    <div class="stack" style="gap:8px">
      <div class="small muted">${esc(r.entidad || '')}${r.nit_entidad ? ' · NIT ' + esc(r.nit_entidad) : ''}</div>
      <h2>${esc(r.descripci_n_del_procedimiento || r.nombre_del_procedimiento || 'Proceso')}</h2>
      <div class="tags"><span class="due ${due.cls}">${esc(due.text)}</span>${r.modalidad_de_contratacion ? `<span class="tag">${esc(r.modalidad_de_contratacion)}</span>` : ''}${ctx.proc && ctx.proc.key !== 'open' ? `<span class="tag ${esc(ctx.proc.tone)}">${esc(ctx.proc.label)}</span>` : ''}${r.estado_del_procedimiento ? `<span class="tag">SECOP: ${esc(r.estado_del_procedimiento)}</span>` : ''}${r.fase ? `<span class="tag">${esc(r.fase)}</span>` : ''}${aff.eligible ? '<span class="tag acc">Afín a tu catálogo</span>' : ''}</div>
    </div>

    <section class="journey-panel stack" id="sh-journey"></section>
    <section class="panel stack" id="sh-result"></section>
    <dl class="kv">
      <div><dt>Presupuesto</dt><dd class="num">${esc(money(r.precio_base))}</dd></div>
      <div><dt>Cierre registrado</dt><dd>${esc(fmtDateTime(r.fecha_de_recepcion_de))}</dd></div>
      <div><dt>Publicado</dt><dd>${esc(fmtDate(r.fecha_de_publicacion_del))}</dd></div>
      <div><dt>Ciudad</dt><dd>${esc([r.ciudad_entidad, r.departamento_entidad].filter((x) => x && x !== 'No Definido').join(', ') || '—')}</dd></div>
      <div><dt>Tipo de contrato</dt><dd>${esc(r.tipo_de_contrato || '—')}</dd></div>
      <div><dt>Duración</dt><dd>${esc(r.duracion && r.duracion !== '0' ? r.duracion + ' ' + (r.unidad_de_duracion || '') : '—')}</dd></div>
      <div><dt>UNSPSC principal</dt><dd class="mono">${esc(String(r.codigo_principal_de_categoria || '').replace(/^V1\./, '').replace('UNSPECIFIED', '') || 'No publicado')}</dd></div>
      <div><dt>ID del proceso</dt><dd class="mono">${esc(ctx.id)}</dd></div>
      <div><dt>Orden</dt><dd>${esc(r.ordenentidad || '—')}</dd></div>
    </dl>
    <p class="small muted">La fuente registra fechas sin hora confiable. Confirma la hora exacta de cierre, el cronograma y las adendas en SECOP II.</p>

    <section class="panel stack" id="sh-link"><div class="sec-title">Expediente oficial</div><div class="muted small">Buscando el enlace público del expediente…</div></section>

    <section class="panel stack" id="sh-track"></section>

    <section class="panel stack">
      <div class="sec-title">Afinidad con tu catálogo</div>
      <p class="${aff.eligible ? '' : 'muted'}">${esc(aff.reason)}</p>
    </section>

    <section class="panel stack" id="sh-est"></section>

    <section class="panel stack" id="sh-case"></section>
    <section class="stack" id="sh-offer"></section>
    <section class="panel stack" id="sh-steps"></section>
  </div>`;
  $('#sh-close', d).onclick = () => d.close();
  $('#sh-copy', d).onclick = async () => { const v = r.referencia_del_proceso || ctx.id; try { await navigator.clipboard.writeText(v); toast('Referencia copiada'); } catch { toast(v); } };
  $('#sh-star', d).onclick = (e) => busy(e.currentTarget, async () => { const on = await toggleSaved(r); toast(on ? 'Guardado en Mi seguimiento' : 'Retirado de Mi seguimiento'); paintTrack(); $('#sh-star', d).setAttribute('aria-pressed', on ? 'true' : 'false'); });
  paintLink(); paintTrack(); paintJourney(); paintResult(); paintEstimate(); paintCase(); paintOffer(); paintSteps();
}

/** Etapa actual del proceso y siguiente paso, siempre visibles arriba de la ficha. */
function paintJourney() {
  const el = $('#sh-journey', dlg); if (!el || !ctx) return;
  const c = ctx.caseRow; const rep = ctx.report && ctx.report.engine !== 'decision' ? ctx.report : (ctx.report?.engine === 'decision' ? ctx.report : null);
  const j = journey(c ? { ...c, score: c.estimate?.score ?? null, verdict: rep?.verdict || null, viable: !!rep?.viable, docs: (ctx.docs || []).filter((d) => d.kind === 'expediente').length, pendingReqs: (rep?.requirements || []).filter((r) => r.status === 'unknown').length } : null, ctx.proc);
  const TARGET = { 'Abrir caso': '#sh-opencase', 'Traer documentos': '#sh-pull', 'Revisar y aprobar': '#sh-offer', 'Abrir kit de presentación': '#sh-offer', 'Preparar borradores': '#sh-offer', 'Completar soportes': '.verdict', 'Ver brechas': '.verdict', 'Solicitar nuevo análisis': '#sh-analyze', 'Reanudar': '[data-decide="continue"]', 'Ver en SECOP II': '#sh-link', 'Ver resultado': '#sh-result' };
  el.innerHTML = `<div class="row"><div class="sec-title" style="margin:0">¿En qué va este proceso?</div><span class="spacer"></span><span class="small muted">${j.state === 'closed' && ctx.proc && !ctx.proc.canBid ? esc(ctx.proc.short) + ' en SECOP II' : j.state === 'done' && ctx.proc?.key === 'won' ? 'Ganado' : `Etapa ${j.stage + 1} de 7`}</span></div>
    ${journeyHTML(j)}
    <div class="next-step"><span class="who ${j.actor === 'Radar' ? 'radar' : ''}">${j.actor === 'Radar' ? 'Radar trabaja' : j.actor === 'tú' ? 'Te toca' : j.state === 'done' ? 'Ganado' : 'Cerrado'}</span><span><b>Siguiente paso:</b> ${esc(j.next)}</span><span class="spacer"></span>${j.cta && TARGET[j.cta] ? `<button class="btn sm pri" type="button" id="sh-cta">${esc(j.cta)}</button>` : ''}</div>`;
  $('#sh-cta', el)?.addEventListener('click', () => {
    if (j.cta === 'Traer documentos' && $('#sh-pull', dlg)) { startPull(); return; }
    const t = $(TARGET[j.cta], dlg);
    if (!t) return;
    t.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (t.matches('button')) t.focus();
  });
}

/** Resultado oficial (adjudicación, contratos, competencia), cómo se gana en esta modalidad y antecedentes del mercado. */
function paintResult() {
  const el = $('#sh-result', dlg); if (!el || !ctx) return;
  const p = ctx.proc; const a = ctx.award; const r = ctx.row;
  if (!p) { el.innerHTML = ''; return; }
  const budget = Number(r.precio_base) || 0;
  const pct = (v) => (budget && v ? ` <span class="small muted">(${Math.round((v / budget) * 1000) / 10} % del presupuesto)</span>` : '');
  const winners = a?.winners || [];
  const step = flowStep(p);
  const f = p.flow;
  el.innerHTML = `<div class="row"><div class="sec-title" style="margin:0">Resultado y competencia</div><span class="tag ${esc(p.tone)}">${esc(p.label)}</span><span class="spacer"></span><span class="small muted">${a ? 'Consultado ' + esc(ago(a.checkedAt)) + ' · SECOP II Datos Abiertos' : 'Consultando contratos firmados…'}</span></div>
    ${p.key === 'won' ? `<div class="note ok"><b>SECOP II registra a ${esc(p.winner)} como contratista.</b> Es tu empresa o una de tu grupo (Mi perfil → empresas del grupo). Haz seguimiento a la ejecución y prepárate para la renovación.</div>` : ''}
    ${p.detail && p.key !== 'won' ? `<p class="small" style="margin:0">${esc(p.detail)}</p>` : ''}
    ${a?.ownOffer && !['offered', 'lost'].includes(p.key) ? `<p class="small" style="margin:0"><b>Oferta de tu empresa:</b> ${esc(a.ownOffer.name || '')} · ${esc(fmtDate(a.ownOffer.date))}${a.ownOffer.value ? ' · ' + esc(money(a.ownOffer.value)) : ''}</p>` : ''}
    ${winners.length ? `<div class="scroll-x"><table class="t"><thead><tr><th>Contratista</th><th>Valor</th><th>Estado</th><th>Fechas</th></tr></thead><tbody>
      ${winners.map((w) => `<tr><td><b>${esc(w.name)}</b>${w.doc ? `<div class="small muted mono">NIT ${esc(w.doc)}</div>` : ''}</td><td class="num">${esc(money(w.value))}${pct(w.value)}</td><td>${esc(w.state || '—')}${w.contract ? `<div class="small muted mono">${esc(w.contract)}</div>` : ''}</td><td class="small">${w.signed ? 'Firma ' + esc(fmtDate(w.signed)) : ''}${w.start ? `<br>${esc(fmtDate(w.start))} → ${esc(fmtDate(w.end))}` : ''}</td></tr>`).join('')}
    </tbody></table></div>` : a?.error ? `<div class="note warn small">No se pudo consultar el registro de contratos (${esc(a.error)}). Revisa el expediente en SECOP II.</div>` : ''}
    ${a && (a.offers || a.invited || a.interested || a.justification) ? `<div class="row small" style="gap:14px">${a.offers ? `<span><b class="num">${a.offers}</b> oferta${a.offers === 1 ? '' : 's'} recibida${a.offers === 1 ? '' : 's'}</span>` : ''}${a.invited ? `<span><b class="num">${a.invited}</b> proveedor${a.invited === 1 ? '' : 'es'} invitado${a.invited === 1 ? '' : 's'}</span>` : ''}${a.interested ? `<span><b class="num">${a.interested}</b> manifestaron interés</span>` : ''}${a.justification ? `<span>Causal: ${esc(a.justification)}</span>` : ''}</div>` : ''}
    <details class="more" ${p.canBid ? 'open' : ''}><summary>Cómo se gana: ${esc(f.label)}</summary>
      <div class="stack" style="margin-top:8px;gap:8px">
        <div class="grid2"><div class="note small"><b>Quién puede ofertar</b><br>${esc(f.who)}</div><div class="note small"><b>Cómo se elige al ganador</b><br>${esc(f.winner)}</div></div>
        <ol class="flow-steps">${f.steps.map((x, i) => `<li class="${i < step ? 'done' : i === step ? 'cur' : ''}"><b>${esc(x.label)}</b><span class="small muted">${esc(x.desc)}</span></li>`).join('')}</ol>
        <p class="small muted" style="margin:0">Fuentes: Ley 1150 de 2007, Decreto 1082 de 2015 y guías de Colombia Compra Eficiente para proveedores. La entidad puede fijar plazos propios en el cronograma: ese prevalece.</p>
      </div></details>
    <div class="stack" id="sh-market" style="gap:8px"></div>`;
  paintMarket();
}

async function paintMarket() {
  const el = $('#sh-market', dlg); if (!el || !ctx) return;
  const id = ctx.id;
  if (!ctx.market) {
    el.innerHTML = '<div class="small muted">Buscando quién gana contratos similares en los últimos 3 años…</div>';
    try { const m = await marketHistory(ctx.row, { profile: state.profile }); if (!ctx || ctx.id !== id) return; ctx.market = m; } catch (e) { if (ctx?.id === id) el.innerHTML = `<div class="small muted">Antecedentes no disponibles: ${esc(e.message)}</div>`; return; }
  }
  const m = ctx.market;
  if (!m.terms.length) { el.innerHTML = ''; return; }
  if (!m.contracts.length) { el.innerHTML = `<div class="small muted">Sin contratos similares firmados en los últimos 3 años para «${esc(m.terms.join(' + ').toUpperCase())}».</div>`; return; }
  const own = (name, doc) => (ctx.proc && ownCheck(name, doc) ? ' <span class="tag ok">Tu grupo</span>' : '');
  el.innerHTML = `<details class="more" open><summary>Antecedentes: quién gana «${esc(m.terms.join(' + ').toUpperCase())}» (${m.contracts.length} contratos, 3 años)</summary>
    <div class="stack" style="margin-top:8px;gap:8px">
      <div class="scroll-x"><table class="t"><thead><tr><th>Proveedor</th><th>Contratos</th><th>Valor total</th><th>Entidades</th></tr></thead><tbody>
        ${m.top.map((t) => `<tr><td><b>${esc(t.name)}</b>${own(t.name, t.doc)}${t.doc ? `<div class="small muted mono">NIT ${esc(t.doc)}</div>` : ''}</td><td class="num">${t.wins}</td><td class="num">${esc(moneyShortS(t.value))}</td><td class="small">${esc(t.entities.join(' · '))}</td></tr>`).join('')}
      </tbody></table></div>
      ${m.sameEntity.length ? `<p class="small" style="margin:0"><b>Esta entidad</b> contrató antes: ${m.sameEntity.slice(0, 4).map((c) => `${esc(c.provider)} (${esc(fmtDate(c.signed))}, ${esc(moneyShortS(c.value))})`).join(' · ')}.</p>` : ''}
      <details class="more"><summary>Últimos contratos (${Math.min(12, m.contracts.length)})</summary><div class="scroll-x" style="margin-top:6px"><table class="t"><thead><tr><th>Firma</th><th>Entidad</th><th>Contratista</th><th>Valor</th><th>Modalidad</th></tr></thead><tbody>
        ${m.contracts.slice(0, 12).map((c) => `<tr><td class="small">${esc(fmtDate(c.signed))}</td><td class="small">${esc(c.entity)}</td><td class="small">${esc(c.provider)}${own(c.provider, c.doc)}</td><td class="num small">${esc(moneyShortS(c.value))}</td><td class="small">${esc(c.modality || '')}</td></tr>`).join('')}
      </tbody></table></div></details>
      <p class="small muted" style="margin:0">Fuente: SECOP II · Contratos electrónicos (Datos Abiertos). Búsqueda por términos del objeto; verifica el alcance de cada contrato.</p>
    </div></details>`;
}
const moneyShortS = (v) => (v ? '$' + (v >= 1e9 ? (Math.round(v / 1e8) / 10).toLocaleString('es-CO') + ' mil M' : v >= 1e6 ? Math.round(v / 1e6).toLocaleString('es-CO') + ' M' : Math.round(v).toLocaleString('es-CO')) : '—');
const ownCheck = (name, doc) => procStatus({ estado_del_procedimiento: 'Seleccionado', nombre_del_proveedor: name, nit_del_proveedor_adjudicado: doc }, null, state.profile)?.key === 'won';

const HAVE = { yes: 'Lo tienes', no: 'Te falta', unknown: 'Por confirmar', draft: 'Radar lo diligencia' };

/** Viabilidad estimada antes del pliego: la del caso (reglas o IA) o una previa calculada aquí. */
function paintEstimate() {
  const el = $('#sh-est', dlg); if (!el || !ctx) return;
  const c = ctx.caseRow;
  if (ctx.proc && !ctx.proc.canBid && c?.offer_status !== 'submitted') {
    el.innerHTML = `<div class="sec-title" style="margin:0">Viabilidad estimada</div><p class="small muted" style="margin:0">No aplica: ${esc(ctx.proc.label.toLowerCase())}. Radar estima la viabilidad solo de procesos que todavía reciben ofertas.</p>`;
    return;
  }
  const e = c?.estimate?.score !== undefined ? c.estimate : estimateViability(ctx.row, state.profile);
  const pending = c?.estimate_status === 'pending';
  const hasReport = !!ctx.report && ctx.report.engine !== 'decision';
  el.innerHTML = `<div class="row"><div class="sec-title" style="margin:0">Viabilidad estimada</div><span class="tag ${e.cls}">${esc(e.levelLabel)}</span>${pending ? '<span class="tag acc">La IA está refinando la estimación…</span>' : ''}<span class="spacer"></span><span class="small muted">${e.engine === 'ai' ? 'Estimación con IA' : 'Estimación por reglas'} · antes de leer el pliego</span></div>
    <div class="gauge lv-${esc(e.cls)}"><b class="num">${e.score} %</b><div class="stack" style="gap:4px"><div class="bar" role="img" aria-label="Viabilidad estimada ${e.score} %"><span style="width:${e.score}%"></span></div><span class="small muted">${esc(e.modality || '')}${hasReport ? ' · El dictamen documental de abajo prevalece sobre esta estimación.' : ''}</span></div></div>
    <p>${esc(e.summary || '')}</p>
    ${e.blockers?.length ? `<div class="note bad"><b>Bloqueos</b><ul>${e.blockers.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    <div class="grid2">
      ${e.strengths?.length ? `<div class="note ok"><b>Fortalezas</b><ul>${e.strengths.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '<div></div>'}
      ${e.risks?.length ? `<div class="note warn"><b>Riesgos</b><ul>${e.risks.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '<div></div>'}
    </div>
    <details class="more"><summary>Requisitos probables y qué tienes (${(e.likely_requirements || []).length})</summary>
      <div class="scroll-x" style="margin-top:8px"><table class="t"><thead><tr><th>Categoría</th><th>Requisito probable</th><th>Estado</th></tr></thead><tbody>
      ${(e.likely_requirements || []).map((r) => `<tr><td class="small">${esc(r.category)}</td><td>${esc(r.name)}<div class="small muted">${esc(r.why || '')}</div></td><td><span class="have ${esc(r.have)}">${esc(HAVE[r.have] || r.have)}</span></td></tr>`).join('')}
      </tbody></table></div>
      ${(e.factors || []).length ? `<div class="scroll-x" style="margin-top:8px"><table class="t"><thead><tr><th>Factor</th><th>Puntos</th></tr></thead><tbody>${e.factors.map((x) => `<tr><td>${esc(x.name)}${x.note ? `<div class="small muted">${esc(x.note)}</div>` : ''}</td><td class="num">${x.points}/${x.max}</td></tr>`).join('')}</tbody></table></div>` : ''}
    </details>
    <div class="note"><b>Recomendación:</b> ${esc(e.recommendation || '')}</div>
    <div class="row">${c ? `<button class="btn sm" type="button" id="sh-reest">Recalcular estimación</button>` : ''}<a class="btn sm ghost" href="#/mi-perfil">Completar mi perfil</a><span class="small muted">La estimación no lee el pliego ni predice la adjudicación.</span></div>`;
  $('#sh-reest', el)?.addEventListener('click', (ev) => busy(ev.currentTarget, async () => {
    const r = await fn('autopilot', { action: 'estimate', caseId: c.id });
    if (ctx?.caseRow) { ctx.caseRow.estimate = r.estimate; ctx.caseRow.estimate_status = 'ready'; paintEstimate(); loadCases(); toast('Estimación actualizada'); }
  }));
  if (pending) { clearTimeout(estTimer); estTimer = setTimeout(async () => { if (!ctx?.caseRow || !dlg?.open) return; const fresh = await q(sb.from('cases').select('estimate,estimate_status').eq('id', ctx.caseRow.id).single()).catch(() => null); if (fresh && ctx?.caseRow) { Object.assign(ctx.caseRow, fresh); paintEstimate(); } }, 8000); }
}
let estTimer = null;

/** Oferta: borradores diligenciados → aprobación de la empresa → kit → registro de presentación. */
function paintOffer() {
  const el = $('#sh-offer', dlg); if (!el || !ctx) return;
  const c = ctx.caseRow; const rep = ctx.report;
  if (!c || c.status === 'discarded' || !rep || rep.engine === 'decision') { el.innerHTML = ''; return; }
  if (isProcClosed() && (c.offer_status || 'none') === 'none') { el.innerHTML = ''; return; }
  const st = c.offer_status || 'none';
  const pend = (rep.requirements || []).filter((r) => r.status === 'unknown').length;
  const docsBtn = `<button class="btn" type="button" id="of-docx">${icon('doc')} Descargar paquete de oferta (Word)</button>`;
  if (st === 'none') {
    el.innerHTML = rep.viable
      ? `<div class="offer-box stack"><div class="sec-title" style="margin:0">Oferta</div><p>El caso es viable. Prepara los borradores de la oferta para tu aprobación.</p><div class="row"><button class="btn pri" type="button" id="of-prepare">Preparar borradores</button></div></div>`
      : `<section class="panel stack"><div class="sec-title" style="margin:0">Oferta</div><p class="small muted">Radar prepara los borradores automáticamente cuando el dictamen es viable (más del 80 % acreditado con cobertura completa). Hoy: ${esc(rep.verdict)}${rep.identified_score !== null ? ` · ${rep.identified_score} % acreditado` : ''}. Carga los soportes pendientes y el análisis se repite solo.</p>
        <div class="row"><button class="btn sm" type="button" id="of-prepare">Preparar borradores de todas formas</button><span class="small muted">Queda registrado como decisión de la empresa.</span></div></section>`;
  } else if (st === 'pending_approval') {
    el.innerHTML = `<div class="offer-box stack"><div class="row"><div class="sec-title" style="margin:0">Oferta lista para tu aprobación</div><span class="tag appr">Por aprobar</span></div>
      <p>Radar diligenció con tu perfil y el proceso: carta de presentación, compromiso anticorrupción, certificación de aportes, declaración de inhabilidades, formato de experiencia, propuesta económica, lista de verificación y kit de presentación.</p>
      ${pend ? `<div class="note warn">${pend} requisito${pend === 1 ? '' : 's'} del dictamen siguen pendientes de soporte. Puedes aprobar, pero revisa que los tengas antes de presentar.</div>` : ''}
      <ul class="small" style="margin:0;padding-left:18px"><li>Completa los campos marcados [____] (valor ofertado, vigencia, datos faltantes).</li><li>Si el pliego trae formatos propios, prevalecen los de la entidad.</li><li>Verifica firmas, facultades del firmante y vigencia de certificados.</li></ul>
      <div class="row">${docsBtn}<button class="btn pri" type="button" id="of-approve">Aprobar oferta</button><button class="btn ghost" type="button" id="of-withdraw">Retirar borradores</button></div></div>`;
  } else if (st === 'approved') {
    import('../lib/offer.js').then(({ kitSteps }) => {
      if (!ctx || ctx.caseRow !== c) return;
      const steps = kitSteps({ caseRow: c, report: rep, link: ctx.link });
      el.innerHTML = `<div class="offer-box approved stack"><div class="row"><div class="sec-title" style="margin:0">Oferta aprobada · presentar en SECOP II</div><span class="tag ok">Aprobada</span><span class="spacer"></span><span class="small muted">Por ${esc(c.offer_approved_by || '')} · ${esc(fmtDateTime(c.offer_approved_at))}</span></div>
        <p>Presenta la oferta con tu cuenta de proveedor. Radar no usa tus credenciales de SECOP II: la firma y el envío son del proponente.</p>
        <ol class="kit">${steps.map((x) => `<li><b>${esc(x.title)}</b><div class="small">${esc(x.detail)}</div></li>`).join('')}</ol>
        <div class="row">${docsBtn}${ctx.link?.url ? `<a class="btn" href="${esc(ctx.link.url)}" target="_blank" rel="noopener">${icon('ext')} Abrir el proceso en SECOP II</a>` : ''}<button class="btn pri" type="button" id="of-submit">Registrar como presentada</button><button class="btn ghost" type="button" id="of-withdraw">Retirar aprobación</button></div></div>`;
      wireOffer(el);
    });
    return;
  } else {
    el.innerHTML = `<div class="offer-box submitted stack"><div class="row"><div class="sec-title" style="margin:0">Oferta presentada</div><span class="tag ok">Presentada</span><span class="spacer"></span><span class="small muted">${esc(fmtDateTime(c.offer_submitted_at))}</span></div>
      <p>Comprobante: <b>${esc(c.offer?.receipt || '—')}</b>. Haz seguimiento a observaciones, evaluación y adjudicación en SECOP II.</p><div class="row">${docsBtn}</div></div>`;
  }
  wireOffer(el);
}

function wireOffer(el) {
  $('#of-docx', el)?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const { buildOfferDocx } = await import('../lib/offer.js');
    const blob = await buildOfferDocx({ caseRow: ctx.caseRow, report: ctx.report, profile: state.profile, link: ctx.link });
    download(`oferta-borradores-${(ctx.row.referencia_del_proceso || ctx.id).replace(/[^\w-]+/g, '_').slice(0, 60)}.docx`, blob);
  }));
  const act = async (action, dialog) => {
    const note = await confirmDialog(dialog);
    if (!note) return;
    try {
      ctx.caseRow = await q(sb.rpc('offer_action', { p_case: ctx.caseRow.id, p_action: action, p_note: note.trim() }));
      await loadCase(); paintCase(); paintOffer(); paintSteps(); paintTrack(); loadCases();
      toast({ prepare: 'Borradores listos para tu aprobación', approve: 'Oferta aprobada. Sigue el kit para presentarla en SECOP II.', submit: 'Oferta registrada como presentada', withdraw: 'Borradores retirados' }[action]);
    } catch (err) { toastError(err); }
  };
  $('#of-prepare', el)?.addEventListener('click', () => act('prepare', { title: 'Preparar borradores de la oferta', body: ctx.report?.viable ? 'Radar diligencia los formatos con tu perfil y el proceso y los deja para tu aprobación.' : 'El dictamen todavía no es viable. Explica por qué la empresa decide preparar la oferta de todas formas.', confirmText: 'Preparar', input: { label: 'Motivo', multiline: true, min: 5, max: 500, placeholder: ctx.report?.viable ? 'Ej.: Dictamen viable, preparar oferta' : 'Ej.: Tenemos el soporte de experiencia en físico y lo cargaremos' } }));
  $('#of-approve', el)?.addEventListener('click', () => act('approve', { title: 'Aprobar la oferta', body: 'Confirmas que revisaste los borradores, completaste los valores y que la oferta puede presentarse en SECOP II. Queda registrado con tu nombre y la fecha.', confirmText: 'Aprobar oferta', input: { label: 'Nombre y cargo de quien aprueba', min: 5, max: 200, placeholder: 'Ej.: Ana Pérez, representante legal' } }));
  $('#of-submit', el)?.addEventListener('click', () => act('submit', { title: 'Registrar oferta presentada', body: 'Registra el número o la referencia del comprobante de envío que genera SECOP II.', confirmText: 'Registrar', input: { label: 'Comprobante de SECOP II', min: 5, max: 500, placeholder: 'Ej.: Oferta CO1.BID.1234567 enviada 02/12/2026 10:15' } }));
  $('#of-withdraw', el)?.addEventListener('click', () => act('withdraw', { title: 'Retirar', body: 'Los borradores vuelven a estado inicial. Puedes prepararlos de nuevo más adelante.', confirmText: 'Retirar', danger: true, input: { label: 'Motivo', multiline: true, min: 5, max: 500 } }));
}

function paintLink() {
  const el = $('#sh-link', dlg); if (!el || !ctx) return;
  const l = ctx.link;
  const cal = parseCO(ctx.row.fecha_de_recepcion_de);
  el.innerHTML = `<div class="sec-title">Expediente oficial</div>
    ${!l ? '<div class="muted small">Buscando el enlace público del expediente…</div>' : l.error ? `<div class="note warn">${esc(l.error)} Puedes buscar la referencia <b class="mono">${esc(ctx.row.referencia_del_proceso || ctx.id)}</b> en SECOP II.</div>` : `
      ${l.related ? `<div class="note warn">Enlace recuperado de una fase relacionada del mismo portafolio y entidad (${esc(l.phase || 'fase relacionada')}). Verifica en el portal cuál es la fase vigente.</div>` : ''}
      <div class="row"><a class="btn pri" href="${esc(l.url)}" target="_top" rel="noopener">Abrir expediente en SECOP</a><a class="btn" href="${esc(l.url)}" target="_blank" rel="noopener">${icon('ext')} Abrir en otra pestaña</a></div>`}
    <div class="row small">
      ${!l || l.error ? `<button class="btn sm" id="sh-relink" type="button">Reintentar apertura del expediente</button>` : ''}
      <a class="btn sm ghost" href="${SECOP_LOGIN}" target="_blank" rel="noopener">Ingresar a SECOP II como proveedor</a>
      ${cal && cal.getTime() > Date.now() ? `<button class="btn sm ghost" id="sh-ics" type="button">${icon('cal')} Agregar cierre al calendario</button>` : ''}
    </div>`;
  $('#sh-relink', el)?.addEventListener('click', async (e) => busy(e.currentTarget, async () => { ctx.link = await resolveProcessLink(ctx.row); paintLink(); }));
  $('#sh-ics', el)?.addEventListener('click', () => download(`cierre-${(ctx.row.referencia_del_proceso || ctx.id).replace(/[^\w-]+/g, '_')}.ics`, ics({ uid: ctx.id, title: 'Cierre SECOP: ' + String(ctx.row.nombre_del_procedimiento || '').slice(0, 90), description: `${ctx.row.entidad} · ${ctx.row.referencia_del_proceso || ctx.id}${ctx.link?.url ? ' · ' + ctx.link.url : ''}`, end: cal }), 'text/calendar'));
}

function paintTrack() {
  const el = $('#sh-track', dlg); if (!el || !ctx) return;
  const s = state.saved.get(ctx.id);
  if (!s) { el.innerHTML = `<div class="sec-title">Mi seguimiento</div><div class="row"><p class="muted" style="flex:1">Guarda el proceso para asignarle estado y notas.</p><button class="btn" id="sh-save" type="button">${icon('star')} Guardar</button></div>`; $('#sh-save', el).onclick = (e) => busy(e.currentTarget, async () => { await toggleSaved(ctx.row); $('#sh-star', dlg)?.setAttribute('aria-pressed', 'true'); paintTrack(); toast('Guardado en Mi seguimiento'); }); return; }
  el.innerHTML = `<div class="sec-title">Mi seguimiento</div>
    <div class="grid2"><label class="f">Estado personal<select id="sh-status">${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${s.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="f">Nota (máx. 1.000)<textarea id="sh-note" maxlength="1000" rows="2" placeholder="Ej.: Confirmar adenda y contrato de experiencia">${esc(s.note)}</textarea></label></div>
    <p class="small muted">Este estado es personal y es independiente del dictamen del análisis.</p>`;
  $('#sh-status', el).onchange = async (e) => { try { await updateSaved(ctx.id, { status: e.target.value }); toast('Estado actualizado'); paintSteps(); } catch (err) { toastError(err); } };
  $('#sh-note', el).onchange = async (e) => { try { await updateSaved(ctx.id, { note: e.target.value.slice(0, 1000) }); toast('Nota guardada'); } catch (err) { toastError(err); } };
}

function metric(report) {
  if (report.identified_score === null || report.identified_score === undefined) return '<p class="muted">Sin base: no hay requisitos computables todavía.</p>';
  const okW = Number(report.identified_score) || 0, pend = Number(report.pending_pct) || 0, rest = Math.max(0, 100 - okW - pend);
  return `<div class="meter"><div class="row small"><b class="num">${okW} %</b><span class="muted">acreditado</span><b class="num">${pend} %</b><span class="muted">pendiente de verificación</span>${rest ? `<b class="num">${Math.round(rest * 10) / 10} %</b><span class="muted">no cumple o sin evidencia</span>` : ''}</div>
    <div class="bar" role="img" aria-label="${okW} % acreditado, ${pend} % pendiente"><span style="width:${okW}%;background:var(--ok)"></span><span style="width:${pend}%;background:var(--warn)"></span><span style="width:${rest}%;background:var(--bad)"></span></div>
    <p class="small muted">${report.coverage?.complete ? 'Cobertura documental completa.' : 'Revisión parcial: los porcentajes describen solo los requisitos identificados en los documentos leídos.'} No es probabilidad de adjudicación.</p></div>`;
}

const MATCH = { yes: ['Lo cubres', 'ok', 'cubiertas'], partial: ['Parcial', 'warn', 'parciales'], no: ['No está en tu perfil', 'bad', 'sin cubrir'], todo: ['Por aportar', 'acc', 'por aportar'], info: ['Informativo', '', 'informativas'] };

/** Exigencias agrupadas por categoría, con su cruce contra el perfil. */
function asksHTML(asks, { withFile = false, openFirst = 2 } = {}) {
  const groups = ASK_CATEGORIES.map(([k, l]) => [k, l, asks.filter((a) => a.category === k)]).filter(([, , list]) => list.length);
  return groups.map(([, label, list], i) => {
    const count = (st) => list.filter((a) => (a.match?.status || 'info') === st).length;
    const badges = ['yes', 'partial', 'no', 'todo'].filter((st) => count(st)).map((st) => `<span class="tag ${MATCH[st][1]}">${count(st)} ${MATCH[st][2]}</span>`).join('');
    return `<details class="more ask-group" ${i < openFirst ? 'open' : ''}><summary>${esc(label)} (${list.length}) ${badges}</summary>
      <ul class="asks">${list.map((a) => {
        const st = a.match?.status || 'info'; const [ml, mc] = MATCH[st] || MATCH.info;
        const meta = [a.match?.by && st !== 'no' ? `Con: ${a.match.by}` : '', a.match?.note && st !== 'info' ? a.match.note : '', withFile && a.file ? a.file : '', a.loc].filter(Boolean);
        return `<li class="ask-row"><span class="tag ${mc}">${esc(ml)}</span><div><div>${esc(a.text)}</div>${(a.details || []).length ? `<ul class="ask-details">${a.details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}${meta.length ? `<div class="small muted">${meta.map(esc).join(' · ')}</div>` : ''}</div></li>`;
      }).join('')}</ul></details>`;
  }).join('');
}

/** Barra de cobertura: cuántas exigencias comparables cubre el perfil. */
function coverageHTML(cov, todo = 0) {
  if (!cov || !cov.graded) return todo ? `<p class="small" style="margin:0"><b>${todo}</b> documento(s) o formato(s) por aportar.</p>` : '';
  const pc = (n) => Math.round((n / cov.graded) * 100);
  const missing = cov.missing ?? cov.graded - cov.covered - cov.partial;
  return `<div class="meter"><div class="row small" style="gap:10px"><span><b class="num">${cov.covered}</b> cubiertas</span><span><b class="num">${cov.partial}</b> parciales</span><span><b class="num">${missing}</b> sin cubrir</span><span class="muted">de ${cov.graded} comparables con tu perfil${todo ? ` · ${todo} por aportar` : ''}</span></div>
    <div class="bar" role="img" aria-label="${cov.covered} cubiertas, ${cov.partial} parciales, ${missing} sin cubrir"><span style="width:${pc(cov.covered)}%;background:var(--ok)"></span><span style="width:${pc(cov.partial)}%;background:var(--warn)"></span><span style="width:${pc(missing)}%;background:var(--bad)"></span></div></div>`;
}

/** Lo que piden en esta oferta: objeto y exigencias de todos los documentos leídos, cruzadas con el perfil. */
function offerAsksHTML(exp) {
  const con = consolidateAsks(exp.filter((x) => x.summary_status === 'ready').map((x) => ({ filename: x.filename, summary: x.summary })), ctx.row?.descripci_n_del_procedimiento || ctx.row?.nombre_del_procedimiento || '');
  const pending = exp.filter((x) => x.summary_status !== 'ready' || !Array.isArray(x.summary?.asks)).length;
  if (!con.asks.length && !con.object) return '';
  const todo = con.asks.filter((a) => a.match?.status === 'todo').length;
  return `<section class="offer-asks stack">
    <div class="row"><div class="sec-title" style="margin:0">Lo que piden en esta oferta</div><span class="spacer"></span><span class="small muted">${con.docs} documento${con.docs === 1 ? '' : 's'} leído${con.docs === 1 ? '' : 's'}${pending ? ` · ${pending} en preparación` : ''}</span></div>
    ${con.object ? `<div class="doc-object"><span class="small muted">Qué se contrata</span><div>${esc(con.object.text)}</div><span class="small muted">${esc([con.object.file, con.object.loc].filter(Boolean).join(' · '))}</span></div>` : ''}
    ${coverageHTML(con.coverage, todo)}
    ${con.asks.length ? asksHTML(con.asks, { withFile: true, openFirst: 3 }) : '<p class="small muted" style="margin:0">Las exigencias aparecen cuando Radar termina de leer los documentos.</p>'}
    <p class="small muted" style="margin:0">«Lo cubres» y «Parcial» se calculan con tu catálogo de productos y servicios, palabras clave, certificaciones, equipo, experiencia e indicadores registrados en Mi perfil. Confirma cada punto antes de ofertar.</p>
  </section>`;
}

/** Tarjeta de documento: qué se contrata, resumen, lo que pide (cruzado con el perfil) y datos clave. */
function docCard(x, closed, working) {
  const [l, k] = SRC_STATUS[x.read_status] || [x.read_status, ''];
  const sm = x.summary_status === 'ready' ? x.summary || {} : null;
  const fit = sm?.fit || {};
  const lv = typeof fit.score === 'number' ? levelOf(fit.score)[3] : '';
  const asks = Array.isArray(sm?.asks) ? sm.asks : null;
  const todo = asks ? asks.filter((a) => a.match?.status === 'todo').length : 0;
  return `<article class="doc-card">
    <div class="row" style="gap:8px"><b style="overflow-wrap:anywhere">${esc(x.filename)}</b><span class="tag">${esc(x.kind === 'soporte' ? (x.requirement_key ? 'Soporte de requisito' : 'Soporte general') : DOC_TYPE_LABELS[x.doc_type] || x.doc_type)}</span><span class="tag ${k}">${esc(l)}</span><span class="spacer"></span>
      ${typeof fit.score === 'number' ? `<span class="row small lv-${lv}" style="gap:6px"><span class="muted">${x.kind === 'soporte' ? 'Acredita' : 'Ajuste con tu perfil'}</span><span class="mini-bar" style="width:90px"><span style="width:${fit.score}%"></span></span><b class="num">${fit.score} %</b></span>` : ''}
      ${closed ? '' : `<button class="icon-btn" data-deldoc="${x.id}" aria-label="Eliminar ${esc(x.filename)}" title="Eliminar">${icon('trash')}</button>`}</div>
    <div class="small muted">${x.pages ? x.pages + ' págs · ' : ''}${(x.text_chars || 0).toLocaleString('es-CO')} caracteres${sm ? ' · resumen ' + (sm.engine === 'ai' ? 'con IA' : 'automático') : ''}</div>
    ${sm ? `${sm.object?.text ? `<div class="doc-object"><span class="small muted">Qué se contrata</span><div>${esc(sm.object.text)}</div>${sm.object.loc ? `<span class="small muted">${esc(sm.object.loc)}</span>` : ''}</div>` : ''}
      <p style="margin:0">${esc(sm.summary || '')}</p>
      ${(sm.alerts || []).length ? `<div class="note warn small"><b>Atención:</b> ${sm.alerts.map(esc).join(' · ')}</div>` : ''}
      ${asks ? `${coverageHTML(sm.coverage, todo)}${asks.length ? `<details class="more" open><summary>Lo que pide este documento (${asks.length})</summary><div style="margin-top:6px">${asksHTML(asks, { openFirst: 1 })}</div></details>` : ''}` : ''}
      ${(fit.aligned || []).length || (fit.gaps || []).length ? `<details class="more"${asks ? '' : ' open'}><summary>Coincidencias y brechas con tu empresa</summary><div class="grid2" style="margin-top:6px">
        ${(fit.aligned || []).length ? `<div class="note ok small"><b>Coincide con tu empresa</b><ul>${fit.aligned.map((y) => `<li>${esc(y)}</li>`).join('')}</ul></div>` : '<div></div>'}
        ${(fit.gaps || []).length ? `<div class="note bad small"><b>Te falta o debes preparar</b><ul>${fit.gaps.map((y) => `<li>${esc(y)}</li>`).join('')}</ul></div>` : '<div></div>'}
      </div></details>` : ''}
      ${(sm.key_facts || []).length ? `<details class="more"><summary>Datos clave del documento (${sm.key_facts.length})</summary><dl class="facts" style="margin-top:8px">${sm.key_facts.map((f) => `<dt>${esc(f.label)}</dt><dd>${esc(f.value)}${f.loc ? ` <span class="small muted">· ${esc(f.loc)}</span>` : ''}</dd>`).join('')}</dl></details>` : ''}`
      : `<p class="small muted" style="margin:0">${working ? 'Resumen en preparación…' : x.text_chars ? 'Se resume en el próximo análisis (arranca solo).' : 'Sin texto legible: se describe por su nombre en el próximo análisis.'}</p>`}
  </article>`;
}

function paintCase() {
  const el = $('#sh-case', dlg); if (!el || !ctx) return;
  paintJourney();
  clearTimeout(pollTimer);
  const c = ctx.caseRow;
  if (!c) {
    const ref = ctx.proc && !ctx.proc.canBid;
    el.innerHTML = ref ? `<div class="sec-title">Documentos del expediente</div>
      <p class="small">Este proceso ya no recibe ofertas, así que no hay oferta que analizar. Si quieres estudiarlo (propuesta ganadora, estudio de mercado, precio), abre un caso de referencia: Radar lista sus documentos, te dice qué contiene cada uno y los resume cuando los cargas.</p>
      <div class="row"><button class="btn" id="sh-opencase" type="button">Abrir caso de referencia</button></div>` : `<div class="sec-title">Análisis documental</div>
      <p>Abre un caso para listar los documentos oficiales del proceso, cargar el pliego y obtener requisitos citados, cumplimiento acreditado y un informe Word.</p>
      <div class="row"><button class="btn pri" id="sh-opencase" type="button">Abrir caso de análisis</button></div>`;
    $('#sh-opencase', el).onclick = (e) => busy(e.currentTarget, async () => { const r = await fn('case-open', { processId: ctx.id, origin: 'manual' }); ctx.caseRow = r.case; await loadCase(); paintEstimate(); paintCase(); paintSteps(); refreshCounts(); loadCases(); toast('Caso abierto'); });
    return;
  }
  const [stLabel, stCls] = CASE_STATUS[c.status] || [c.status, ''];
  const refOnly = !!ctx.proc && !ctx.proc.canBid && c.offer_status === 'none';
  const procClosed = isProcClosed();
  const cs = caseState({ ...c, proc: ctx.proc, score: c.estimate?.score ?? null, verdict: ctx.report?.verdict || null, viable: !!ctx.report?.viable, identified: ctx.report?.identified_score ?? null });
  const ir = c.initial_review || {};
  // Documentos oficiales sin duplicados (SECOP repite archivos entre el proceso y el contrato), con su función.
  const seenDoc = new Set();
  const loadedNames = new Set(ctx.docs.map((x) => normName(x.filename)));
  const off = (c.official_documents || []).filter((x) => { const k = normName(x.name) + ':' + x.size; if (seenDoc.has(k)) return false; seenDoc.add(k); return true; })
    .map((x) => ({ ...x, r: docRole(x.name, { contract: x.contract }), loaded: loadedNames.has(normName(x.name)) }));
  const groups = [['yes', 'Para preparar la oferta'], ['ref', 'Referencia: mercado, competencia y presupuesto'], ['no', 'Ejecución del contrato ya firmado']].map(([k, t]) => [k, t, off.filter((x) => x.r.need === k)]).filter(([, , l]) => l.length);
  const keyDocs = off.filter((x) => x.r.need === 'yes');
  ctx.official = off;
  const pullable = off.filter((x) => !x.loaded && x.r.need !== 'no').length;
  const exp = ctx.docs.filter((x) => x.kind === 'expediente');
  const sup = ctx.docs.filter((x) => x.kind === 'soporte');
  const closed = c.status === 'discarded';
  const working = ACTIVE.includes(c.status);
  const rep = ctx.report;
  el.innerHTML = `
    <div class="row"><div class="sec-title" style="margin:0">Análisis documental</div><span class="tag ${cs.cls}">${esc(cs.label)}</span>${cs.key !== 'working' && stLabel !== cs.label && !procClosed ? `<span class="tag ${stCls}">${esc(stLabel)}</span>` : ''}${c.auto ? '<span class="tag">Abierto automáticamente</span>' : ''}<span class="spacer"></span><span class="small muted">Actividad ${esc(ago(c.last_activity_at))}</span></div>
    ${c.stage_note ? `<p class="small muted">${esc(c.stage_note)}</p>` : ''}
    ${working ? '<div class="progress"><span style="width:60%"></span></div><p class="small muted">Puedes cerrar la ficha; el resultado llegará a tu bandeja de alertas.</p>' : ''}
    ${refOnly ? `<div class="note small"><b>Caso de referencia.</b> ${esc(ctx.proc.label)}: no hay oferta que preparar. Carga los documentos que quieras estudiar (propuesta del contratista, estudio de mercado, estudios previos) y Radar te dice qué contiene cada uno y cuánto se parece a lo que ofreces.</div>` : ''}
    ${exp.length ? offerAsksHTML(exp) : ''}
    ${ir.missing?.length && !refOnly ? `<div class="note warn"><b>Datos del perfil que faltan para acreditar requisitos habituales:</b> ${esc(ir.missing.join(', '))}. <a href="#/mi-perfil">Completar perfil</a></div>` : ''}

    <details class="more" ${exp.length ? '' : 'open'}><summary>1 · Documentos del expediente en SECOP II (${off.length})${keyDocs.length ? ` · ${keyDocs.filter((x) => x.loaded).length}/${keyDocs.length} clave cargados` : ''}</summary>
      <div class="stack" style="margin-top:10px">
        ${(pullable || !off.length) && !closed ? `<div class="pull-box stack">
          <div class="row"><button class="btn ${refOnly ? '' : 'pri'}" id="sh-pull" type="button">${icon('upload')} Traer documentos de SECOP</button><span class="small muted">Radar trae los documentos para ofertar (pliego, estudios previos, anexos, formatos y adendas), los carga y los analiza solo.</span></div>
          <details class="more small"><summary>Primera vez: instala el marcador «Enviar a Radar» (10 segundos)</summary>
            <ol style="margin:6px 0 0;padding-left:18px"><li>Muestra la barra de marcadores (Ctrl+Shift+B o Cmd+Shift+B).</li><li>Arrastra este botón a la barra: <a class="btn sm" id="sh-bm" href="${esc(bookmarkletCode())}">Enviar a Radar</a></li><li>Pulsa «Traer documentos de SECOP». En la ventana de SECOP que se abre, pulsa el marcador.</li></ol>
            <p class="muted" style="margin:6px 0 0">El marcador usa tu propio navegador (donde SECOP sí permite descargar), solo descarga los archivos públicos que Radar le pide y no usa tus credenciales.</p></details>
          <div class="small" id="sh-pull-st" role="status"></div></div>` : ''}
        <div class="note small"><b>¿Por qué se necesita tu navegador?</b> SECOP II bloquea las descargas que vienen de servidores (verificación anti-robots); desde tu navegador sí funcionan. Por eso Radar los trae a través de tu navegador con el marcador, o puedes descargarlos con un clic y arrastrarlos abajo. Luego Radar resume cada archivo, te dice qué pide y dónde, y lo cruza con tu perfil.</div>
        ${ir.docsNote ? `<div class="note warn">${esc(ir.docsNote)}</div>` : ''}
        ${off.length ? groups.map(([k, t, list]) => `<details class="more" ${k === 'yes' || (k === 'ref' && !keyDocs.length) ? 'open' : ''}><summary>${esc(t)} (${list.length})</summary><div class="scroll-x" style="margin-top:6px"><table class="t"><thead><tr><th>Documento</th><th>Qué contiene</th><th></th></tr></thead><tbody>
          ${list.slice(0, 60).map((o) => `<tr><td style="overflow-wrap:anywhere;min-width:180px"><b>${esc(o.name)}</b><div class="row small" style="gap:6px;margin-top:4px"><span class="tag">${esc(o.r.label)}</span><span class="tag ${o.r.need === 'yes' ? 'acc' : ''}">${esc(NEED_LABEL[o.r.need])}</span>${o.loaded ? '<span class="tag ok">Cargado</span>' : ''}</div><div class="small muted">${esc(fmtDate(o.date))}${o.size ? ' · ' + Math.max(1, Math.round(o.size / 1024)).toLocaleString('es-CO') + ' KB' : ''}</div></td><td class="small">${esc(o.r.what)}</td><td><a class="btn sm ${o.r.need === 'yes' && !o.loaded ? 'pri' : ''}" href="${esc(o.url)}" target="_blank" rel="noopener">Descargar</a></td></tr>`).join('')}
        </tbody></table></div></details>`).join('') : '<p class="muted small">El catálogo de archivos aún no lista documentos para este proceso. Descárgalos directamente desde el expediente en SECOP II.</p>'}
      </div>
    </details>

    <div class="stack">
      <div class="sec-title" style="margin:0">2 · Documentos cargados al caso</div>
      ${exp.length ? `<p class="small muted">Cada documento trae qué se contrata, un resumen, lo que pide (con su ubicación) y si tu perfil lo cubre.</p><div class="stack">${exp.map((x) => docCard(x, closed, working)).join('')}</div>` : ''}
      ${closed ? '' : refOnly ? `<details class="more"${exp.length ? ' open' : ''}><summary>Estudiar documentos de este proceso (opcional)</summary><div style="margin-top:8px">${uploader('expediente')}</div></details>` : uploader('expediente')}
    </div>

    ${closed || refOnly ? '' : `<div class="stack"><div class="sec-title" style="margin:0">3 · Confirmaciones en SECOP II</div>
      <p class="small muted">Estas verificaciones solo se pueden hacer en el portal. Son necesarias para considerar la cobertura completa.</p>
      ${ATTESTATIONS.map(([k, t]) => `<label class="check"><input type="checkbox" data-att="${k}" ${c.attestations?.[k] ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}
    </div>
    <div class="row"><button class="btn pri" id="sh-analyze" type="button" ${working || !exp.some((x) => x.text_chars > 0) ? 'disabled' : ''}>${rep ? 'Solicitar nuevo análisis' : 'Solicitar análisis'}</button>${working ? '<button class="btn" id="sh-refresh" type="button">Consultar resultado</button>' : ''}<span class="small muted">${exp.some((x) => x.text_chars > 0) ? '' : 'Carga al menos el pliego o la invitación con texto legible.'}</span></div>`}

    ${rep ? reportHTML(rep, closed) : ''}

    ${sup.length ? `<div class="stack"><div class="sec-title" style="margin:0">Soportes de la empresa (${sup.length})</div>${sup.map((x) => docCard(x, closed, working)).join('')}</div>` : ''}

    <div class="stack"><div class="sec-title" style="margin:0">Decisión de la empresa</div>
      ${closed ? '<div class="note bad">El caso está cerrado como no viable por decisión empresarial. Se conserva el dictamen.</div>' : procClosed ? `<div class="note ${ctx.proc.key === 'won' ? 'ok' : ctx.proc.key === 'offered' ? '' : 'warn'}"><b>Cerrado en SECOP II: ${esc(ctx.proc.label)}.</b> ${esc(ctx.proc.detail || '')} No requiere decisiones de la empresa en Radar.</div>` : c.offer_status === 'submitted' ? '<div class="note ok">La oferta ya fue presentada: el caso queda en seguimiento.</div>' : `<div class="row"><button class="btn" data-decide="continue" type="button">Continuar / actualizar</button><button class="btn" data-decide="pause" type="button" ${c.status === 'paused' ? 'disabled' : ''}>Pausar</button><button class="btn danger" data-decide="discard" type="button">Marcar no viable</button></div>`}
      ${ctx.decisions.length ? `<ul class="small" style="margin:0;padding-left:18px">${ctx.decisions.map((d) => `<li><b>${esc({ continue: 'Continuar', pause: 'Pausa', discard: 'No viable', prepare_offer: 'Borradores preparados', approve_offer: 'Oferta aprobada', submit_offer: 'Oferta presentada', withdraw_offer: 'Oferta retirada' }[d.action] || d.action)}</b> · ${esc(fmtDateTime(d.created_at))}: ${esc(d.reason)}</li>`).join('')}</ul>` : ''}
    </div>`;

  // Eventos
  wireUploader(el, 'expediente');
  $('#sh-pull', el)?.addEventListener('click', startPull);
  $('#sh-bm', el)?.addEventListener('click', (e) => { e.preventDefault(); toast('Arrastra este botón a tu barra de marcadores; se usa en la página de SECOP.'); });
  for (const b of $$('[data-deldoc]', el)) b.onclick = () => deleteDoc(b.dataset.deldoc);
  for (const cb of $$('[data-att]', el)) cb.onchange = async () => {
    const att = { ...(ctx.caseRow.attestations || {}), [cb.dataset.att]: cb.checked, at: new Date().toISOString() };
    try { await q(sb.from('cases').update({ attestations: att }).eq('id', c.id)); ctx.caseRow.attestations = att; toast('Confirmación registrada'); } catch (e) { cb.checked = !cb.checked; toastError(e); }
  };
  $('#sh-analyze', el)?.addEventListener('click', (e) => busy(e.currentTarget, requestAnalysis));
  $('#sh-refresh', el)?.addEventListener('click', (e) => busy(e.currentTarget, async () => { await loadCase(); paintCase(); paintSteps(); }));
  for (const b of $$('[data-decide]', el)) b.onclick = () => decide(b.dataset.decide);
  $('#sh-word', el)?.addEventListener('click', (e) => busy(e.currentTarget, downloadWord));
  for (const b of $$('[data-support]', el)) b.onclick = () => pickSupport(b.dataset.support, b.dataset.name);
  if (working) pollTimer = setTimeout(poll, 5000);
}

function reportHTML(rep, closed) {
  const verdictCls = rep.viable ? 'ok' : /No viable/.test(rep.verdict) ? 'bad' : 'warn';
  const reqs = rep.requirements || []; const sources = rep.sources || [];
  const byCat = CATEGORIES.map((cat) => [cat, reqs.filter((r) => r.category === cat)]);
  const outdated = Date.now() - new Date(rep.created_at).getTime() > 864e5;
  return `<div class="stack" style="border-top:1px solid var(--line);padding-top:14px">
    <div class="row"><div class="sec-title" style="margin:0">Dictamen</div><span class="spacer"></span><span class="small muted">Informe del ${esc(fmtDateTime(rep.created_at))} · ${rep.engine === 'ai' ? 'lectura asistida por IA con citas verificadas' : rep.engine === 'decision' ? 'decisión empresarial' : 'lectura automática por patrones'}</span></div>
    ${outdated && !closed ? '<div class="note warn">Este informe tiene más de 24 horas. Si cambió el expediente, tu perfil o tus soportes, solicita un nuevo análisis.</div>' : ''}
    <div class="verdict ${verdictCls}">${esc(rep.verdict)}</div>
    ${metric(rep)}
    <p class="desc">${esc(rep.summary)}</p>
    ${rep.engine !== 'decision' ? `<div class="scroll-x"><table class="t"><thead><tr><th>Categoría</th><th>Estado</th><th>Requisitos</th></tr></thead><tbody>${CATEGORIES.map((cat) => { const cr = (rep.category_reviews || []).find((x) => x.category === cat) || {}; const n = reqs.filter((r) => r.category === cat).length; return `<tr><td>${esc(cat)}</td><td><span class="tag ${cr.status === 'reviewed' ? 'ok' : cr.status === 'not_required' ? '' : 'warn'}">${esc({ reviewed: 'Revisada', not_found: 'Sin hallazgos en lo leído', not_required: 'No exigida' }[cr.status] || '—')}</span><div class="small muted">${esc(cr.note || '')}</div></td><td class="num">${n}</td></tr>`; }).join('')}</tbody></table></div>` : ''}
    ${(rep.favorable || []).length ? `<div class="note ok"><b>Puntos a favor</b><ul>${rep.favorable.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${(rep.gaps || []).length ? `<div class="note warn"><b>Brechas</b><ul>${rep.gaps.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${reqs.length ? `<div class="stack" style="gap:8px">${byCat.filter(([, list]) => list.length).map(([cat, list]) => `<div class="eyebrow">${esc(cat)}</div>${list.map((r) => { const [l, k] = REQ_STATUS[r.status] || [r.status, '']; const src = sources[r.sourceIndex]; return `<details class="req"><summary><span class="dot ${r.status}"></span><span><b>${esc(r.name)}</b><span class="small muted"> · ${r.mandatory ? 'Obligatorio' : 'Condicional o ponderable'} · peso ${r.weight}</span></span><span class="tag ${k}">${esc(l)}</span></summary>
      <div class="body">
        ${r.quote ? `<blockquote>«${esc(r.quote)}»</blockquote>` : ''}
        <div class="small muted">Fuente: ${esc(src?.title || '—')} · ${esc(r.location || '')}</div>
        ${r.reason ? `<p>${esc(r.reason)}</p>` : ''}
        ${r.companyEvidence ? `<p><b>Evidencia de la empresa:</b> ${esc(r.companyEvidence)}</p>` : ''}
        ${r.support && !closed ? `<div class="note"><b>Soporte solicitado:</b> ${esc(r.support.name)}<br>${esc(r.support.instructions)}<div class="row" style="margin-top:8px"><button class="btn sm" type="button" data-support="${esc(r.key)}" data-name="${esc(r.support.name)}">${icon('upload')} Adjuntar soporte</button></div></div>` : ''}
      </div></details>`; }).join('')}`).join('')}</div>` : ''}
    ${sources.length ? `<details class="more"><summary>Registro de documentos (${sources.length})</summary><div class="scroll-x" style="margin-top:8px"><table class="t"><tbody>${sources.map((s) => { const [l, k] = SRC_STATUS[s.status] || [s.status, '']; return `<tr><td style="overflow-wrap:anywhere">${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title)}${s.detail ? `<div class="small muted">${esc(s.detail)}</div>` : ''}</td><td>${esc(DOC_TYPE_LABELS[s.doc_type] || '')}</td><td><span class="tag ${k}">${esc(l)}</span></td></tr>`; }).join('')}</tbody></table></div></details>` : ''}
    ${(rep.preparation || []).length ? `<div class="stack"><div class="sec-title" style="margin:0">Preparación de la oferta</div>${rep.viable ? '' : '<p class="small muted">Lista orientativa: el caso aún no cumple las condiciones de viabilidad.</p>'}<ul style="margin:0;padding-left:18px">${rep.preparation.map((p) => `<li><b>${esc(p.name)}</b> <span class="tag">${esc({ format: 'Formato', support: 'Soporte', online: 'En SECOP II' }[p.kind] || p.kind)}</span>${p.required ? ' <span class="tag warn">Obligatorio</span>' : ''}<div class="small">${esc(p.instructions)}</div><div class="small muted">Fuente: ${esc(p.source || '')}</div></li>`).join('')}</ul></div>` : ''}
    <div class="row"><button class="btn" id="sh-word" type="button">${icon('doc')} Descargar informe Word</button></div>
  </div>`;
}

function uploader(kind, reqKey = '') {
  return `<div class="drop" data-drop="${kind}" data-req="${esc(reqKey)}">
    <b>${kind === 'expediente' ? 'Carga los documentos del expediente' : 'Carga el soporte'}</b>
    <span class="small muted">Arrastra aquí o selecciona · PDF, Word, Excel, CSV, TXT, imágenes o ZIP · hasta 20 MiB por archivo</span>
    <label class="btn sm">${icon('upload')} Seleccionar archivos<input type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.jpg,.jpeg,.png,.zip" hidden data-file="${kind}"></label>
    <div class="stack small" data-queue style="width:100%;text-align:left"></div>
  </div>`;
}

function wireUploader(root, kind) {
  const drop = $(`[data-drop="${kind}"]`, root); if (!drop) return;
  const input = $(`[data-file="${kind}"]`, drop);
  input.onchange = () => { uploadFiles([...input.files], kind, drop.dataset.req || null, $('[data-queue]', drop)); input.value = ''; };
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); uploadFiles([...e.dataTransfer.files], kind, drop.dataset.req || null, $('[data-queue]', drop)); });
}

async function uploadFiles(files, kind, reqKey, queueEl) {
  if (!files.length || !ctx?.caseRow) return;
  const { extractText, validateFile, mimeOf } = await import('../lib/extract.js');
  const c = ctx.caseRow; const uid = state.user.id;
  let uploaded = 0;
  for (const file of files.slice(0, 20)) {
    const line = document.createElement('div');
    line.innerHTML = `<div class="row"><span style="flex:1;overflow-wrap:anywhere">${esc(file.name)}</span><span class="muted" data-st>Validando…</span></div><div class="progress"><span style="width:5%"></span></div>`;
    queueEl.appendChild(line);
    const st = $('[data-st]', line), bar = $('.progress span', line);
    try {
      const { ext } = await validateFile(file);
      st.textContent = 'Leyendo texto…';
      const ex = await extractText(file, (p) => { bar.style.width = Math.round(10 + p * 60) + '%'; });
      st.textContent = 'Subiendo…'; bar.style.width = '75%';
      const fid = crypto.randomUUID();
      const base = `${uid}/${c.id}/${fid}`;
      // El tipo lo define la extensión: los archivos que llegan de SECOP traen tipos genéricos que el almacenamiento rechaza.
      const body = file.type === mimeOf(file.name) ? file : new File([file], file.name, { type: mimeOf(file.name) });
      const up1 = await sb.storage.from('expedientes').upload(`${base}.${ext}`, body, { contentType: mimeOf(file.name), upsert: false });
      if (up1.error) throw new Error('No se pudo subir el archivo: ' + up1.error.message);
      let textPath = null;
      if (ex.segments.length) {
        const blob = new Blob([JSON.stringify({ version: 1, source: file.name, segments: ex.segments, pages: ex.pages })], { type: 'application/json' });
        const up2 = await sb.storage.from('expedientes').upload(`${base}.json`, blob, { contentType: 'application/json', upsert: false });
        if (up2.error) throw new Error('No se pudo guardar el texto extraído: ' + up2.error.message);
        textPath = `${base}.json`;
      }
      bar.style.width = '90%';
      await q(sb.from('case_documents').insert({
        case_id: c.id, user_id: uid, kind, doc_type: kind === 'soporte' ? 'support' : guessDocType(file.name), requirement_key: reqKey,
        filename: file.name.slice(0, 255), mime: mimeOf(file.name), size_bytes: file.size, storage_path: `${base}.${ext}`, text_path: textPath,
        pages: ex.pages, text_chars: ex.chars, read_status: ex.status,
      }));
      bar.style.width = '100%';
      st.textContent = ex.status === 'read' ? 'Listo' : ex.status === 'partial' ? 'Listo · lectura parcial' : 'Guardado · sin texto legible';
      if (ex.detail) line.insertAdjacentHTML('beforeend', `<div class="small muted">${esc(ex.detail)}</div>`);
      uploaded++;
    } catch (e) {
      st.textContent = 'Error'; bar.style.background = 'var(--bad)';
      line.insertAdjacentHTML('beforeend', `<div class="small" style="color:var(--bad)">${esc(e.message || e)}</div>`);
    }
  }
  if (!uploaded) return;
  await loadCase();
  // Análisis automático: con texto legible del expediente, cada carga dispara (o encadena) una nueva revisión.
  const readable = ctx.docs.some((x) => x.kind === 'expediente' && x.text_chars > 0);
  const st = ctx.caseRow.status;
  if (readable && ['awaiting_documents', 'ready', 'attention'].includes(st)) {
    try { await requestAnalysis(true); toast(`${uploaded} archivo${uploaded === 1 ? '' : 's'} cargado${uploaded === 1 ? '' : 's'}. Análisis automático en curso.`); return; } catch (e) { toastError(e); }
  } else if (readable && ACTIVE.includes(st)) {
    toast('Archivos cargados. Al terminar el análisis en curso, Radar vuelve a analizar con ellos.');
  } else {
    toast(`${uploaded} archivo${uploaded === 1 ? '' : 's'} cargado${uploaded === 1 ? '' : 's'}`);
  }
  paintCase(); paintSteps(); loadCases();
}

/** Recibe documentos cuando el usuario pulsó «Enviar a Radar» en SECOP II (SECOP abrió a Radar). */
export function receiveFromSecop(win) { startPull(win); }

/** Trae los documentos del expediente a través del navegador del usuario (marcador en SECOP II). */
function startPull(secopWin = null) {
  const c = ctx?.caseRow; if (!c) return;
  const st = $('#sh-pull-st', dlg);
  const url = ctx.link?.url || c.initial_review?.link?.url;
  if (!url && !secopWin) { toast('No hay enlace público del expediente para abrir.', 'err'); return; }
  let total = 0;
  // Elige qué traer: la lista de la página de SECOP (siempre al día) o, si no llega, el catálogo de Datos Abiertos.
  const choose = (pageDocs) => {
    const loaded = new Set((ctx?.docs || []).map((x) => normName(x.filename)));
    const fromPage = pageDocs.map((d) => ({ ...d, r: docRole(d.name) })).filter((d) => !loaded.has(normName(d.name)));
    const src = fromPage.length ? fromPage : (ctx?.official || []).filter((x) => !x.loaded).map((x) => ({ id: x.id, name: x.name, url: x.url, r: x.r }));
    // Primero lo que define la oferta (adendas, pliego, estudios previos, anexo técnico), luego formatos.
    const PRI = { adenda: 0, pliego: 1, study: 2, technical: 3, schedule: 4, format: 5 };
    let want = src.filter((d) => d.r.need === 'yes').sort((a, b) => (PRI[a.r.role] ?? 9) - (PRI[b.r.role] ?? 9));
    if (!want.length) want = src.filter((d) => d.r.need === 'ref' && d.r.role !== 'budget');
    want = want.slice(0, 15); total = want.length;
    return want;
  };
  const files = []; const failed = [];
  const say = (h) => { const e = $('#sh-pull-st', dlg); if (e) e.innerHTML = h; };
  const handlers = {
    onReady: (n) => say(n ? `<b>SECOP conectado.</b> Trayendo ${n} documento${n === 1 ? '' : 's'}…` : 'SECOP conectado: no hay documentos nuevos por traer.'),
    onFile: (f) => { if (f.ok) files.push(f.file); else failed.push(f.name); say(`Recibidos ${files.length} de ${total}${failed.length ? ` · ${failed.length} con error` : ''}…`); },
    onDone: async () => {
      if (!secopWin) { try { bridge.window?.close(); } catch { /* la ventana pudo cerrarse */ } }
      say(total ? `Recibidos ${files.length} de ${total}. Cargando al caso y analizando…` : 'Ya tienes cargados los documentos del expediente.');
      if (failed.length) toast(`SECOP no entregó: ${failed.join(', ')}. Si pidió verificar que eres humano, hazlo y vuelve a intentar.`, 'err');
      if (files.length) { const drop = $('[data-drop="expediente"]', dlg); await uploadFiles(files, 'expediente', null, $('[data-queue]', drop) || document.createElement('div')); }
    },
    onTimeout: () => say('No llegó respuesta del marcador. Pulsa de nuevo «Traer documentos de SECOP».'),
  };
  const bridge = secopWin ? connectSecop(secopWin, choose, handlers, { hello: true }) : pullFromSecop(url, choose, handlers);
  if (secopWin) { const det = $('#sh-pull', dlg)?.closest('details'); if (det) det.open = true; say('<b>Conectando con SECOP II…</b>'); return; }
  if (!bridge.window) { bridge.cancel(); say('Tu navegador bloqueó la ventana de SECOP: permite ventanas emergentes de este sitio y vuelve a intentarlo.'); return; }
  if (st) st.innerHTML = `<b>Se abrió el expediente en SECOP II.</b> Allí pulsa el marcador «Enviar a Radar». Si SECOP te pide verificar que eres humano, hazlo y vuelve a pulsar el marcador.`;
}

async function pickSupport(reqKey, name) {
  const input = document.createElement('input');
  input.type = 'file'; input.multiple = true; input.accept = '.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.jpg,.jpeg,.png,.zip';
  input.onchange = async () => {
    const holder = document.createElement('div'); holder.className = 'stack small';
    $('#sh-case', dlg)?.prepend(holder);
    holder.insertAdjacentHTML('afterbegin', `<b>Soporte para: ${esc(name)}</b>`);
    await uploadFiles([...input.files], 'soporte', reqKey, holder);
  };
  input.click();
}

async function deleteDoc(id) {
  const d = ctx.docs.find((x) => x.id === id); if (!d) return;
  const ok = await confirmDialog({ title: 'Eliminar archivo', body: `Se eliminará «${esc(d.filename)}» del caso. Para que el dictamen lo refleje, solicita un nuevo análisis.`, confirmText: 'Eliminar', danger: true });
  if (!ok) return;
  try {
    await sb.storage.from('expedientes').remove([d.storage_path, d.text_path].filter(Boolean));
    await q(sb.from('case_documents').delete().eq('id', id));
    await loadCase(); paintCase(); loadCases(); toast('Archivo eliminado');
  } catch (e) { toastError(e); }
}

async function requestAnalysis(silent = false) {
  const c = await q(sb.rpc('request_analysis', { p_case: ctx.caseRow.id }));
  ctx.caseRow = c;
  try { await fn('analyze', { caseId: c.id }); } catch (e) { if (!silent) toast(e.message, 'err'); }
  await loadCase(); paintCase(); paintSteps(); refreshCounts(); loadCases();
  if (!silent) toast('Análisis en curso. Te avisaremos en la bandeja.');
}

async function poll() {
  if (!ctx?.caseRow || !dlg?.open) return;
  const prev = ctx.caseRow.status;
  try { await loadCase(); } catch { /* reintento en el siguiente turno */ }
  if (!ctx) return;
  if (ctx.caseRow.status !== prev || !ACTIVE.includes(ctx.caseRow.status)) { paintEstimate(); paintCase(); paintOffer(); paintSteps(); refreshCounts(); loadCases(); if (ctx.caseRow.status === 'ready') toast(ctx.caseRow.offer_status === 'pending_approval' ? 'Caso viable: borradores de oferta listos para tu aprobación' : 'Informe disponible'); }
  else pollTimer = setTimeout(poll, 5000);
}

async function decide(action) {
  const titles = { continue: 'Continuar / actualizar', pause: 'Pausar el caso', discard: 'Marcar no viable' };
  const bodies = { continue: 'Registra por qué continúas. Si hay documentos legibles, el caso vuelve a la cola de análisis.', pause: 'El procesamiento se suspende hasta que elijas Continuar / actualizar. Los archivos se conservan.', discard: 'El caso se cierra como no viable por decisión empresarial. Se conservan los hallazgos y ya no podrá reanudarse.' };
  const reason = await confirmDialog({ title: titles[action], body: bodies[action], confirmText: titles[action], danger: action === 'discard', input: { label: 'Justificación', multiline: true, min: 5, max: 2000, hint: 'Entre 5 y 2.000 caracteres.' } });
  if (!reason) return;
  try {
    await q(sb.rpc('record_decision', { p_case: ctx.caseRow.id, p_action: action, p_reason: reason.trim() }));
    await loadCase();
    if (action === 'continue' && ctx.caseRow.status === 'queued') { try { await fn('analyze', { caseId: ctx.caseRow.id }); } catch { /* lo toma el turno programado */ } await loadCase(); }
    paintCase(); paintOffer(); paintSteps(); refreshCounts(); loadCases(); toast('Decisión registrada');
  } catch (e) { toastError(e); }
}

async function downloadWord() {
  const { buildReportDocx } = await import('../lib/report.js');
  const blob = await buildReportDocx({ report: ctx.report, caseRow: ctx.caseRow, profile: state.profile });
  download(`informe-radar-${(ctx.row.referencia_del_proceso || ctx.id).replace(/[^\w-]+/g, '_').slice(0, 60)}.docx`, blob);
}

/** El proceso ya no admite acciones de oferta en SECOP II (adjudicado, ganado, ofertado, cancelado, directa…). */
function isProcClosed() {
  const p = ctx?.proc;
  return !!p && !p.canBid && !['rfi'].includes(p.key) && ctx.caseRow?.offer_status !== 'approved' && ctx.caseRow?.offer_status !== 'pending_approval';
}

function paintSteps() {
  const el = $('#sh-steps', dlg); if (!el || !ctx) return;
  if (isProcClosed()) {
    const p = ctx.proc;
    const names = ['Afinidad', 'Lectura documental', 'Dictamen', 'Preparación', 'Validación de la empresa', 'Presentación en SECOP', 'Seguimiento'];
    const all = p.key === 'won' || p.key === 'offered' || p.key === 'lost';
    el.innerHTML = `<div class="row"><div class="sec-title" style="margin:0">De la oportunidad a la presentación</div><span class="spacer"></span><span class="tag ${esc(p.tone)}">${esc(p.short)}</span></div>
      <div class="milestones">${names.map((n, i) => `<div class="${all ? 'done' : ''}"><i></i>${i + 1}. ${n}</div>`).join('')}</div>
      <p class="small muted" style="margin:0">${p.key === 'won' ? 'Proceso ganado: el seguimiento continúa en la ejecución del contrato en SECOP II.' : p.key === 'offered' ? 'Tu oferta ya está en SECOP II: Radar sigue el resultado y te avisa.' : 'Proceso cerrado en SECOP II: no hay pasos pendientes.'}</p>`;
    return;
  }
  const aff = profileAffinity(ctx.row, state.profile);
  const rep = ctx.report; const att = ctx.caseRow?.attestations || {}; const saved = state.saved.get(ctx.id);
  const done = [aff.eligible, !!rep && (rep.sources || []).some((s) => s.status === 'read'), !!rep && rep.engine !== 'decision', !!rep?.viable && (rep.preparation || []).length > 0, att.company === true, saved?.status === 'presentada', att.receipt === true];
  const names = ['Afinidad', 'Lectura documental', 'Dictamen', 'Preparación', 'Validación de la empresa', 'Presentación en SECOP', 'Seguimiento'];
  el.innerHTML = `<div class="row"><div class="sec-title" style="margin:0">De la oportunidad a la presentación</div><span class="spacer"></span><b class="num">${done.filter(Boolean).length}/7</b></div>
    <div class="milestones">${names.map((n, i) => `<div class="${done[i] ? 'done' : ''}"><i></i>${i + 1}. ${n}</div>`).join('')}</div>
    ${ctx.caseRow && ctx.caseRow.status !== 'discarded' ? `<label class="check"><input type="checkbox" data-att2="company" ${att.company ? 'checked' : ''}><span>Validé anexos, precio, vigencias, firmas, adendas y facultades de la oferta.</span></label>
    <label class="check"><input type="checkbox" data-att2="receipt" ${att.receipt ? 'checked' : ''}><span>Presenté en SECOP II y conservo el comprobante de envío.</span></label>` : ''}
    <p class="small muted">La presentación, el cuestionario de oferta y el seguimiento oficial se hacen con tu cuenta de proveedor en SECOP II. Marca «Oferta presentada» en Mi seguimiento cuando confirmes el envío.</p>`;
  for (const cb of $$('[data-att2]', el)) cb.onchange = async () => {
    const a = { ...(ctx.caseRow.attestations || {}), [cb.dataset.att2]: cb.checked };
    try { await q(sb.from('cases').update({ attestations: a }).eq('id', ctx.caseRow.id)); ctx.caseRow.attestations = a; paintSteps(); } catch (e) { cb.checked = !cb.checked; toastError(e); }
  };
}

window.addEventListener('popstate', () => { if (dlg?.open && !location.hash.startsWith('#/proceso/')) dlg.close(); });
