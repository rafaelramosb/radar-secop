// Mi seguimiento: procesos guardados con estado y nota personal.
import { state, updateSaved, onChange } from '../lib/store.js';
import { $, $$, esc, toast, toastError, download, toCSV, money, fmtDateTime } from '../lib/ui.js';
import { processCard, wireCards, STATUS_LABEL, enrichCards } from './cards.js';

export async function render(view) {
  let filter = 'all';
  view.innerHTML = `<div class="page-head"><h1>Mi seguimiento</h1><p>Hasta 100 procesos guardados. El estado y la nota son personales y no cambian el dictamen del análisis.</p></div>
    <div class="row" style="margin-bottom:12px"><div class="seg" id="t-seg"></div><span class="spacer"></span><button class="btn sm" id="t-csv" type="button">Exportar CSV</button></div>
    <div id="t-list" class="list"></div>`;
  const list = $('#t-list');
  const rowsById = new Map();
  wireCards(list, rowsById, { onToggle: () => paint() });

  function paint() {
    if (!$('#t-seg')) return;
    const items = [...state.saved.values()];
    const counts = Object.fromEntries(Object.keys(STATUS_LABEL).map((k) => [k, items.filter((x) => x.status === k).length]));
    $('#t-seg').innerHTML = [['all', `Todos (${items.length})`], ...Object.entries(STATUS_LABEL).map(([k, v]) => [k, `${v} (${counts[k]})`])].map(([k, v]) => `<button type="button" data-f="${k}" aria-pressed="${filter === k}">${esc(v)}</button>`).join('');
    for (const b of $$('[data-f]', view)) b.onclick = () => { filter = b.dataset.f; paint(); };
    const shown = items.filter((x) => filter === 'all' || x.status === filter);
    rowsById.clear(); shown.forEach((x) => rowsById.set(x.process_id, x.snapshot));
    if (!shown.length) { list.innerHTML = `<div class="empty"><h2>${items.length ? 'Nada en este estado' : 'Aún no guardas procesos'}</h2><p>Usa la estrella de una tarjeta o de la ficha para guardar un proceso aquí.</p><a class="btn pri" href="#/explorar">Explorar procesos</a></div>`; return; }
    list.innerHTML = shown.map((s) => `<div class="stack" style="gap:0">${processCard(s.snapshot || { id_del_proceso: s.process_id })}
      <div class="panel grid2" style="border-top:0;border-radius:0 0 var(--r) var(--r);margin-top:-4px">
        <label class="f">Estado<select data-status="${esc(s.process_id)}">${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${s.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="f">Nota<textarea rows="1" maxlength="1000" data-note="${esc(s.process_id)}" placeholder="Hasta 1.000 caracteres">${esc(s.note)}</textarea></label>
      </div></div>`).join('');
    for (const sel of $$('[data-status]', list)) sel.onchange = async () => { try { await updateSaved(sel.dataset.status, { status: sel.value }); toast('Estado actualizado'); } catch (e) { toastError(e); } };
    for (const ta of $$('[data-note]', list)) ta.onchange = async () => { try { await updateSaved(ta.dataset.note, { note: ta.value.slice(0, 1000) }); toast('Nota guardada'); } catch (e) { toastError(e); } };
    enrichCards(list, shown.map((x) => x.snapshot).filter(Boolean));
  }
  $('#t-csv').onclick = () => {
    const items = [...state.saved.values()];
    if (!items.length) return toast('No hay procesos guardados.', 'err');
    download(`radar-seguimiento-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(['Referencia', 'ID', 'Entidad', 'Objeto', 'Presupuesto', 'Cierre', 'Estado', 'Nota'], items.map((s) => [s.snapshot?.referencia_del_proceso, s.process_id, s.snapshot?.entidad, s.snapshot?.descripci_n_del_procedimiento, money(s.snapshot?.precio_base), fmtDateTime(s.snapshot?.fecha_de_recepcion_de), STATUS_LABEL[s.status], s.note])), 'text/csv;charset=utf-8');
  };
  paint();
  const off = onChange(() => { if (!view.isConnected || !$('#t-list')) { off(); return; } });
}
