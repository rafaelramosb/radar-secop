// Mi perfil: datos del proveedor, catálogo y asistente desde web o PDF.
import { sb, fn, q } from '../lib/supa.js';
import { state, reloadProfile } from '../lib/store.js';
import { $, $$, esc, toast, toastError, busy, icon } from '../lib/ui.js';
import { DEPARTMENTS } from '../shared/secop.js';

const FIELDS = [
  ['name', 'Nombre o razón social', 'input', 300, true],
  ['tax_id', 'NIT o identificación', 'input', 40],
  ['legal_rep', 'Representante legal', 'input', 300],
  ['related_companies', 'Empresas de tu grupo (otras razones sociales)', 'textarea', 1000, false, 'Una por línea, con nombre y NIT. Radar las usa para reconocer los procesos que ganó tu empresa con otra razón social. Ej.: INFORMESE SAS · NIT 800177588'],
  ['city', 'Ciudad preferida', 'input', 150],
  ['keywords', 'Términos de búsqueda', 'textarea', 4000, true, 'Separados por comas, con las palabras que usan las entidades. Ej.: mesa de ayuda, licenciamiento Microsoft'],
  ['activity', 'Actividad, formación o especialidad', 'textarea', 8000],
  ['experience', 'Experiencia general', 'textarea', 8000],
  ['unspsc', 'Códigos UNSPSC validados', 'input', 200, false, 'Prefijos de 2 a 8 dígitos separados por coma. Ej.: 8111, 43230000'],
  ['capacity', 'Capacidad y cobertura', 'textarea', 8000],
  ['certifications', 'Certificaciones y acreditaciones', 'textarea', 8000, false, 'Incluye entidad emisora, número y vigencia.'],
  ['financial_info', 'Indicadores financieros', 'textarea', 8000, false, 'Liquidez, endeudamiento, cobertura de intereses, capital de trabajo, patrimonio. Indica la fecha de corte y la fuente (RUP o estados financieros).'],
  ['legal_info', 'Soportes jurídicos', 'textarea', 8000, false, 'RUP (fecha de renovación y firmeza), certificado de existencia, antecedentes, seguridad social.'],
  ['experience_evidence', 'Contratos ejecutados', 'textarea', 8000, false, 'Cliente, objeto, valor, fechas, códigos UNSPSC y soporte disponible de cada contrato.'],
  ['team_info', 'Equipo disponible', 'textarea', 8000, false, 'Perfiles, formación, años de experiencia y disponibilidad.'],
];
const CONTACT = [['address', 'Dirección', 300], ['phone', 'Teléfono', 60], ['contact_email', 'Correo para notificaciones', 200]];
const SAMPLE = {
  kind: 'juridica', name: 'Datos Claros SAS', keywords: 'gobierno de datos, tableros Power BI, integración de datos, bodega de datos, analítica de datos',
  activity: 'Consultoría e implementación de soluciones de datos para entidades públicas y privadas.', experience: 'Proyectos de gobierno de datos, catálogos de activos y tableros de indicadores desde 2018.',
  city: 'Bogotá', unspsc: '8111, 8116', capacity: 'Equipo de cinco consultores con cobertura remota y presencial en Bogotá.',
  catalog: [
    { name: 'Diseño e implementación de gobierno de datos', unspsc: '81111800', description: 'Catálogo de activos de datos, definición de responsables, políticas y reglas de calidad de datos.', capacity: 'Dos consultores senior', experience: 'Proyecto de catálogo y calidad para entidad del orden nacional (2024).' },
    { name: 'Tableros de control en Power BI', unspsc: '81112200', description: 'Diseño de indicadores, modelos de datos y tableros de inteligencia de negocios.', capacity: 'Tres analistas', experience: 'Tableros de seguimiento presupuestal para alcaldía (2023).' },
  ],
};

const blankItem = () => ({ name: '', unspsc: '', description: '', capacity: '', experience: '', unspsc_reason: '' });

