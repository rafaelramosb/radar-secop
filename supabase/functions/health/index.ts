// Estado público del servicio (sin datos de usuarios).
import { admin, handle, json } from '../_shared/http.ts';
import { aiEnabled } from '../_shared/ai.ts';

Deno.serve(handle(async (req) => {
  const t = Date.now();
  let datos = false;
  try { const r = await fetch('https://www.datos.gov.co/resource/p6dx-8zbt.json?$limit=1', { signal: AbortSignal.timeout(10000) }); datos = r.ok; await r.body?.cancel(); } catch { datos = false; }
  const { data: last } = await admin().from('sync_runs').select('finished_at,ok,detail').eq('kind', 'sync').order('id', { ascending: false }).limit(1).maybeSingle();
  const { count } = await admin().from('secop_processes').select('id', { count: 'exact', head: true });
  return json(req, {
    ok: datos, datosAbiertos: datos, ai: aiEnabled(), openProcesses: count ?? 0,
    lastSync: last ? { at: last.finished_at, ok: last.ok, kept: (last.detail as Record<string, unknown>)?.kept ?? null } : null,
    ms: Date.now() - t,
  });
}));
