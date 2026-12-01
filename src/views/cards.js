// Tarjeta de proceso reutilizable (exploración, inicio, seguimiento y alertas).
import { esc, icon, moneyShort, dueLabel, fmtDate, toast, toastError } from '../lib/ui.js';
import { state, toggleSaved } from '../lib/store.js';
import { parseCO } from '../shared/secop.js';
import { caseState } from '../shared/casestate.js';
import { journey, journeyHTML } from '../shared/journey.js';
import { procStatus, attachAwards } from '../shared/procurement.js';

const cardOpts = new Map();

export function processCard(row, { affinity = null, extraTags = '', reasonOverride = '' } = {}) {
  const id = row.id_del_proceso;
  cardOpts.set(id, { affinity, extraTags, reasonOverride });
  const due = dueLabel(row.fecha_de_recepcion_de);
  const pub = parseCO(row.fecha_de_publicacion_del);
  const isNew = pub && Date.now() - pub.getTime() < 3 * 864e5;
  const saved = state.saved.get(id);
  const place = [row.ciudad_entidad && row.ciudad_entidad !== 'No Definido' ? row.ciudad_entidad : '', row.departamento_entidad].filter(Boolean).join(', ');
  const reason = reasonOverride || (affinity ? affinity.reason : '');
  const cc = state.cases.get(id);
  // Estado oficial: el de la fila (más fresca) salvo que el caso ya conozca la adjudicación por los contratos.
  const psRow = procStatus(row, row.__award || null, state.profile);
  const ps = !row.__award && cc?.proc?.winners?.length ? cc.proc : psRow;
  const jr = cc ? journey({ ...cc, proc: ps }) : (ps && !['open', 'pre', 'interest'].includes(ps.key) ? journey(null, ps) : null);
  const cs = cc ? caseState({ ...cc, proc: ps }) : null;
  return `<article class="card${cs ? ' st-' + cs.key + (cs.key === 'estimated' ? ' lv-' + cs.cls : '') : ''}" data-id="${esc(id)}">
    <div class="stack" style="gap:6px;min-width:0">
      <div class="ent">${esc(row.entidad || 'Entidad sin nombre')}${place ? ' · ' + esc(place) : ''}</div>
      <h3><a href="#/proceso/${encodeURIComponent(id)}" data-open="${esc(id)}">${esc(row.descripci_n_del_procedimiento || row.nombre_del_procedimiento || 'Proceso sin objeto publicado')}</a></h3>
      <div class="tags">
        ${cs ? `<span class="tag ${cs.cls}" title="${esc(cs.detail || 'Estado de tu caso de análisis')}">${esc(cs.label)}</span>` : ''}
        ${ps && ps.key !== 'open' && !(cs && ['won', 'awarded', 'closedproc'].includes(cs.key)) ? `<span class="tag ${esc(ps.tone)}" title="${esc(ps.detail || 'Estado oficial en SECOP II')}">${esc(ps.label)}</span>` : ''}
        ${isNew ? '<span class="tag new">Nuevo</span>' : ''}
        ${affinity?.eligible ? '<span class="tag acc">Afín a tu catálogo</span>' : ''}
        ${saved ? `<span class="tag ok">${esc(STATUS_LABEL[saved.status] || 'Guardado')}</span>` : ''}
        ${row.modalidad_de_contratacion ? `<span class="tag">${esc(row.modalidad_de_contratacion)}</span>` : ''}
        ${row.tipo_de_contrato && row.tipo_de_contrato !== 'No Especificado' ? `<span class="tag">${esc(row.tipo_de_contrato)}</span>` : ''}
        ${row.fase ? `<span class="tag">${esc(row.fase)}</span>` : ''}
        ${row.referencia_del_proceso ? `<span class="tag mono">${esc(row.referencia_del_proceso.slice(0, 60))}</span>` : ''}
        ${extraTags}
      </div>
    </div>
    <div class="side-info">
      <span class="money">${esc(moneyShort(row.precio_base))}</span>
      <span class="due ${due.cls}">${esc(due.text)}</span>
      <span class="small muted">${row.fecha_de_recepcion_de ? 'Cierre ' + esc(fmtDate(row.fecha_de_recepcion_de)) : ''}</span>
      <div class="row" style="gap:4px">
        <button class="icon-btn star" type="button" data-star="${esc(id)}" aria-pressed="${saved ? 'true' : 'false'}" aria-label="${saved ? 'Quitar de Mi seguimiento' : 'Guardar en Mi seguimiento'}" title="${saved ? 'Quitar de Mi seguimiento' : 'Guardar en Mi seguimiento'}">${icon('star')}</button>
        <a class="btn sm" href="#/proceso/${encodeURIComponent(id)}" data-open="${esc(id)}">${cs ? 'Ver caso' : 'Ver proceso'}</a>
      </div>
    </div>
    ${jr ? `<div class="next-step" style="grid-column:1/-1">${journeyHTML(jr, { compact: true })}<span class="who ${jr.actor === 'Radar' ? 'radar' : ''}">${jr.actor === 'Radar' ? 'Radar trabaja' : jr.actor === 'tú' ? 'Te toca' : jr.state === 'done' ? 'Ganado' : 'Cerrado'}</span><span>${esc(jr.next)}</span></div>` : ''}
    ${reason && !(jr && (cc?.status === 'discarded' || jr.state === 'closed')) ? `<p class="reason ${affinity && !affinity.eligible ? 'weak' : ''}">${esc(reason)}</p>` : ''}
  </article>`;
}