export async function render(view) {
  const p = structuredClone(state.profile || {});
  let catalog = Array.isArray(p.catalog) ? p.catalog.map((x) => ({ ...blankItem(), ...x })) : [];
  let proposal = null;

  view.innerHTML = `<div class="page-head"><h1>Mi perfil</h1><p>Lo que registres aquí define qué procesos son afines y contra qué se comparan los requisitos de cada pliego. Las referencias de soporte dan contexto; la acreditación se hace con los documentos que cargues en cada caso.</p></div>
  <section class="panel stack" style="margin-bottom:14px">
    <div class="sec-title">Completar con asistencia</div>
    <div class="grid2">
      <div class="stack" style="gap:8px"><label class="f">Sitio web público (HTTPS)<input type="url" id="pf-web" placeholder="https://miempresa.com/servicios" value="${esc(p.website || '')}" maxlength="400"></label><div class="row"><button class="btn" id="pf-readweb" type="button">Leer web registrada</button><span class="small muted">Examina hasta 5 páginas públicas.</span></div></div>
      <div class="stack" style="gap:8px"><span class="eyebrow">Portafolio en PDF</span><label class="btn" style="justify-self:start">${icon('upload')} Seleccionar portafolio PDF<input type="file" id="pf-pdf" accept=".pdf" hidden></label><span class="small muted">Hasta 20 MB y 150 páginas. El texto se extrae en tu navegador.</span><div id="pf-pdfst" class="small"></div></div>
    </div>
    <div id="pf-proposal"></div>
    <div class="row"><button class="btn ghost" id="pf-sample" type="button">Cargar ejemplo: servicios de datos</button></div>
  </section>
  <form id="pf" class="stack" novalidate>
    <section class="panel stack">
      <div class="sec-title">Datos del proveedor</div>
      <fieldset class="row"><legend class="eyebrow" style="margin-bottom:6px">Participas como</legend>
        <label class="check"><input type="radio" name="kind" value="juridica" ${p.kind !== 'natural' ? 'checked' : ''}><span>Persona jurídica</span></label>
        <label class="check"><input type="radio" name="kind" value="natural" ${p.kind === 'natural' ? 'checked' : ''}><span>Persona natural</span></label></fieldset>
      <div class="grid2">${FIELDS.slice(0, 4).map(field).join('')}</div>
      <div class="grid3">${CONTACT.map(([k, l, max]) => `<label class="f">${l}<input type="${k === 'contact_email' ? 'email' : 'text'}" id="pf-${k}" maxlength="${max}" value="${esc(p[k] || '')}"></label>`).join('')}</div>
      <p class="small muted" style="margin-top:-6px">Se usan para diligenciar la carta de presentación y los formatos de la oferta.</p>
      ${FIELDS.slice(4, 8).map(field).join('')}
      <label class="check"><input type="checkbox" id="pf-rup" ${p.has_rup ? 'checked' : ''}><span>Tengo RUP vigente y en firme</span></label>
    </section>
    <section class="panel stack">
      <div class="row"><div class="sec-title" style="margin:0">Catálogo de productos y servicios</div><span class="badge" id="pf-ncat"></span><span class="spacer"></span><button class="btn sm" type="button" id="pf-additem">${icon('upload').replace('upload', '')} Producto o servicio</button></div>
      <p class="small muted">La afinidad se acredita cuando el objeto del proceso expresa una necesidad concreta que coincide con el nombre, el alcance o los conceptos de un elemento del catálogo. Escribe nombres específicos (por ejemplo «Mesa de ayuda y soporte técnico en sitio») y un alcance claro. Hasta 20 elementos.</p>
      <div id="pf-cat" class="stack"></div>
    </section>
    <section class="panel stack">
      <div class="sec-title">Referencias de soporte</div>
      ${FIELDS.slice(8).map(field).join('')}
    </section>
    <section class="panel stack">
      <div class="sec-title">Preferencias</div>
      <details class="more" ${(p.departments || []).length ? 'open' : ''}><summary>Departamentos donde puedes ejecutar (${(p.departments || []).length || 'todos'})</summary>
        <div class="grid3" style="margin-top:10px">${DEPARTMENTS.map((d) => `<label class="check"><input type="checkbox" name="dep" value="${esc(d)}" ${(p.departments || []).includes(d) ? 'checked' : ''}><span>${esc(d)}</span></label>`).join('')}</div>
        <p class="small muted">Sin marcar ninguno, los candidatos afines incluyen todo el país.</p></details>
      <label class="check"><input type="checkbox" id="pf-auto" ${p.auto_analysis !== false ? 'checked' : ''}><span><b>Piloto automático.</b> Radar abre solos los casos de los procesos vigentes afines a tu catálogo (hasta 15 activos), estima su viabilidad, analiza los pliegos que cargues y, si un caso es viable, deja los borradores de la oferta para tu aprobación. Nunca presenta ofertas por ti.</span></label>
    </section>
    <div class="row" style="position:sticky;bottom:0;background:var(--bg);padding:12px 0;z-index:5"><button class="btn pri" type="submit" id="pf-save">Guardar mi perfil</button><a class="btn" href="#/para-mi-perfil" id="pf-see">Ver oportunidades</a><span class="small muted" id="pf-status"></span></div>
  </form>`;

  function field([k, label, type, max, required, hint]) {
    const v = esc(p[k] || '');
    return `<label class="f">${label}${required ? ' *' : ''}${type === 'textarea' ? `<textarea id="pf-${k}" maxlength="${max}" rows="3">${v}</textarea>` : `<input type="text" id="pf-${k}" maxlength="${max}" value="${v}">`}${hint ? `<span class="hint">${esc(hint)}</span>` : ''}</label>`;
  }

  function paintCatalog() {
    $('#pf-ncat').textContent = `${catalog.length}/20`;
    $('#pf-additem').disabled = catalog.length >= 20;
    $('#pf-cat').innerHTML = catalog.length ? catalog.map((c, i) => `<div class="catalog-item" data-i="${i}">
      <div class="grid2"><label class="f">Nombre *<input type="text" data-k="name" maxlength="200" value="${esc(c.name)}" placeholder="Ej.: Licenciamiento de software antivirus"></label>
      <label class="f">UNSPSC<input type="text" data-k="unspsc" maxlength="8" inputmode="numeric" value="${esc(c.unspsc)}" placeholder="Opcional, 2 a 8 dígitos">${c.unspsc_reason ? `<span class="hint">Sugerencia: ${esc(c.unspsc_reason)} · <a href="https://www.colombiacompra.gov.co/clasificador-de-bienes-y-servicios" target="_blank" rel="noopener">Validar en el clasificador de la ANCP</a></span>` : ''}</label></div>
      <label class="f">Especificaciones y alcance<textarea data-k="description" maxlength="1500" rows="2">${esc(c.description)}</textarea></label>
      <div class="grid2"><label class="f">Capacidad<textarea data-k="capacity" maxlength="800" rows="2">${esc(c.capacity)}</textarea></label><label class="f">Experiencia<textarea data-k="experience" maxlength="1000" rows="2">${esc(c.experience)}</textarea></label></div>
      <div class="row"><span class="spacer"></span><button class="btn sm danger" type="button" data-rm="${i}">Eliminar elemento</button></div></div>`).join('') : '<div class="empty"><p>Aún no hay productos o servicios. Agrega al menos uno para que Radar pueda acreditar afinidad.</p></div>';
    for (const inp of $$('[data-k]', $('#pf-cat'))) inp.oninput = () => { const i = Number(inp.closest('[data-i]').dataset.i); catalog[i][inp.dataset.k] = inp.value; };
    for (const b of $$('[data-rm]', $('#pf-cat'))) b.onclick = () => { catalog.splice(Number(b.dataset.rm), 1); paintCatalog(); };
  }
  paintCatalog();
  $('#pf-additem').innerHTML = '+ Producto o servicio';
  $('#pf-additem').onclick = () => { if (catalog.length < 20) { catalog.push(blankItem()); paintCatalog(); $$('#pf-cat [data-k="name"]').at(-1)?.focus(); } };

  function collect() {
    const out = { kind: $('input[name="kind"]:checked').value, has_rup: $('#pf-rup').checked, auto_analysis: $('#pf-auto').checked, departments: $$('input[name="dep"]:checked').map((x) => x.value), website: $('#pf-web').value.trim() };
    for (const [k] of FIELDS) out[k] = $('#pf-' + k).value.trim();
    for (const [k] of CONTACT) out[k] = $('#pf-' + k).value.trim();
    out.catalog = catalog.map((c) => ({ name: c.name.trim(), unspsc: c.unspsc.trim(), description: c.description.trim(), capacity: c.capacity.trim(), experience: c.experience.trim(), ...(c.unspsc_reason ? { unspsc_reason: c.unspsc_reason } : {}) })).filter((c) => c.name);
    return out;
  }
  function validate(d) {
    if (!d.name) return 'Escribe el nombre o la razón social.';
    if (!d.keywords && !d.catalog.length) return 'Escribe términos de búsqueda o agrega al menos un producto o servicio.';
    if (d.website && !/^https:\/\/[^\s]+\.[^\s]+/.test(d.website)) return 'El sitio web debe empezar por https://';
    if (d.contact_email && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(d.contact_email)) return 'Revisa el correo para notificaciones.';
    const bad = [d.unspsc, ...d.catalog.map((c) => c.unspsc)].join(',').split(',').map((x) => x.trim()).filter(Boolean).find((x) => !/^\d{2,8}$/.test(x));
    if (bad) return `El código UNSPSC «${bad}» debe tener entre 2 y 8 dígitos.`;
    return null;
  }

  $('#pf').onsubmit = (e) => { e.preventDefault(); busy($('#pf-save'), async () => {
    const d = collect(); const err = validate(d);
    if (err) { toast(err, 'err'); return; }
    d.unspsc = d.unspsc.split(',').map((x) => x.trim()).filter(Boolean).join(', ');
    await q(sb.from('profiles').upsert({ user_id: state.user.id, ...d }, { onConflict: 'user_id' }));
    await reloadProfile();
    $('#pf-status').textContent = 'Perfil guardado. Las alertas y candidatos usan esta versión.';
    toast('Perfil guardado');
    if (d.auto_analysis && d.catalog.length) {
      $('#pf-status').textContent = 'Perfil guardado. Piloto automático: revisando los procesos vigentes contra tu catálogo…';
      try {
        const r = await fn('autopilot', { action: 'run' });
        const { pilotSummary } = await import('./analysis.js');
        if ($('#pf-status')) $('#pf-status').innerHTML = esc(pilotSummary(r)) + ' <a href="#/analisis">Ver análisis de viabilidad</a>';
        const { loadCases, refreshCounts } = await import('../lib/store.js');
        loadCases(); refreshCounts();
        if (r.created) toast(`Radar abrió ${r.created} caso${r.created === 1 ? '' : 's'} afín${r.created === 1 ? '' : 'es'} con viabilidad estimada`);
      } catch (err) { if ($('#pf-status')) $('#pf-status').textContent = 'Perfil guardado. ' + (err.message || ''); }
    }
  }); };

  // ===== Asistente =====
  function paintProposal() {
    const box = $('#pf-proposal');
    if (!proposal) { box.innerHTML = ''; return; }
    const f = proposal.fields || {};
    const labels = Object.fromEntries(FIELDS.map(([k, l]) => [k, l]));
    const keys = Object.keys(f).filter((k) => k !== 'kind' && f[k]);
    box.innerHTML = `<div class="proposal">
      <div class="row"><b>Propuestas para revisar</b><span class="tag">${proposal.engine === 'ai' ? 'Lectura asistida por IA' : 'Lectura automática'}</span><span class="spacer"></span><button class="btn sm ghost" type="button" id="pr-close">Descartar</button></div>
      <p class="small muted">Fuentes: ${proposal.sources.map((s) => esc(s)).join(' · ')}. Revisa y edita antes de aplicar; solo se completan los campos marcados.</p>
      ${keys.length ? `<div class="stack">${keys.map((k) => `<label class="check"><input type="checkbox" data-pf="${k}" ${!String(p[k] || $('#pf-' + k)?.value || '').trim() ? 'checked' : ''}><span style="flex:1"><b>${esc(labels[k] || k)}</b><textarea data-pv="${k}" rows="2" style="margin-top:4px">${esc(f[k])}</textarea></span></label>`).join('')}</div>` : '<p class="muted small">No se detectaron datos generales.</p>'}
      ${(proposal.catalog || []).length ? `<div class="eyebrow">Productos o servicios detectados</div>${proposal.catalog.map((c, i) => `<label class="check"><input type="checkbox" data-pc="${i}" checked><span><b>${esc(c.name)}</b>${c.description ? `<span class="small muted"> · ${esc(c.description.slice(0, 220))}</span>` : ''}${c.unspsc ? `<span class="tag" style="margin-left:6px">UNSPSC sugerido ${esc(c.unspsc)}</span>` : ''}</span></label>`).join('')}` : ''}
      ${(proposal.missing || []).length ? `<p class="small"><b>Falta aportar:</b> ${esc(proposal.missing.join(', '))}</p>` : ''}
      <div class="row"><button class="btn pri" type="button" id="pr-apply">Aplicar seleccionados al formulario</button></div></div>`;
    $('#pr-close').onclick = () => { proposal = null; paintProposal(); };
    $('#pr-apply').onclick = () => {
      let n = 0;
      for (const cb of $$('[data-pf]', box)) if (cb.checked) { const k = cb.dataset.pf; const el = $('#pf-' + k); if (el) { el.value = $(`[data-pv="${k}"]`, box).value; n++; } }
      if (f.kind && $$('[data-pf]:checked', box).length) { const r = $(`input[name="kind"][value="${f.kind}"]`); if (r) r.checked = true; }
      for (const cb of $$('[data-pc]', box)) if (cb.checked && catalog.length < 20) {
        const c = proposal.catalog[Number(cb.dataset.pc)];
        const existing = catalog.find((x) => x.name.trim().toLowerCase() === c.name.trim().toLowerCase());
        if (existing) { for (const k of ['description', 'capacity', 'experience', 'unspsc', 'unspsc_reason']) if (!existing[k] && c[k]) existing[k] = c[k]; }
        else catalog.push({ ...blankItem(), ...c });
        n++;
      }
      paintCatalog(); proposal = null; paintProposal();
      toast(`${n} propuesta${n === 1 ? '' : 's'} aplicada${n === 1 ? '' : 's'}. Revisa y pulsa Guardar mi perfil.`);
    };
  }

  $('#pf-readweb').onclick = (e) => busy(e.currentTarget, async () => {
    const url = $('#pf-web').value.trim();
    if (!/^https:\/\//.test(url)) { toast('Escribe la dirección completa con https://', 'err'); return; }
    toast('Leyendo el sitio…');
    proposal = await fn('profile-assist', { mode: 'web', url });
    paintProposal();
  });
  $('#pf-pdf').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    const st = $('#pf-pdfst');
    try {
      const { extractText } = await import('../lib/extract.js');
      st.textContent = 'Extrayendo texto del PDF…';
      const ex = await extractText(file, (x) => { st.textContent = `Extrayendo texto… ${Math.round(x * 100)} %`; });
      if (ex.chars < 200) { st.textContent = 'El PDF casi no tiene texto legible. Usa una versión con texto seleccionable o aplica OCR.'; return; }
      st.textContent = `${ex.pages || '?'} páginas · ${ex.chars.toLocaleString('es-CO')} caracteres. Generando propuestas…` + (ex.detail ? ' ' + ex.detail : '');
      proposal = await fn('profile-assist', { mode: 'text', filename: file.name, text: ex.segments.map((s) => s.text).join('\n') });
      st.textContent = `Propuestas listas a partir de «${file.name}».`;
      paintProposal();
    } catch (err) { st.textContent = ''; toastError(err); }
  };
  $('#pf-sample').onclick = () => {
    for (const [k] of FIELDS) { const el = $('#pf-' + k); if (el && SAMPLE[k] !== undefined) el.value = SAMPLE[k]; }
    $(`input[name="kind"][value="${SAMPLE.kind}"]`).checked = true;
    catalog = SAMPLE.catalog.map((c) => ({ ...blankItem(), ...c }));
    paintCatalog(); toast('Ejemplo cargado. Edítalo con tus datos y guarda.');
  };
}
