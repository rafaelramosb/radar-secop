// Mi cuenta: acceso a SECOP II, exportación e importación, contraseña y eliminación.
import { sb, fn, q, SUPABASE_URL } from '../lib/supa.js';
import { state, loadSession } from '../lib/store.js';
import { $, esc, toast, toastError, busy, download, confirmDialog, fmtDateTime, ago } from '../lib/ui.js';

const SECOP_LOGIN = 'https://community.secop.gov.co/STS/Users/Login/Index';

export async function render(view) {
  view.innerHTML = `<div class="page-head"><h1>Mi cuenta</h1><p>${esc(state.user.email)} · cuenta creada ${esc(fmtDateTime(new Date(state.user.created_at)))}</p></div>
  <div class="grid2">
    <section class="panel stack"><div class="sec-title">Acceso oficial a SECOP II</div>
      <p>Para manifestar interés, diligenciar el cuestionario y presentar la oferta usa tu cuenta de proveedor en el portal oficial. Radar no recibe ni guarda tus credenciales de SECOP.</p>
      <div class="row"><a class="btn pri" href="${SECOP_LOGIN}" target="_top" rel="noopener">Ingresar a SECOP II</a><a class="btn" href="${SECOP_LOGIN}" target="_blank" rel="noopener">Abrir en otra pestaña</a></div></section>
    <section class="panel stack"><div class="sec-title">Estado del servicio</div><div id="ac-health" class="stack small muted">Consultando…</div></section>
    <section class="panel stack"><div class="sec-title">Exportar mi información</div>
      <p class="small muted">JSON con tu perfil, procesos guardados, alertas, avisos y el resumen de tus casos. Los archivos cargados se descargan desde cada caso.</p>
      <div class="row"><button class="btn" id="ac-export" type="button">Descargar JSON</button></div>
      <div class="sec-title" style="margin-top:10px">Importar desde Radar</div>
      <p class="small muted">Recupera perfil, guardados y alertas desde un JSON exportado por Radar (incluida la versión v26). Solo aplica a una cuenta sin guardados ni alertas.</p>
      <label class="btn" style="justify-self:start">Seleccionar JSON<input type="file" id="ac-import" accept=".json,application/json" hidden></label></section>
    <section class="panel stack"><div class="sec-title">Contraseña</div>
      <form id="ac-pass" class="stack"><label class="f">Nueva contraseña<input type="password" id="ac-newpass" autocomplete="new-password" minlength="10" maxlength="72"><span class="hint">Mínimo 10 caracteres, con letras y números.</span></label><button class="btn" type="submit">Cambiar contraseña</button></form></section>
    <section class="panel stack"><div class="sec-title">Sesión</div><p class="small muted">Cierra la sesión en este dispositivo o cambia de cuenta.</p><div class="row"><button class="btn" id="ac-out" type="button">Cerrar sesión / cambiar de cuenta</button></div></section>
    <section class="panel stack"><div class="sec-title">Eliminar cuenta</div><p class="small muted">Borra tu perfil, seguimiento, alertas, casos, informes y archivos de forma permanente.</p><div class="row"><button class="btn danger" id="ac-delete" type="button">Eliminar mi cuenta</button></div></section>
  </div>`;

  fn('health', null, { auth: false, method: 'GET' }).then((h) => {
    if (!$('#ac-health')) return; // el usuario ya cambió de sección
    $('#ac-health').innerHTML = `<div class="row"><span class="live ${h.datosAbiertos ? '' : 'off'}"></span>Datos Abiertos SECOP II: ${h.datosAbiertos ? 'disponible' : 'sin respuesta'}</div>
      <div class="row"><span class="live ${h.lastSync?.ok ? '' : 'off'}"></span>Espejo de procesos vigentes: ${h.openProcesses.toLocaleString('es-CO')} procesos · ${h.lastSync ? 'actualizado ' + esc(ago(h.lastSync.at)) : 'sin sincronizar'}</div>
      <div class="row"><span class="live ${h.ai ? '' : 'off'}"></span>Lectura asistida por IA: ${h.ai ? 'activa' : h.aiConfigured ? 'en pausa · ' + esc(h.aiNote || 'el proveedor no respondió') + ' Mientras tanto se usa la lectura automática por patrones.' : 'no configurada (se usa lectura automática por patrones)'}</div>`;
  }).catch(() => { if ($('#ac-health')) $('#ac-health').textContent = 'No se pudo consultar el estado del servicio.'; });

  $('#ac-export').onclick = (e) => busy(e.currentTarget, async () => {
    const [profile, saved, rules, notifications, cases, reports] = await Promise.all([
      q(sb.from('profiles').select('*').maybeSingle()), q(sb.from('saved_processes').select('*')), q(sb.from('alert_rules').select('*')),
      q(sb.from('notifications').select('kind,title,body,process_id,created_at,read_at')), q(sb.from('cases').select('process_id,status,stage_note,snapshot,attestations,created_at')),
      q(sb.from('reports').select('case_id,verdict,viable,score,identified_score,pending_pct,summary,created_at,engine')),
    ]);
    const data = { format: 'radar-secop', version: 2, exportedAt: new Date().toISOString(), source: SUPABASE_URL, profile, saved, rules, notifications, cases, reports };
    download(`radar-secop-cuenta-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json');
  });

  $('#ac-import').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error('El archivo supera 2 MB.');
      const data = JSON.parse(await file.text());
      if (state.saved.size || (await q(sb.from('alert_rules').select('id').limit(1))).length) throw new Error('La importación solo aplica a una cuenta sin guardados ni alertas.');
      // Formato v2 (esta versión) o v26 (estado de Radar: profile, saved, rules).
      const p = data.profile || {};
      const profile = {
        kind: /natural/i.test(p.kind || '') ? 'natural' : 'juridica', name: String(p.name || '').slice(0, 300), keywords: String(p.keywords || '').slice(0, 4000),
        activity: String(p.activity || p.education || '').slice(0, 8000), experience: String(p.experience || '').slice(0, 8000), city: String(p.city || '').slice(0, 150),
        unspsc: String(p.unspsc || '').split(/[,\s]+/).filter((x) => /^\d{2,8}$/.test(x)).join(', '), tax_id: String(p.tax_id || p.taxId || '').slice(0, 40),
        legal_rep: String(p.legal_rep || p.legalRepresentative || '').slice(0, 300), website: /^https:\/\//.test(p.website || '') ? String(p.website).slice(0, 400) : '',
        capacity: String(p.capacity || '').slice(0, 8000), certifications: String(p.certifications || '').slice(0, 8000), financial_info: String(p.financial_info || p.financialInfo || '').slice(0, 8000),
        legal_info: String(p.legal_info || p.legalInfo || '').slice(0, 8000), experience_evidence: String(p.experience_evidence || p.experienceEvidence || '').slice(0, 8000), team_info: String(p.team_info || p.teamInfo || '').slice(0, 8000),
        auto_analysis: p.auto_analysis !== false && p.autoAnalysis !== false,
        catalog: (Array.isArray(p.catalog) ? p.catalog : []).slice(0, 20).map((c) => ({ name: String(c.name || '').slice(0, 200), unspsc: /^\d{2,8}$/.test(String(c.unspsc || c.code || '')) ? String(c.unspsc || c.code) : '', description: String(c.description || '').slice(0, 1500), capacity: String(c.capacity || '').slice(0, 800), experience: String(c.experience || '').slice(0, 1000) })).filter((c) => c.name),
      };
      const ok = await confirmDialog({ title: 'Importar información', body: `Se aplicará el perfil «${esc(profile.name || 'sin nombre')}», ${(data.saved || []).length} procesos guardados y ${(data.rules || []).length} alertas.`, confirmText: 'Importar' });
      if (!ok) return;
      await q(sb.from('profiles').upsert({ user_id: state.user.id, ...profile }, { onConflict: 'user_id' }));
      const saved = (data.saved || []).slice(0, 100).map((s) => { const row = s.snapshot || s.row || s; const id = s.process_id || row.id_del_proceso; return /^CO1\.REQ\.\d+$/.test(id || '') ? { user_id: state.user.id, process_id: id, snapshot: row, status: ['por_revisar', 'preparando', 'presentada', 'descartado'].includes(s.status) ? s.status : 'por_revisar', note: String(s.note || '').slice(0, 1000) } : null; }).filter(Boolean);
      for (const s of saved) await sb.from('saved_processes').insert(s);
      const rules = (data.rules || []).slice(0, 10).map((r) => ({ user_id: state.user.id, name: String(r.name || 'Alerta importada').slice(0, 80), params: typeof r.params === 'string' ? Object.fromEntries(new URLSearchParams(r.params)) : (r.params || {}), enabled: r.enabled !== false }));
      for (const r of rules) await sb.from('alert_rules').insert(r);
      await loadSession(state.user);
      toast(`Importados: perfil, ${saved.length} guardados y ${rules.length} alertas.`);
    } catch (err) { toastError(err); }
  };

  $('#ac-pass').onsubmit = (e) => { e.preventDefault(); busy(e.submitter, async () => {
    const pw = $('#ac-newpass').value;
    if (pw.length < 10 || !/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) { toast('La contraseña debe tener al menos 10 caracteres, con letras y números.', 'err'); return; }
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) throw new Error(error.message);
    $('#ac-newpass').value = ''; toast('Contraseña actualizada');
  }); };
  $('#ac-out').onclick = async () => { await sb.auth.signOut(); location.hash = ''; };
  $('#ac-delete').onclick = async () => {
    const v = await confirmDialog({ title: 'Eliminar mi cuenta', body: 'Esta acción no se puede deshacer. Escribe ELIMINAR para confirmar.', confirmText: 'Eliminar definitivamente', danger: true, input: { label: 'Confirmación', placeholder: 'ELIMINAR', max: 20 } });
    if (v === null) return;
    if (v.trim() !== 'ELIMINAR') { toast('Escribe ELIMINAR en mayúsculas para confirmar.', 'err'); return; }
    try { await fn('account', { action: 'delete', confirm: 'ELIMINAR' }); await sb.auth.signOut(); toast('Tu cuenta fue eliminada.'); } catch (err) { toastError(err); }
  };
}
