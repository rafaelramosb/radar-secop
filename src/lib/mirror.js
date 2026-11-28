// Espejo de procesos vigentes (se actualiza cada hora en el servidor). Se cachea 5 minutos en memoria.
import { sb, q } from './supa.js';
import { fromMirror, MIRROR_COLS } from '../shared/mirror.js';

let cache = null; // { at, rows: [{ row, norm, department }] }

/** Devuelve todos los procesos vigentes como filas de Datos Abiertos más el texto normalizado. */
export async function loadOpenProcesses({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.at < 5 * 60e3) return cache.rows;
  const now = new Date().toISOString();
  // PostgREST entrega como máximo 1.000 filas por consulta: se pagina en paralelo.
  const base = () => sb.from('secop_processes').select(MIRROR_COLS, { count: 'exact' }).gt('deadline', now).order('published_at', { ascending: false }).order('id');
  const first = await base().range(0, 999);
  if (first.error) throw first.error;
  const total = Math.min(first.count || 0, 8000);
  const pages = [];
  for (let from = 1000; from < total; from += 1000) pages.push(q(base().range(from, from + 999)));
  const raw = [...first.data, ...(await Promise.all(pages)).flat()];
  const rows = raw.map((m) => ({ row: fromMirror(m), norm: m.norm || '', department: m.department }));
  cache = { at: Date.now(), rows };
  return rows;
}
