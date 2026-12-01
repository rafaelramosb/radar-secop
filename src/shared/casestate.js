// Estado visible de un caso: une el estado de trabajo, el dictamen, la estimación y la oferta
// en una sola etiqueta con color. Lo usan las tarjetas, la ficha y la bandeja de análisis.
import { levelOf } from './estimate.js';

// Orden en la bandeja: lo que requiere acción primero.
export const CASE_KEYS = {
  approval: { label: 'Oferta por aprobar', cls: 'appr', rank: 0 },
  approved: { label: 'Oferta aprobada · presentar en SECOP II', cls: 'ok', rank: 1 },
  viable: { label: 'Viable', cls: 'ok', rank: 2 },
  working: { label: 'En análisis', cls: 'acc', rank: 3 },
  verify: { label: 'Por verificar', cls: 'warn', rank: 4 },
  estimated: { label: 'Estimado', cls: 'warn', rank: 5 },
  attention: { label: 'Requiere atención', cls: 'bad', rank: 6 },
  docs: { label: 'Esperando documentos', cls: 'warn', rank: 7 },
  submitted: { label: 'Oferta presentada', cls: 'ok', rank: 8 },
  paused: { label: 'Pausado', cls: 'muted', rank: 9 },
  notviable: { label: 'No viable', cls: 'bad', rank: 10 },
  discarded: { label: 'Descartado', cls: 'bad', rank: 11 },
  won: { label: 'Ganado por tu empresa', cls: 'ok', rank: 12 },
  awarded: { label: 'Adjudicado a otro proveedor', cls: 'muted', rank: 13 },
  closedproc: { label: 'Ya no recibe ofertas', cls: 'muted', rank: 14 },
};

/**
 * @param {{status:string, offer_status?:string, score?:number|null, verdict?:string|null, viable?:boolean, identified?:number|null}} c
 * @returns {{key:string, label:string, cls:string, rank:number, detail:string}}
 */
export function caseState(c) {
  if (!c) return null;
  const pick = (key, label, detail = '', cls) => ({ key, ...CASE_KEYS[key], ...(label ? { label } : {}), ...(cls ? { cls } : {}), detail });
  if (c.status === 'discarded') return pick('discarded', '', 'No viable por decisión empresarial');
  // El estado oficial manda: un proceso adjudicado, cancelado o de contratación directa no admite oferta.
  const p = c.proc;
  if (p?.key === 'won') return pick('won', p.short, p.label);
  if (p?.key === 'offered') return pick('submitted', p.short, p.detail);
  if (p?.key === 'lost') return pick('awarded', p.short, p.detail);
  if (p && ['awarded', 'selected'].includes(p.key)) return pick('awarded', c.offer_status === 'submitted' ? `No ganado · ${p.winner || 'otro proveedor'}` : p.short, p.label);
  if (p && !p.canBid && c.offer_status !== 'submitted' && !['open', 'pre', 'interest'].includes(p.key)) return pick('closedproc', p.short, p.detail || p.label);
  if (c.offer_status === 'submitted') return pick('submitted');
  if (c.offer_status === 'approved') return pick('approved');
  if (c.offer_status === 'pending_approval') return pick('approval');
  if (c.status === 'paused') return pick('paused');
  if (['queued', 'reading', 'comparing'].includes(c.status)) return pick('working');
  if (c.status === 'attention') return pick('attention');
  if (c.verdict) {
    const pct = c.identified !== null && c.identified !== undefined ? ` · ${c.identified} %` : '';
    if (c.viable) return pick('viable', 'Viable' + pct);
    if (/No viable/.test(c.verdict)) return pick('notviable', 'No viable' + pct);
    return pick('verify', 'Por verificar' + pct);
  }
  if (typeof c.score === 'number') {
    const [, , levelLabel, cls] = levelOf(c.score);
    return pick('estimated', `Estimado ${c.score} %`, `Viabilidad ${levelLabel.toLowerCase()} · falta el pliego`, cls);
  }
  return pick('docs');
}
