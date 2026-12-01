// Recibir documentos desde SECOP II: la página la abre el marcador «Enviar a Radar» desde un proceso.
// Radar identifica el proceso, abre (o crea) el caso, pide los documentos al marcador, los carga y analiza.
import { sb, fn, q } from '../lib/supa.js';
import { loadCases, refreshCounts } from '../lib/store.js';
import { esc, icon } from '../lib/ui.js';
import { soql, DATASET, quote } from '../shared/secop.js';

async function resolveNotice(notice) {
  // 1. Un caso propio con ese expediente.
  const own = await q(sb.from('cases').select('process_id').ilike('snapshot->>urlproceso', `%${notice}%`).limit(1));
  if (own?.[0]) return own[0].process_id;
  // 2. Datos Abiertos: el enlace público del proceso contiene el noticeUID.
  const base = 'https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=' + notice;
  const rows = await soql(DATASET, { $select: 'id_del_proceso,fecha_de_ultima_publicaci', $where: `urlproceso.url in (${[base, base + '&isFromPublicArea=True&isModal=False', base + '&isFromPublicArea=True&isModal=true'].map(quote).join(',')})`, $order: 'fecha_de_ultima_publicaci DESC', $limit: '5' });
  return rows[0]?.id_del_proceso || null;
}

export async function render(view) {
  const notice = (location.hash.match(/CO1\.NTC\.\d+/) || [])[0];
  const say = (title, body, cls = '') => { view.innerHTML = `<div class="page-head"><h1>Enviar a Radar</h1></div><section class="panel stack ${cls}"><div class="row">${icon('upload')}<b>${esc(title)}</b></div><p>${body}</p></section>`; };
  if (!notice) { say('Falta el proceso', 'Abre la página de detalle del proceso en SECOP II y pulsa el marcador «Enviar a Radar».'); return; }
  if (!window.opener || window.opener.closed) { say('Abre Radar desde SECOP II', 'Esta página se usa desde el marcador «Enviar a Radar» en la página del proceso en SECOP II. Vuelve a esa pestaña y púlsalo de nuevo.'); return; }
  say('Buscando el proceso…', `Expediente <span class="mono">${esc(notice)}</span>.`);
  let pid = null;
  try { pid = await resolveNotice(notice); } catch { /* reintento abajo */ }
  if (!pid) { say('No encontramos el proceso', 'Datos Abiertos aún no publica este expediente (suele tardar unas horas tras su publicación en SECOP II). Inténtalo más tarde.'); return; }
  say('Abriendo el caso…', `Proceso <span class="mono">${esc(pid)}</span>.`);
  try { await fn('case-open', { processId: pid, origin: 'manual' }); } catch (e) { say('No se pudo abrir el caso', esc(e.message || e)); return; }
  await loadCases(); refreshCounts();
  sessionStorage.setItem('radar:lastRoute', 'analisis');
  say('Recibiendo documentos de SECOP II…', 'Radar elige los documentos para ofertar, los carga al caso y arranca el análisis. Puedes seguir el avance en la ficha.');
  const { openProcess, receiveFromSecop } = await import('./sheet.js');
  await openProcess(pid);
  receiveFromSecop(window.opener);
}
