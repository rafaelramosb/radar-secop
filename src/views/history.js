// Historial SECOP: lo que tu empresa (y su grupo) ofertó y ganó en SECOP II, lo que está en curso
// y los contratos por renovar. Fuente: Datos Abiertos (Ofertas por proceso y Contratos electrónicos).
import { state } from '../lib/store.js';
import { $, $$, esc, money, fmtDate, toastError, busy } from '../lib/ui.js';
import { companyHistory, ownCompanies } from '../shared/procurement.js';
import { soql, DATASET, quote } from '../shared/secop.js';
import { openProcess } from './sheet.js';

const RESULT = { won: ['Ganada', 'ok'], lost: ['No ganada', 'bad'], pending: ['En curso', 'acc'] };
const short = (v) => (v ? '$' + (v >= 1e9 ? (Math.round(v / 1e8) / 10).toLocaleString('es-CO') + ' mil M' : v >= 1e6 ? Math.round(v / 1e6).toLocaleString('es-CO') + ' M' : Math.round(v).toLocaleString('es-CO')) : '—');

async function processIds(portfolios) {
  const map = new Map(); const list = [...new Set(portfolios.filter((p) => /^CO1\.BDOS\.\d+$/.test(p || '')))];
  for (let i = 0; i < list.length; i += 40) {
    const chunk = list.slice(i, i + 40);
    const rows = await soql(DATASET, { $select: 'id_del_proceso,id_del_portafolio,fecha_de_ultima_publicaci', $where: `id_del_portafolio in (${chunk.map(quote).join(',')})`, $order: 'fecha_de_ultima_publicaci DESC', $limit: '1000' });
    for (const r of rows) if (!map.has(r.id_del_portafolio)) map.set(r.id_del_portafolio, r.id_del_proceso);
  }
  return map;
}

