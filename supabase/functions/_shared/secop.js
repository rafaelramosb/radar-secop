// Acceso a los datos abiertos oficiales de SECOP II (Colombia Compra Eficiente).
// Se usa en la interfaz (consulta directa) y en el servidor (espejo y alertas).

export const DATASET = 'https://www.datos.gov.co/resource/p6dx-8zbt.json';
export const DOCS_DATASET = 'https://www.datos.gov.co/resource/dmgg-8hin.json';
export const PAGE_SIZE = 24;

export const MODALITIES = [
  'Licitación pública', 'Licitación pública Obra Publica', 'Mínima cuantía', 'Concurso de méritos abierto',
  'Selección Abreviada de Menor Cuantía', 'Selección abreviada subasta inversa', 'Contratación Directa (con ofertas)',
  'Contratación régimen especial (con ofertas)', 'Contratación régimen especial', 'Solicitud de información a los Proveedores',
];

export const DEPARTMENTS = ['Amazonas', 'Antioquia', 'Arauca', 'Atlántico', 'Bolívar', 'Boyacá', 'Caldas', 'Caquetá', 'Casanare', 'Cauca', 'Cesar', 'Chocó', 'Córdoba', 'Cundinamarca', 'Distrito Capital de Bogotá', 'Guainía', 'Guaviare', 'Huila', 'La Guajira', 'Magdalena', 'Meta', 'Nariño', 'Norte de Santander', 'Putumayo', 'Quindío', 'Risaralda', 'San Andrés, Providencia y Santa Catalina', 'Santander', 'Sucre', 'Tolima', 'Valle del Cauca', 'Vaupés', 'Vichada'];

export const quote = (v) => "'" + String(v).replace(/'/g, "''") + "'";
export const splitTerms = (v) => String(v || '').split(',').map((x) => x.trim().slice(0, 100)).filter(Boolean).slice(0, 100);

/** Fecha de hoy en Colombia (AAAA-MM-DD). */
export const todayCO = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bogota' });

/** Expande términos de bases de datos como en v26. */
export function expandTerms(terms) {
  const extra = terms.flatMap((t) => /bases? de datos|\b(?:sql|oracle|postgresql|mysql|dba)\b/i.test(t) ? ['base de datos', 'bases de datos', 'SQL', 'Oracle', 'PostgreSQL'] : []);
  return [...new Set([...terms, ...extra])];
}

/**
 * Construye la consulta SoQL. Filtros combinables; ordena por publicación descendente; 24 por página.
 * @param {Record<string,string>} f q, city, entity, department, mode, unspsc, min, max, services, status(eligible|verify|all), offset
 */
export function buildQuery(f) {
  const w = ['fecha_de_publicacion_del IS NOT NULL'];
  const terms = expandTerms(splitTerms(f.q));
  if (terms.length) w.push('(' + terms.map((x) => `upper(descripci_n_del_procedimiento) like ${quote('%' + x.toUpperCase() + '%')}`).join(' OR ') + ')');
  if (f.city) w.push(`upper(ciudad_entidad) like ${quote('%' + String(f.city).slice(0, 150).toUpperCase() + '%')}`);
  if (f.entity) w.push(`upper(entidad) like ${quote('%' + String(f.entity).slice(0, 150).toUpperCase() + '%')}`);
  if (f.department) w.push(`departamento_entidad=${quote(String(f.department).slice(0, 100))}`);
  if (f.mode) w.push(`modalidad_de_contratacion=${quote(String(f.mode).slice(0, 100))}`);
  if (f.unspsc) {
    if (!/^\d{2,8}$/.test(f.unspsc)) throw Error('El código UNSPSC debe tener entre 2 y 8 dígitos.');
    w.push(`codigo_principal_de_categoria like ${quote('V1.' + f.unspsc + '%')}`);
  }
  for (const [key, op] of [['min', '>='], ['max', '<=']]) {
    if (f[key] !== undefined && f[key] !== '' && f[key] !== null) {
      const n = Number(f[key]);
      if (!Number.isFinite(n) || n < 0) throw Error('El presupuesto debe ser un valor positivo.');
      w.push(`precio_base ${op} ${n}`);
    }
  }
  if (f.services === '1' || f.services === true) w.push("tipo_de_contrato='Prestación de servicios'");
  const status = f.status || 'eligible';
  if (status !== 'all') w.push("estado_del_procedimiento in ('Publicado','Abierto') AND (adjudicado IS NULL OR (adjudicado <> 'Si' AND adjudicado <> 'Sí'))");
  if (status === 'eligible') w.push(`fecha_de_recepcion_de > '${todayCO()}T23:59:59'`);
  if (status === 'verify') w.push('fecha_de_recepcion_de IS NULL');
  const offset = Math.max(0, Math.min(100000, Number(f.offset) || 0));
  return { $where: w.join(' AND '), $order: 'fecha_de_publicacion_del DESC,id_del_proceso DESC', $limit: String(f.limit || PAGE_SIZE), $offset: String(offset) };
}

export async function soql(base, params, { timeout = 25000, retries = 1 } = {}) {
  const url = new URL(base);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const init = { signal: AbortSignal.timeout(timeout), headers: { Accept: 'application/json' } };
      if (typeof globalThis.Deno === 'undefined') init.cache = 'no-store';
      const res = await fetch(url, init);
      if (!res.ok) { last = Error(res.status === 429 ? 'Datos Abiertos está limitando consultas. Intenta de nuevo en un minuto.' : 'La fuente oficial no respondió correctamente (' + res.status + '). Intenta de nuevo.'); if (res.status === 429 || res.status >= 500) continue; throw last; }
      const rows = await res.json();
      if (!Array.isArray(rows)) throw Error('La fuente oficial devolvió una respuesta inesperada.');
      return rows;
    } catch (e) {
      last = e.name === 'TimeoutError' ? Error('Datos Abiertos tardó demasiado en responder. Intenta de nuevo en unos minutos.') : e;
      if (attempt < retries && (e.name === 'TimeoutError' || e.name === 'TypeError')) continue;
    }
  }
  throw last;
}

