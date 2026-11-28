// Análisis de viabilidad: bandeja de casos, dictámenes e informes Word.
import { sb, q } from '../lib/supa.js';
import { state } from '../lib/store.js';
import { $, $$, esc, toastError, busy, download, ago, moneyShort, dueLabel } from '../lib/ui.js';
import { openProcess } from './sheet.js';

const STATUS = { awaiting_documents: ['Esperando documentos', 'warn'], queued: ['En cola', 'acc'], reading: ['Leyendo documentos', 'acc'], comparing: ['Comparando', 'acc'], ready: ['Informe disponible', 'ok'], attention: ['Requiere atención', 'bad'], paused: ['Pausado', ''], discarded: ['Descartado', 'bad'] };
const FILTERS = [['all', 'Todos'], ['viable', 'Viables'], ['notviable', 'No viables'], ['verify', 'Por verificar'], ['progress', 'En proceso']];

export async function render(view) {
  let filter = 'all';
  view.innerHTML = `<div class="page-head"><h1>Análisis de viabilidad</h1><p>Cada caso lee los documentos del expediente que cargas, identifica requisitos con cita textual y calcula el cumplimiento acreditado frente a tu perfil y soportes. La cola se procesa cada 5 minutos; hasta 10 casos activos por cuenta.</p></div>
  <div class="row" style="margin-bottom:12px"><div class="seg">${FILTERS.map(([k, v]) => `<button type="button" data-f="${k}" aria-pressed="${k === filter}">${v}</button>`).join('')}</div><span class="spacer"></span><button class="btn sm" id="an-refresh" type="button">Actualizar estados</button></div>
  <div id="an-list" class="list"></div>`;

  let cases = [], reports = new Map();
  async function load() {
    cases = await q(sb.from('cases').select('id,process_id,status,stage_note,snapshot,last_activity_at,created_at').order('last_activity_at', { ascending: false }).limit(200));
    const ids = cases.map((c) => c.id);
    reports = new Map();
    if (ids.length) {
      const reps = await q(sb.from('reports').select('*').in('case_id', ids).order('created_at', { ascending: false }));
      for (const r of reps) if (!reports.has(r.case_id)) reports.set(r.case_id, r);
    }
  }
  function matches(c) {
    const r = reports.get(c.id);
    if (filter === 'viable') return r?.viable;
    if (filter === 'notviable') return r && /No viable/.test(r.verdict);
    if (filter === 'verify') return r && !r.viable && !/No viable/.test(r.verdict);
    if (filter === 'progress') return ['awaiting_documents', 'queued', 'reading', 'comparing', 'attention'].includes(c.status);
    return true;
  }
  function paint() {
    const list = $('#an-list');
    if (!list) return;
    const shown = cases.filter(matches);
    if (!shown.length) { list.innerHTML = `<div class="empty"><h2>${cases.length ? 'Nada en este filtro' : 'Aún no tienes casos'}</h2><p>Abre un proceso y pulsa «Abrir caso de análisis». Con tu perfil guardado, Radar lo hace solo al abrir un proceso afín.</p><a class="btn pri" href="#/para-mi-perfil">Ver procesos afines</a></div>`; return; }
    list.innerHTML = shown.map((c) => {
      const r = reports.get(c.id); const s = c.snapshot || {}; const [l, k] = STATUS[c.status] || [c.status, '']; const due = dueLabel(s.fecha_de_recepcion_de);
      const vcls = r ? (r.viable ? 'ok' : /No viable/.test(r.verdict) ? 'bad' : 'warn') : '';
      return `<article class="card"><div class="stack" style="gap:6px;min-width:0">
        <div class="ent">${esc(s.entidad || '')} · <span class="mono">${esc(s.referencia_del_proceso || c.process_id)}</span></div>
        <h3><a href="#/proceso/${encodeURIComponent(c.process_id)}" data-open="${esc(c.process_id)}">${esc(s.descripci_n_del_procedimiento || s.nombre_del_procedimiento || c.process_id)}</a></h3>
        <div class="tags"><span class="tag ${k}">${esc(l)}</span>${r ? `<span class="tag ${vcls}">${esc(r.verdict)}</span>` : ''}${r && r.identified_score !== null ? `<span class="tag">Acreditado ${r.identified_score} % · pendiente ${r.pending_pct ?? 0} %</span>` : ''}${r ? `<span class="tag">${r.coverage?.complete ? 'Cobertura completa' : 'Revisión parcial'}</span>` : ''}</div>
        <p class="small muted">${esc(c.stage_note || '')} · actividad ${esc(ago(c.last_activity_at))}</p></div>
        <div class="side-info"><span class="money">${esc(moneyShort(s.precio_base))}</span><span class="due ${due.cls}">${esc(due.text)}</span>
        <div class="row" style="gap:6px">${r ? `<button class="btn sm" type="button" data-word="${c.id}">Word</button>` : ''}<button class="btn sm" type="button" data-open="${esc(c.process_id)}">Ver caso</button></div></div></article>`;
    }).join('');
  }
  $('#an-list').addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]'); if (o) { e.preventDefault(); openProcess(o.dataset.open, cases.find((c) => c.process_id === o.dataset.open)?.snapshot); return; }
    const w = e.target.closest('[data-word]');
    if (w) busy(w, async () => {
      const c = cases.find((x) => x.id === w.dataset.word); const r = reports.get(c.id);
      const { buildReportDocx } = await import('../lib/report.js');
      download(`informe-radar-${(c.snapshot?.referencia_del_proceso || c.process_id).replace(/[^\w-]+/g, '_').slice(0, 60)}.docx`, await buildReportDocx({ report: r, caseRow: c, profile: state.profile }));
    });
  });
  for (const b of $$('[data-f]', view)) b.onclick = () => { filter = b.dataset.f; $$('[data-f]', view).forEach((x) => x.setAttribute('aria-pressed', x === b)); paint(); };
  $('#an-refresh').onclick = (e) => busy(e.currentTarget, async () => { await load(); paint(); });
  try { await load(); paint(); } catch (e) { toastError(e); }
}