export async function render(view) {
  const companies = ownCompanies(state.profile).filter((c) => c.nit.length >= 6);
  view.innerHTML = `<div class="page-head"><h1>Historial SECOP</h1><p>Lo que tu empresa y su grupo ofertaron y ganaron en SECOP II en los últimos 3 años, lo que sigue en curso y los contratos por renovar.</p></div>
    <div id="hi-body"></div>`;
  const body = $('#hi-body');
  if (!companies.length) {
    body.innerHTML = `<div class="empty"><h2>Falta tu NIT</h2><p>Registra el NIT de tu empresa y, si aplica, las empresas de tu grupo en Mi perfil para ver tu historial en SECOP II.</p><a class="btn pri" href="#/mi-perfil">Completar Mi perfil</a></div>`;
    return;
  }
  body.innerHTML = '<div class="stack"><div class="skeleton"></div><div class="skeleton"></div><p class="small muted">Consultando ofertas y contratos de SECOP II…</p></div>';
  let h; let ids = new Map();
  try {
    h = await companyHistory(state.profile);
    ids = await processIds([...h.offers.map((o) => o.portfolio), ...h.contracts.map((c) => c.portfolio)]).catch(() => new Map());
  } catch (e) { body.innerHTML = `<div class="empty"><h2>No se pudo consultar SECOP II</h2><p>${esc(e.message)}</p><button class="btn pri" id="hi-retry" type="button">Reintentar</button></div>`; $('#hi-retry').onclick = () => render(view); return; }
  if (!view.isConnected) return;

  const won = h.offers.filter((o) => o.result === 'won').length;
  const lost = h.offers.filter((o) => o.result === 'lost').length;
  const pend = h.offers.filter((o) => o.result === 'pending').length;
  const rate = won + lost ? Math.round((won / (won + lost)) * 100) : null;
  const total = h.contracts.reduce((s, c) => s + (c.value || 0), 0);
  let filter = 'all';
  const open = (port, url, label = 'Ver') => ids.get(port) ? `<button class="btn sm" type="button" data-open="${esc(ids.get(port))}">${label}</button>` : url ? `<a class="btn sm ghost" href="${esc(url)}" target="_blank" rel="noopener">SECOP II</a>` : '';

  function paint() {
    const offers = h.offers.filter((o) => filter === 'all' || o.result === filter);
    body.innerHTML = `
      <div class="kpis k5" style="margin-bottom:14px">
        <div class="kpi"><b class="num">${h.offers.length}</b><span>Ofertas presentadas</span></div>
        <div class="kpi"><b class="num">${won}</b><span>Ganadas</span></div>
        <div class="kpi"><b class="num">${pend}</b><span>En curso</span></div>
        <div class="kpi"><b class="num">${rate === null ? '—' : rate + ' %'}</b><span>Tasa de éxito</span></div>
        <div class="kpi"><b class="num">${h.contracts.length}</b><span>Contratos · ${esc(short(total))}</span></div>
      </div>
      <p class="small muted">Empresas consultadas: ${companies.map((c) => `NIT ${esc(c.nit)}`).join(' · ')} · <a href="#/mi-perfil">editar en Mi perfil</a>. Datos Abiertos puede tener días de rezago frente al portal.</p>

      ${h.renewals.length ? `<section class="panel stack" style="margin-bottom:14px"><div class="row"><div class="sec-title" style="margin:0">Por renovar</div><span class="tag warn">${h.renewals.length}</span><span class="spacer"></span><span class="small muted">Contratos que terminan en los próximos 4 meses o terminaron hace poco: la entidad suele volver a contratar.</span></div>
        <div class="scroll-x"><table class="t"><thead><tr><th>Termina</th><th>Entidad</th><th>Objeto</th><th>Valor</th><th></th></tr></thead><tbody>
        ${h.renewals.map((c) => `<tr><td class="small"><b>${esc(fmtDate(c.end))}</b></td><td class="small">${esc(c.entity)}</td><td class="small">${esc(c.object.slice(0, 160))}</td><td class="num small">${esc(short(c.value))}</td><td>${open(c.portfolio, c.url)}</td></tr>`).join('')}
        </tbody></table></div></section>` : ''}

      <section class="panel stack" style="margin-bottom:14px"><div class="row"><div class="sec-title" style="margin:0">Ofertas presentadas</div><span class="spacer"></span>
        <div class="seg" role="group" aria-label="Filtrar ofertas">${[['all', 'Todas', h.offers.length], ['won', 'Ganadas', won], ['lost', 'No ganadas', lost], ['pending', 'En curso', pend]].map(([k, t, n]) => `<button type="button" data-f="${k}" aria-pressed="${filter === k}">${t} (${n})</button>`).join('')}</div></div>
        ${offers.length ? `<div class="scroll-x"><table class="t"><thead><tr><th>Fecha</th><th>Entidad y objeto</th><th>Ofertado</th><th>Resultado</th><th></th></tr></thead><tbody>
        ${offers.slice(0, 200).map((o) => { const [l, k] = RESULT[o.result]; return `<tr><td class="small">${esc(fmtDate(o.date))}</td><td class="small"><b>${esc(o.entity || '')}</b><div>${esc(o.object.slice(0, 160))}</div><div class="muted mono">${esc(o.reference || '')}</div></td><td class="num small">${esc(short(o.value))}</td><td class="small"><span class="tag ${k}">${l}</span>${o.result === 'lost' ? `<div class="muted">Ganó ${esc(o.winner)} · ${esc(short(o.winValue))}</div>` : o.result === 'pending' ? '<div class="muted">Sin contrato publicado todavía</div>' : ''}</td><td>${open(o.portfolio, o.url)}</td></tr>`; }).join('')}
        </tbody></table></div>` : '<p class="muted small">Sin ofertas en este filtro.</p>'}</section>

      <section class="panel stack"><div class="sec-title" style="margin:0">Contratos firmados (${h.contracts.length})</div>
        ${h.contracts.length ? `<div class="scroll-x"><table class="t"><thead><tr><th>Firma</th><th>Entidad y objeto</th><th>Valor</th><th>Estado</th><th>Fin</th><th></th></tr></thead><tbody>
        ${h.contracts.slice(0, 200).map((c) => `<tr><td class="small">${esc(fmtDate(c.signed))}</td><td class="small"><b>${esc(c.entity)}</b><div>${esc(c.object.slice(0, 160))}</div><div class="muted">${esc(c.provider)}</div></td><td class="num small">${esc(money(c.value))}</td><td class="small">${esc(c.state || '')}</td><td class="small">${esc(fmtDate(c.end))}</td><td>${open(c.portfolio, c.url)}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted small">SECOP II no registra contratos firmados para estos NIT en los últimos 3 años.</p>'}</section>`;
    for (const b of $$('[data-f]', body)) b.onclick = () => { filter = b.dataset.f; paint(); };
  }
  body.addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openProcess(b.dataset.open); });
  paint();
}