export async function searchProcesses(filters) {
  const rows = await soql(DATASET, buildQuery(filters));
  return { rows, consultedAt: new Date().toISOString(), hasMore: rows.length === Number(filters.limit || PAGE_SIZE) };
}

export async function getProcess(id) {
  if (!/^CO1\.REQ\.\d+$/.test(id || '')) throw Error('Identificador de proceso inválido.');
  const rows = await soql(DATASET, { $where: `id_del_proceso=${quote(id)}`, $limit: '5', $order: 'fecha_de_ultima_publicaci DESC' });
  // El conjunto puede traer filas repetidas por fase; se prefiere la que trae enlace público.
  return rows.find((r) => extractNotice(urlOf(r))) || rows[0] || null;
}

export const urlOf = (r) => (typeof r?.urlproceso === 'string' ? r.urlproceso : r?.urlproceso?.url) || '';

/** Extrae un noticeUID CO1.NTC verificado de un enlace oficial (incluye rutas de retorno anidadas). */
export function extractNotice(raw, depth = 0) {
  if (!raw || depth > 3) return null;
  try {
    const u = new URL(raw, 'https://community.secop.gov.co');
    if (u.protocol !== 'https:' || u.username || u.password || !['community.secop.gov.co', 'www.secop.gov.co', 'secop.gov.co'].includes(u.hostname)) return null;
    for (const [k, v] of u.searchParams) if (k.toLowerCase() === 'noticeuid' && /^CO1\.NTC\.\d+$/.test(v)) return v;
    for (const [k, v] of u.searchParams) if (['previousurl', 'returnurl'].includes(k.toLowerCase())) { const n = extractNotice(v, depth + 1); if (n) return n; }
  } catch { /* enlace no válido */ }
  return null;
}

export function publicNoticeURL(notice) {
  const u = new URL('https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index');
  u.searchParams.set('noticeUID', notice); u.searchParams.set('isFromPublicArea', 'True'); u.searchParams.set('isModal', 'False');
  return u.href;
}

/** Resuelve el enlace público del expediente; si la fila no lo trae, busca una fase del mismo portafolio y entidad. */
export async function resolveProcessLink(row) {
  const direct = extractNotice(urlOf(row));
  if (direct) return { url: publicNoticeURL(direct), related: false, reference: row.referencia_del_proceso };
  if (!/^CO1\.BDOS\.\d+$/.test(row.id_del_portafolio || '') || !row.codigo_entidad) return { error: 'No se pudo localizar un enlace público de este expediente.' };
  const rows = await soql(DATASET, { $where: `id_del_portafolio=${quote(row.id_del_portafolio)} AND codigo_entidad=${quote(row.codigo_entidad)}`, $limit: '20', $order: 'fecha_de_publicacion_del DESC' });
  const c = rows.find((x) => x.id_del_proceso !== row.id_del_proceso && extractNotice(urlOf(x)));
  if (!c) return { error: 'SECOP no entrega un enlace público recuperable para este expediente en este momento.' };
  return { url: publicNoticeURL(extractNotice(urlOf(c))), related: true, reference: c.referencia_del_proceso, phase: c.fase || 'Fase relacionada' };
}