export const STATUS_LABEL = { por_revisar: 'Por revisar', preparando: 'Preparando documentos', presentada: 'Oferta presentada', descartado: 'Descartado' };

/** Conecta estrellas y enlaces de apertura dentro de un contenedor. */
export function wireCards(root, rowsById, { onToggle } = {}) {
  root.addEventListener('click', async (e) => {
    const star = e.target.closest('[data-star]');
    if (star) {
      e.preventDefault();
      const row = rowsById.get(star.dataset.star) || state.saved.get(star.dataset.star)?.snapshot;
      if (!row) return;
      try {
        const on = await toggleSaved(row);
        // La lista puede haberse redibujado mientras se guardaba: se actualizan todas las estrellas vigentes del proceso.
        for (const s of root.querySelectorAll('[data-star]')) {
          if (s.dataset.star !== star.dataset.star) continue;
          s.setAttribute('aria-pressed', on ? 'true' : 'false');
          const label = on ? 'Quitar de Mi seguimiento' : 'Guardar en Mi seguimiento';
          s.setAttribute('aria-label', label); s.title = label;
        }
        toast(on ? 'Guardado en Mi seguimiento' : 'Retirado de Mi seguimiento');
        onToggle?.(row, on);
      } catch (err) { toastError(err); }
      return;
    }
    const open = e.target.closest('[data-open]');
    if (open) {
      e.preventDefault();
      const { openProcess } = await import('./sheet.js');
      openProcess(open.dataset.open, rowsById.get(open.dataset.open));
    }
  });
}

/**
 * Completa las tarjetas ya dibujadas con el resultado oficial (contratista, «Ganado por tu empresa»,
 * ofertas de tu empresa) consultando por lotes los contratos y ofertas de SECOP II.
 */
export async function enrichCards(root, rows) {
  const list = (rows || []).filter((r) => r && r.id_del_proceso && !r.__award);
  if (!list.length || !root) return;
  try { await attachAwards(list, state.profile); } catch { return; }
  for (const r of list) {
    if (!r.__award) continue;
    // SECOP repite filas del mismo proceso (una por fase): se actualizan todas sus tarjetas.
    for (const el of root.querySelectorAll(`article.card[data-id="${CSS.escape(r.id_del_proceso)}"]`)) el.outerHTML = processCard(r, cardOpts.get(r.id_del_proceso) || {});
  }
}
