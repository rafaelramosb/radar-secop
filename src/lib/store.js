// Estado compartido de la sesión: perfil, guardados y contadores de la barra lateral.
import { sb, q } from './supa.js';
import { snapshot } from '../shared/secop.js';
import { procStatus } from '../shared/procurement.js';

const listeners = new Set();
export const state = { user: null, profile: null, saved: new Map(), cases: new Map(), unread: 0, activeCases: 0, pendingApproval: 0, ready: false };

export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const emit = () => listeners.forEach((fn) => { try { fn(state); } catch (e) { console.error(e); } });

export async function loadSession(user) {
  state.user = user;
  const [profile, saved] = await Promise.all([
    q(sb.from('profiles').select('*').eq('user_id', user.id).maybeSingle()),
    q(sb.from('saved_processes').select('process_id,status,note,snapshot,created_at,updated_at').order('created_at', { ascending: false })),
  ]);
  state.profile = profile || { user_id: user.id, catalog: [], auto_analysis: true, kind: 'juridica' };
  state.saved = new Map((saved || []).map((s) => [s.process_id, s]));
  await Promise.all([refreshCounts(), loadCases()]);
  state.ready = true;
  emit();
}

export async function refreshCounts() {
  if (!state.user) return;
  const [{ count: unread }, { count: active }] = await Promise.all([
    sb.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null),
    sb.from('cases').select('id', { count: 'exact', head: true }).in('status', ['awaiting_documents', 'queued', 'reading', 'comparing', 'attention']),
  ]);
  state.unread = unread || 0; state.activeCases = active || 0;
  emit();
}

/**
 * Resumen de los casos del usuario por proceso (estado, oferta, estimación y último dictamen),
 * para mostrar el estado en cualquier tarjeta sin abrir la ficha.
 */
export async function loadCases() {
  if (!state.user) return state.cases;
  const [cases, reports, docs] = await Promise.all([
    q(sb.from('cases').select('id,process_id,status,offer_status,estimate_status,auto,score:estimate->score,award,estado_del_procedimiento:snapshot->>estado_del_procedimiento,fase:snapshot->>fase,modalidad_de_contratacion:snapshot->>modalidad_de_contratacion,fecha_de_recepcion_de:snapshot->>fecha_de_recepcion_de,nombre_del_proveedor:snapshot->>nombre_del_proveedor,nit_del_proveedor_adjudicado:snapshot->>nit_del_proveedor_adjudicado,valor_total_adjudicacion:snapshot->>valor_total_adjudicacion,adjudicado:snapshot->>adjudicado,estado_resumen:snapshot->>estado_resumen').order('last_activity_at', { ascending: false }).limit(1000)),
    q(sb.from('reports').select('case_id,verdict,viable,identified_score,pending_pct,created_at').order('created_at', { ascending: false }).limit(2000)),
    q(sb.from('case_documents').select('case_id').eq('kind', 'expediente').limit(5000)),
  ]);
  const latest = new Map();
  for (const r of reports || []) if (!latest.has(r.case_id)) latest.set(r.case_id, r);
  const docCount = new Map();
  for (const d of docs || []) docCount.set(d.case_id, (docCount.get(d.case_id) || 0) + 1);
  state.cases = new Map((cases || []).map((c) => {
    const r = latest.get(c.id);
    return [c.process_id, { id: c.id, status: c.status, offer_status: c.offer_status, estimate_status: c.estimate_status, auto: c.auto, score: typeof c.score === 'number' ? c.score : null, verdict: r?.verdict || null, viable: !!r?.viable, identified: r?.identified_score ?? null, docs: docCount.get(c.id) || 0, proc: procStatus(c, c.award, state.profile) }];
  }));
  state.pendingApproval = [...state.cases.values()].filter((c) => c.offer_status === 'pending_approval').length;
  emit();
  return state.cases;
}

export async function reloadProfile() {
  state.profile = await q(sb.from('profiles').select('*').eq('user_id', state.user.id).maybeSingle()) || state.profile;
  emit();
}

/** Guarda o retira un proceso de Mi seguimiento. Devuelve true si quedó guardado. */
export async function toggleSaved(row) {
  const id = row.id_del_proceso;
  if (state.saved.has(id)) {
    await q(sb.from('saved_processes').delete().eq('user_id', state.user.id).eq('process_id', id));
    state.saved.delete(id); emit(); return false;
  }
  const rec = await q(sb.from('saved_processes').insert({ user_id: state.user.id, process_id: id, snapshot: snapshot(row) }).select('process_id,status,note,snapshot,created_at,updated_at').single());
  state.saved.set(id, rec); emit(); return true;
}

export async function updateSaved(id, patch) {
  const rec = await q(sb.from('saved_processes').update(patch).eq('user_id', state.user.id).eq('process_id', id).select('process_id,status,note,snapshot,created_at,updated_at').single());
  state.saved.set(id, rec); emit(); return rec;
}

export const hasCatalog = () => (state.profile?.catalog || []).some((c) => String(c?.name || '').trim());