/** Documentos oficiales publicados para el portafolio del proceso (catálogo anual de archivos SECOP II). */
export async function officialDocuments(row) {
  if (!/^CO1\.BDOS\.\d+$/.test(row?.id_del_portafolio || '')) return [];
  const rows = await soql(DOCS_DATASET, { $where: `proceso=${quote(row.id_del_portafolio)}`, $limit: '200', $order: 'fecha_carga DESC' });
  const nit = String(row.nit_entidad || '').replace(/\D/g, '');
  return rows
    .filter((d) => !nit || !d.nit_entidad || String(d.nit_entidad).replace(/\D/g, '') === nit)
    .map((d) => ({
      id: String(d.id_documento || ''), name: String(d.nombre_archivo || d.descripci_n || 'Documento').slice(0, 250),
      ext: String(d.extensi_n || '').toLowerCase().slice(0, 10), size: Number(d.tamanno_archivo) || 0,
      date: d.fecha_carga || null, url: urlOf({ urlproceso: d.url_descarga_documento }) || null,
      type: guessDocType(d.nombre_archivo || d.descripci_n || ''),
      contract: d.n_mero_de_contrato || null,
    }))
    .filter((d) => d.id && d.url && /^https:\/\/community\.secop\.gov\.co\//.test(d.url));
}

/** Clasificación orientativa por nombre de archivo. */
export function guessDocType(name) {
  const n = String(name || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (/adenda/.test(n)) return 'adenda';
  if (/cronograma/.test(n)) return 'schedule';
  if (/pliego|invitacion|documento base|condiciones|terminos de referencia|convocatoria/.test(n)) return 'pliego';
  if (/estudio(s)? previo|analisis del sector|estudio del sector/.test(n)) return 'study';
  if (/anexo tecnico|ficha tecnica|especificacion|requerimientos tecnicos|alcance/.test(n)) return 'technical';
  if (/formato|formulario|anexo|propuesta economica|carta/.test(n)) return 'format';
  if (/cuestionario/.test(n)) return 'questionnaire';
  return 'other';
}

export const DOC_TYPE_LABELS = { pliego: 'Pliego o invitación', technical: 'Anexo o ficha técnica', study: 'Estudios previos', schedule: 'Cronograma', format: 'Formato o anexo', adenda: 'Adenda', questionnaire: 'Cuestionario', other: 'Otro documento', support: 'Soporte de la empresa' };

/** Convierte una fecha de SECOP (hora de Colombia sin zona) en Date. */
export function parseCO(s) {
  if (!s) return null;
  const v = String(s);
  const d = new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(v) ? v : v.slice(0, 19) + '-05:00');
  return Number.isNaN(d.getTime()) ? null : d;
}

/** ¿Está abierta para oferta según la fuente? (no incluye observaciones ni manifestación de interés). */
export function openForOffer(row, now = Date.now()) {
  const dl = parseCO(row?.fecha_de_recepcion_de);
  return ['Publicado', 'Abierto'].includes(row?.estado_del_procedimiento)
    && !['si', 'sí'].includes(String(row?.adjudicado || '').toLowerCase().trim())
    && !/observaciones|manifestacion de interes/i.test(String(row?.fase || '').normalize('NFD').replace(/\p{M}/gu, ''))
    && !!dl && dl.getTime() > now;
}

/** Copia compacta de una fila oficial para guardar en seguimiento o casos. */
export function snapshot(r) {
  const keep = ['id_del_proceso', 'referencia_del_proceso', 'entidad', 'nit_entidad', 'codigo_entidad', 'id_del_portafolio', 'departamento_entidad', 'ciudad_entidad', 'nombre_del_procedimiento', 'descripci_n_del_procedimiento', 'fase', 'estado_del_procedimiento', 'modalidad_de_contratacion', 'tipo_de_contrato', 'codigo_principal_de_categoria', 'precio_base', 'duracion', 'unidad_de_duracion', 'fecha_de_publicacion_del', 'fecha_de_recepcion_de', 'adjudicado', 'ordenentidad', 'estado_resumen', 'nombre_del_proveedor', 'nit_del_proveedor_adjudicado', 'valor_total_adjudicacion', 'fecha_adjudicacion', 'respuestas_al_procedimiento', 'proveedores_invitados', 'proveedores_que_manifestaron', 'justificaci_n_modalidad_de', 'id_contrato'];
  const out = {};
  for (const k of keep) if (r?.[k] !== undefined && r[k] !== null) out[k] = typeof r[k] === 'string' ? r[k].slice(0, 4000) : r[k];
  const u = urlOf(r); if (u) out.urlproceso = u.slice(0, 1000);
  return out;
}
