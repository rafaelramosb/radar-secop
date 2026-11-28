// Cliente de Supabase y llamadas a las funciones del servidor.
import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://dnjstdxcnnyettvsucxt.supabase.co';
// Llave publicable: segura para el navegador; el acceso real lo controlan las políticas RLS.
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_irWxMap_29dIwR3uTDzCoA_91XK0OMR';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});

/** Llama una función del servidor con la sesión actual. Devuelve el JSON o lanza Error con mensaje legible. */
export async function fn(name, body, { auth = true, method = 'POST' } = {}) {
  const headers = { 'content-type': 'application/json', apikey: SUPABASE_KEY };
  if (auth) {
    const { data } = await sb.auth.getSession();
    if (!data.session) throw new Error('Tu sesión terminó. Inicia sesión de nuevo.');
    headers.authorization = 'Bearer ' + data.session.access_token;
  }
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body || {}), signal: AbortSignal.timeout(120000) });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'El servidor tardó demasiado. Intenta de nuevo.' : 'Sin conexión con el servidor. Revisa tu internet.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (!res.ok) throw new Error(data?.error || `El servidor respondió ${res.status}.`);
  return data;
}

/** Ejecuta una consulta de Supabase y lanza un error legible si falla. */
export async function q(promise) {
  const { data, error, count } = await promise;
  if (error) throw new Error(friendly(error));
  return count !== undefined && count !== null && data === null ? count : data;
}

export function friendly(error) {
  const m = error?.message || String(error);
  if (/JWT|session|token/i.test(m)) return 'Tu sesión terminó. Inicia sesión de nuevo.';
  if (/violates check constraint/i.test(m)) return 'Algún dato supera el tamaño permitido o tiene un formato inválido.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sin conexión con el servidor. Revisa tu internet.';
  return m;
}
