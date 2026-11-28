// Estado compartido de la sesión: perfil, guardados y contadores de la barra lateral.
import { sb, q } from './supa.js';
import { snapshot } from '../shared/secop.js';

const listeners = new Set();
export const state = { user: null, profile: null, saved: new Map(), unread: 0, activeCases: 0, ready: false };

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
  await refreshCounts();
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
