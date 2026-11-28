// Utilidades de interfaz: escape, formato colombiano, avisos y descargas.
import { parseCO } from '../shared/secop.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const COP = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
export function money(v) { const n = Number(v); return n > 0 ? COP.format(n) : 'Sin presupuesto publicado'; }
export function moneyShort(v) {
  const n = Number(v);
  if (!(n > 0)) return 'Sin valor';
  if (n >= 1e9) return '$ ' + (n / 1e9).toLocaleString('es-CO', { maximumFractionDigits: n >= 1e10 ? 0 : 1 }) + ' mil M';
  if (n >= 1e6) return '$ ' + (n / 1e6).toLocaleString('es-CO', { maximumFractionDigits: n >= 1e7 ? 0 : 1 }) + ' M';
  return COP.format(n);
}
export const fmtDate = (d) => { const x = d instanceof Date ? d : parseCO(d); return x ? x.toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' }) : '—'; };
export const fmtDateTime = (d) => { const x = d instanceof Date ? d : (typeof d === 'string' && /Z|[+-]\d\d:\d\d$/.test(d) ? new Date(d) : parseCO(d)); return x && !Number.isNaN(x.getTime()) ? x.toLocaleString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' }) : '—'; };
export const ago = (iso) => {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'hace un momento';
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} días`;
};

/** Etiqueta del cierre: la fuente puede no traer hora exacta. */
export function dueLabel(v) {
  const d = parseCO(v);
  if (!d) return { cls: 'none', text: 'Sin fecha de cierre' };
  const ms = d.getTime() - Date.now(), days = ms / 864e5;
  if (ms <= 0) return { cls: 'none', text: 'Cierre vencido' };
  if (days < 1) return { cls: 'now', text: 'Cierra hoy' };
  if (days <= 3) return { cls: 'now', text: `Cierra en ${Math.ceil(days)} días` };
  if (days <= 7) return { cls: 'soon', text: `Cierra en ${Math.ceil(days)} días` };
  return { cls: '', text: `Cierra en ${Math.ceil(days)} días` };
}

let toastTimer;
export function toast(msg, kind = '') {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'toast ' + kind; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, kind === 'err' ? 6000 : 3200);
}
export const toastError = (e) => toast(e?.message || String(e), 'err');

/** Marca un botón como ocupado mientras corre la acción. */
export async function busy(btn, fnc) {
  if (!btn || btn.getAttribute('aria-busy') === 'true') return;
  const label = btn.innerHTML; btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
  try { return await fnc(); } catch (e) { toastError(e); } finally { btn.removeAttribute('aria-busy'); btn.disabled = false; if (btn.isConnected) btn.innerHTML = label; }
}

export function download(name, blobOrText, type = 'text/plain;charset=utf-8') {
  const blob = blobOrText instanceof Blob ? blobOrText : new Blob([blobOrText], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** CSV con separador «;» y protección contra fórmulas en hojas de cálculo. */
export function toCSV(headers, rows) {
  const cell = (v) => { let s = String(v ?? '').replace(/\s+/g, ' ').trim(); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  return '\ufeff' + [headers.map(cell).join(';'), ...rows.map((r) => r.map(cell).join(';'))].join('\r\n');
}

/** Evento de calendario con recordatorio un día antes del cierre. */
export function ics({ uid, title, description, end }) {
  const z = (d) => d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const e = (s) => String(s).replace(/([,;\\])/g, '\\$1').replace(/\s+/g, ' ').slice(0, 900);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Radar SECOP//ES', 'BEGIN:VEVENT', 'UID:' + uid + '@radar-secop', 'DTSTAMP:' + z(new Date()), 'DTSTART:' + z(new Date(end.getTime() - 3600e3)), 'DTEND:' + z(end), 'SUMMARY:' + e(title), 'DESCRIPTION:' + e(description), 'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:Cierre de proceso SECOP', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

export const ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  brief: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  bell: '<path d="M6 8a6 6 0 1112 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 004 0"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  doc: '<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
  book: '<path d="M4 4h10a4 4 0 014 4v12H8a4 4 0 01-4-4z"/><path d="M4 16a4 4 0 014-4h10"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  ext: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M19 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1h5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
};
export const icon = (name, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${ICONS[name] || ''}</svg>`;

export const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#14389F"/><circle cx="16" cy="16" r="10" fill="none" stroke="#fff" stroke-width="1.6" opacity=".35"/><circle cx="16" cy="16" r="5.5" fill="none" stroke="#fff" stroke-width="1.8"/><path d="M16 16L24.5 9" stroke="#FFD23F" stroke-width="2.6" stroke-linecap="round"/><circle cx="16" cy="16" r="2" fill="#FFD23F"/></svg>';

/** Modal de confirmación propio (no usa confirm()). */
export function confirmDialog({ title, body, confirmText = 'Confirmar', danger = false, input = null }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'panel';
    d.style.cssText = 'max-width:min(520px,calc(100vw - 32px));border:1px solid var(--line);border-radius:var(--r);padding:20px;background:var(--surface);color:var(--ink)';
    d.innerHTML = `<form method="dialog" class="stack"><h3 style="font-size:18px">${esc(title)}</h3><p class="muted">${body}</p>
      ${input ? `<label class="f">${esc(input.label)}<${input.multiline ? 'textarea' : 'input type="text"'} id="cd-input" ${input.max ? `maxlength="${input.max}"` : ''} placeholder="${esc(input.placeholder || '')}">${input.multiline ? '</textarea>' : ''}${input.hint ? `<span class="hint">${esc(input.hint)}</span>` : ''}</label>` : ''}
      <div class="row" style="justify-content:flex-end"><button class="btn" value="cancel" type="submit">Cancelar</button><button class="btn ${danger ? 'danger' : 'pri'}" value="ok" type="submit" id="cd-ok">${esc(confirmText)}</button></div></form>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => {
      const ok = d.returnValue === 'ok';
      const val = input ? d.querySelector('#cd-input').value : true;
      d.remove();
      resolve(ok ? val : null);
    });
    if (input?.min) d.querySelector('#cd-ok').addEventListener('click', (e) => {
      const v = d.querySelector('#cd-input').value.trim();
      if (v.length < input.min) { e.preventDefault(); toast(`Escribe al menos ${input.min} caracteres.`, 'err'); }
    });
    d.showModal();
  });
}
