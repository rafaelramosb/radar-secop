// Cómo se gana un proceso en SECOP II según la modalidad, en qué estado está la contratación
// (abierta, en evaluación, adjudicada, contratada) y qué contiene cada documento del expediente.
// Fuentes: Ley 1150 de 2007 (modalidades), Decreto 1082 de 2015 (plazos) y guías de Colombia Compra Eficiente para proveedores.
import { modalityClass } from './estimate.js';
import { normalize } from './affinity.js';
import { soql, quote, urlOf } from './secop.js';

const P = (label, desc) => ({ label, desc });

/** Flujo oficial por modalidad: quién puede ofertar, cómo se elige al ganador y las etapas. */
export const FLOWS = {
  licitacion: {
    label: 'Licitación pública', open: true,
    who: 'Cualquier proveedor que cumpla los requisitos habilitantes del pliego (normalmente con RUP vigente y en firme).',
    winner: 'Gana la oferta con mayor puntaje según el pliego: factores técnicos y económicos, apoyo a la industria nacional y los demás criterios que fije la entidad.',
    steps: [
      P('Proyecto de pliego', 'Se publica al menos 10 días hábiles para observaciones. Puedes observar, aún no ofertar.'),
      P('Pliego definitivo y apertura', 'La entidad responde observaciones y abre el proceso. Revisa adendas.'),
      P('Audiencia de riesgos y aclaraciones', 'Se precisan el pliego y la asignación de riesgos.'),
      P('Presentación de ofertas', 'Con tu cuenta de proveedor: cuestionario, documentos y lista de precios antes del cierre.'),
      P('Evaluación y traslado', 'Verificación de habilitantes y puntaje. En el traslado del informe puedes observar y subsanar lo que no otorga puntaje.'),
      P('Adjudicación', 'Se adjudica en audiencia pública.'),
      P('Contrato y garantías', 'Firma en SECOP II, garantía de cumplimiento y acta de inicio.'),
    ],
  },
  abreviada: {
    label: 'Selección abreviada de menor cuantía', open: true,
    who: 'Solo quienes manifiesten interés dentro del plazo. Si son más de 10, la entidad puede sortear quiénes ofertan.',
    winner: 'Gana la oferta con mayor puntaje según el pliego (calidad y precio).',
    steps: [
      P('Proyecto de pliego', 'Se publica al menos 5 días hábiles para observaciones.'),
      P('Apertura y pliego definitivo', 'La entidad abre el proceso. Revisa adendas.'),
      P('Manifestación de interés', 'Dentro de los 3 días hábiles siguientes a la apertura. Sin manifestar interés no puedes ofertar.'),
      P('Presentación de ofertas', 'Con tu cuenta de proveedor, antes del cierre.'),
      P('Evaluación y traslado', 'Verificación, puntaje, observaciones al informe y subsanación.'),
      P('Adjudicación', 'Acto de adjudicación publicado en SECOP II.'),
      P('Contrato y garantías', 'Firma, garantías y acta de inicio.'),
    ],
  },
  subasta: {
    label: 'Selección abreviada · subasta inversa', open: true,
    who: 'Cualquier proveedor que cumpla los requisitos habilitantes y la ficha técnica.',
    winner: 'Gana el menor precio en la subasta entre los oferentes habilitados.',
    steps: [
      P('Proyecto de pliego', 'Se publica al menos 5 días hábiles para observaciones.'),
      P('Apertura y pliego definitivo', 'Revisa la ficha técnica y las adendas.'),
      P('Presentación de ofertas', 'Habilitantes, cumplimiento de la ficha técnica y precio inicial.'),
      P('Verificación de habilitantes', 'Informe con traslado para observar y subsanar.'),
      P('Subasta inversa', 'Lances de precio a la baja entre los habilitados.'),
      P('Adjudicación', 'Al menor precio final.'),
      P('Contrato y garantías', 'Firma, garantías y acta de inicio.'),
    ],
  },
  concurso: {
    label: 'Concurso de méritos', open: true,
    who: 'Consultores (estudios, diseños, interventoría, asesoría) que cumplan los habilitantes.',
    winner: 'Gana la mejor calidad técnica (experiencia y equipo). El precio no es factor de escogencia: se verifica la oferta económica del primero.',
    steps: [
      P('Proyecto de pliego', 'Se publica al menos 5 días hábiles para observaciones.'),
      P('Apertura y pliego definitivo', 'Revisa adendas y el equipo mínimo exigido.'),
      P('Presentación de ofertas', 'Sobre técnico y sobre económico por separado.'),
      P('Evaluación técnica y traslado', 'Puntaje, observaciones al informe y subsanación.'),
      P('Revisión económica del primero', 'Se abre la oferta económica del mejor calificado.'),
      P('Adjudicación', 'Acto de adjudicación publicado en SECOP II.'),
      P('Contrato y garantías', 'Firma, garantías y acta de inicio.'),
    ],
  },
  minima: {
    label: 'Mínima cuantía', open: true,
    who: 'Cualquier proveedor que cumpla la invitación. El RUP no es obligatorio.',
    winner: 'Gana el menor precio que cumpla los requisitos habilitantes.',
    steps: [
      P('Invitación', 'Se publica al menos 1 día hábil antes del cierre. Plazos muy cortos.'),
      P('Observaciones a la invitación', 'Pregunta antes del cierre si algo no está claro.'),
      P('Presentación de ofertas', 'Con tu cuenta de proveedor, antes del cierre.'),
      P('Verificación del menor precio', 'Se revisan los habilitantes de la oferta más barata; si no cumple, la siguiente.'),
      P('Informe de evaluación', 'Se publica por 1 día hábil para observaciones.'),
      P('Aceptación de la oferta', 'La comunicación de aceptación más la oferta son el contrato.'),
      P('Ejecución', 'Garantías (si se exigen) y acta de inicio.'),
    ],
  },
  directa: {
    label: 'Contratación directa', open: false,
    who: 'Solo el proveedor que la entidad escoge e invita. No hay convocatoria abierta.',
    winner: 'La entidad justifica una causal legal (p. ej. no existe pluralidad de oferentes, servicios profesionales o convenio interadministrativo).',
    steps: [
      P('Estudios previos y justificación', 'La entidad documenta la necesidad y la causal de contratación directa.'),
      P('Invitación al proveedor escogido', 'Solo el invitado puede presentar propuesta.'),
      P('Propuesta del invitado', 'El proveedor invitado presenta su oferta en SECOP II.'),
      P('Verificación de idoneidad', 'La entidad certifica la idoneidad del contratista.'),
      P('Contrato y garantías', 'Firma en SECOP II y garantías.'),
      P('Ejecución', 'Acta de inicio, supervisión y pagos.'),
    ],
  },
  especial: {
    label: 'Régimen especial', open: true,
    who: 'Según el manual de contratación de la entidad (empresas del Estado, universidades, ESE y otras).',
    winner: 'Según los términos de la invitación.',
    steps: [
      P('Invitación o términos de referencia', 'Revisa el manual y la invitación de la entidad.'),
      P('Observaciones', 'Dentro del plazo de la invitación.'),
      P('Presentación de ofertas', 'Antes del cierre.'),
      P('Evaluación', 'Según los términos de referencia.'),
      P('Adjudicación', 'Comunicada en SECOP II.'),
      P('Contrato', 'Firma, garantías y acta de inicio.'),
    ],
  },
  rfi: {
    label: 'Solicitud de información', open: false,
    who: 'Cualquier proveedor puede responder. No es una convocatoria para contratar.',
    winner: 'No hay ganador: la entidad usa las respuestas para su estudio de mercado y su presupuesto.',
    steps: [P('Solicitud publicada', 'La entidad pide información o cotizaciones.'), P('Respuestas', 'Envía tu cotización antes de la fecha indicada.'), P('Estudio de mercado', 'Con las respuestas fija el presupuesto del proceso que publicará después.')],
  },
  amp: {
    label: 'Acuerdo marco de precios', open: false,
    who: 'Solo los proveedores adjudicatarios del acuerdo marco en la Tienda Virtual del Estado Colombiano.',
    winner: 'Según las reglas del acuerdo marco (normalmente menor precio entre los proveedores del acuerdo).',
    steps: [P('Evento de cotización', 'La entidad cotiza entre los proveedores del acuerdo.'), P('Orden de compra', 'Se emite al proveedor seleccionado.')],
  },
};
FLOWS.otra = { ...FLOWS.especial, label: 'Otra modalidad' };
FLOWS.enajenacion = { ...FLOWS.especial, label: 'Enajenación de bienes', who: 'Compradores interesados según el aviso de la entidad.' };

export const flowFor = (modality) => FLOWS[modalityClass(modality)] || FLOWS.otra;

const digits = (v) => String(v || '').replace(/\D/g, '');
const clean = (v) => { const s = String(v ?? '').trim(); return !s || /^(no definido|no adjudicado|sin descripcion|n\/a)$/i.test(s) ? '' : s; };

/** NIT con o sin dígito de verificación. */
export function sameNit(a, b) {
  a = digits(a); b = digits(b);
  if (a.length < 6 || b.length < 6) return false;
  return a === b || (a.length === b.length + 1 && a.startsWith(b)) || (b.length === a.length + 1 && b.startsWith(a));
}

const corpName = (v) => normalize(v).replace(/\b(s ?a ?s|s ?a|ltda|e ?u|sas|bic|y cia|cia|limitada|sociedad por acciones simplificada)\b/g, ' ').replace(/\s+/g, ' ').trim();

/** Empresas propias: la del perfil y las del grupo («Nombre · NIT» por línea). */
export function ownCompanies(profile) {
  const out = [];
  if (profile?.name || profile?.tax_id) out.push({ name: corpName(profile.name), nit: digits(profile.tax_id) });
  for (const line of String(profile?.related_companies || '').split(/\n|;/)) {
    const nit = (line.match(/\d[\d.\s-]{5,}\d/) || [''])[0];
    const name = corpName(line.replace(nit, '').replace(/nit/ig, ''));
    if (name || digits(nit)) out.push({ name, nit: digits(nit) });
  }
  return out.filter((c) => c.name.length >= 4 || c.nit.length >= 6);
}

export function isOwnWinner(w, profile) {
  return ownCompanies(profile).some((c) => (c.nit && w.doc && sameNit(c.nit, w.doc)) || (c.name.length >= 5 && corpName(w.name) === c.name));
}

/**
 * Resultado oficial: adjudicación del proceso y contratos firmados (SECOP II · Contratos electrónicos).
 * @param {Record<string,any>} row fila del proceso
 * @param {Array<Record<string,any>>} contracts contratos del mismo portafolio
 */
export function buildAward(row, contracts = [], error = null, ownOffers = []) {
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  let winners = contracts.map((c) => ({ name: clean(c.provider), doc: digits(c.doc), value: num(c.value), state: clean(c.state), signed: c.signed || null, start: c.start || null, end: c.end || null, contract: c.id || null }));
  if (!winners.length && clean(row?.nombre_del_proveedor)) winners = [{ name: clean(row.nombre_del_proveedor), doc: digits(row.nit_del_proveedor_adjudicado), value: num(row.valor_total_adjudicacion), state: 'Adjudicado', signed: row.fecha_adjudicacion || null, start: null, end: null, contract: clean(row.id_contrato) || null }];
  return {
    checkedAt: new Date().toISOString(), winners: winners.filter((w) => w.name).slice(0, 10),
    offers: num(row?.respuestas_al_procedimiento), invited: num(row?.proveedores_invitados), interested: num(row?.proveedores_que_manifestaron),
    justification: clean(row?.justificaci_n_modalidad_de), error: error ? String(error).slice(0, 200) : null,
    ownOffer: ownOffers.length ? [...ownOffers].sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] : null,
  };
}

/**
 * Estado de la contratación en SECOP II (no el del caso en Radar).
 * key: open | pre | interest | closing | evaluation | offered | lost | selected | awarded | won | cancelled | suspended | draft | direct | rfi | amp
 * offered/lost: tu empresa (o su grupo) presentó oferta según SECOP II · Ofertas por proceso.
 * canBid: si todavía se puede preparar y presentar una oferta.
 */
export function procStatus(row, award, profile, now = Date.now()) {
  if (!row) return null;
  const est = normalize(row.estado_del_procedimiento);
  const fase = normalize(row.fase);
  const cls = modalityClass(row.modalidad_de_contratacion);
  const winners = award?.winners?.length ? award.winners : buildAward(row).winners;
  const own = winners.find((w) => isOwnWinner(w, profile));
  const names = [...new Set(winners.map((w) => w.name))];
  const winner = own?.name || names[0] || '';
  const value = winners.reduce((s, w) => s + (w.value || 0), 0);
  const base = { winner, winners: names, value, own: !!own, cls, flow: flowFor(row.modalidad_de_contratacion) };
  const mk = (key, label, short, tone, canBid, detail = '') => ({ ...base, key, label, short, tone, canBid, detail });
  const awarded = winners.length || /seleccionado|adjudicado|celebrado/.test(est) || ['si', 'sí'].includes(String(row.adjudicado || '').toLowerCase()) || normalize(row.estado_resumen) === 'adjudicado';
  const offer = award?.ownOffer || null;
  const offerTxt = offer ? `Tu empresa presentó oferta${offer.date ? ' el ' + new Date(offer.date).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}${offer.value ? ' por $' + Math.round(offer.value).toLocaleString('es-CO') : ''}${offer.name ? ` (${offer.name})` : ''}.` : '';
  if (awarded) {
    if (own) return mk('won', `Ganado por tu empresa · ${own.name}`, 'Ganado por tu empresa', 'ok', false, 'SECOP II registra a tu empresa (o una de tu grupo) como contratista.');
    if (offer && winner) return mk('lost', `Ofertaste · adjudicado a ${winner}`, `No ganado · ${winner}`, 'bad', false, `${offerTxt} La entidad adjudicó a ${winner}. Revisa el informe de evaluación para la próxima.`);
    if (offer) return mk('offered', 'Ofertaste · contratista en selección', 'Oferta presentada · en selección', 'acc', false, `${offerTxt} SECOP II marca el proceso como «Seleccionado»; el contrato aparecerá cuando se firme.`);
    if (winner) return mk('awarded', `Adjudicado a ${winner}${names.length > 1 ? ` y ${names.length - 1} más` : ''}`, `Adjudicado a ${winner}`, 'muted', false, 'Ya tiene contratista: no recibe ofertas.');
    return mk('selected', 'Contratista ya seleccionado', 'Contratista seleccionado', 'muted', false, 'SECOP II marca el proceso como «Seleccionado»: ya no recibe ofertas. El contrato aparece cuando la entidad lo firma.');
  }
  if (offer && !/cancelado|desierto/.test(est)) return mk('offered', /evaluacion/.test(est) ? 'Ofertaste · en evaluación' : 'Ofertaste · esperando evaluación', 'Oferta presentada', 'acc', false, `${offerTxt} Sigue la evaluación y el plazo para subsanar en SECOP II.`);
  if (/cancelado|desierto|terminado/.test(est)) return mk('cancelled', est.includes('desierto') ? 'Declarado desierto' : 'Cancelado por la entidad', 'Cancelado', 'bad', false);
  if (/suspendido/.test(est)) return mk('suspended', 'Suspendido por la entidad', 'Suspendido', 'warn', false, 'Espera a que la entidad lo reanude y revisa el nuevo cronograma.');
  if (/evaluacion/.test(est)) return mk('evaluation', 'En evaluación · ya no recibe ofertas', 'En evaluación', 'muted', false, 'Cerró la recepción de ofertas. Si ofertaste, revisa el informe de evaluación y el plazo para subsanar.');
  if (cls === 'rfi') return mk('rfi', 'Estudio de mercado · no es convocatoria', 'Estudio de mercado', 'acc', false, 'Puedes enviar cotización para influir en el presupuesto; el proceso de contratación se publica después.');
  if (cls === 'amp') return mk('amp', 'Acuerdo marco · solo proveedores del acuerdo', 'Acuerdo marco', 'muted', false);
  if (cls === 'directa') return mk('direct', 'Contratación directa · solo el proveedor invitado', 'Contratación directa', 'muted', false, 'No hay convocatoria abierta: si la entidad no te invitó, no puedes ofertar. Sirve para saber quién contrata qué y cuándo se renueva.');
  if (/borrador|aprobacion|aprobado/.test(est)) return mk('draft', 'Aún no publicado para ofertas', 'Sin publicar', 'muted', false);
  if (/observaciones/.test(fase)) return mk('pre', 'Observaciones al proyecto · aún no recibe ofertas', 'Fase de observaciones', 'acc', true, 'Puedes observar el proyecto de pliego. Las ofertas se reciben después de la apertura.');
  if (/manifestacion de interes/.test(fase)) return mk('interest', 'Manifestación de interés abierta', 'Manifiesta interés', 'acc', true, 'Manifiesta interés en SECOP II dentro del plazo: sin eso no podrás ofertar.');
  const dl = row.fecha_de_recepcion_de ? new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(row.fecha_de_recepcion_de) ? row.fecha_de_recepcion_de : String(row.fecha_de_recepcion_de).slice(0, 19) + '-05:00') : null;
  if (dl && !Number.isNaN(dl.getTime()) && dl.getTime() < now) return mk('closing', 'Cerró la recepción de ofertas', 'Cierre vencido', 'muted', false, 'La fecha de cierre ya pasó; la entidad está por evaluar.');
  return mk('open', dl ? 'Recibe ofertas' : 'Recibe ofertas · sin fecha de cierre registrada', 'Recibe ofertas', 'ok', true, dl ? '' : 'Confirma el cierre en el cronograma de SECOP II.');
}

/** Etapa actual dentro del flujo de la modalidad (índice), según el estado oficial. */
export function flowStep(ps) {
  if (!ps) return 0;
  const n = ps.flow.steps.length;
  const at = (re) => Math.max(0, ps.flow.steps.findIndex((s) => re.test(normalize(s.label))));
  switch (ps.key) {
    case 'pre': return 0;
    case 'interest': return at(/manifestacion/);
    case 'open': return at(/presentacion de ofertas|propuesta del invitado|respuestas|invitacion/);
    case 'closing': case 'evaluation': return at(/evaluacion|verificacion/);
    case 'selected': case 'awarded': case 'won': return ps.winners.length && n > 1 ? n - 1 : at(/adjudicacion|contrato/);
    default: return 0;
  }
}

// ---------- Documentos del expediente ----------
const ROLES = [
  ['adenda', /adenda/, 'Adenda', 'Cambia el pliego o el cronograma; prevalece sobre la versión anterior.', 'yes'],
  ['technical', /anexo tecnico|ficha tecnica|especificacion|requerimientos? tecnicos?/, 'Anexo técnico', 'Lo que debes entregar o cumplir: cantidades, versiones, niveles de servicio.', 'yes'],
  ['risk', /matriz de riesgos?|riesgos previsibles/, 'Matriz de riesgos', 'Riesgos previsibles del contrato, su probabilidad y quién los asume.', 'ref'],
  ['format', /propuesta economica|formato|formulario|carta de presentacion|matriz|anexo \d|anexo no|anexos/, 'Formatos de la oferta', 'Formatos que la entidad exige diligenciar y firmar: carta, experiencia, propuesta económica.', 'yes'],
  ['evaluation', /evaluacion|acta de cierre|verificacion|consolidado|informe final|habilitantes/, 'Evaluación', 'Quiénes ofertaron, puntajes, quién quedó habilitado y por qué.', 'ref'],
  ['execution', /\bacta|poliza|garantia|pago|supervision|memorando|en ejecucion|entregable|liquidacion|informe de ejecucion|aprobacion polizas|seguimiento/, 'Ejecución del contrato', 'Actas, pólizas, pagos o supervisión de un contrato ya firmado.', 'no'],
  ['contract', /contrato|minuta|firmado|pccntr|\bcps\b|clausulado|orden de compra|aceptacion de (la )?oferta/, 'Contrato', 'Contrato firmado: obligaciones, plazo, forma de pago y garantías.', 'ref'],
  ['budget', /\bcdp\b|\bcrp\b|\bsdp\b|disponibilidad presupuestal|registro presupuestal/, 'Certificado presupuestal', 'Confirma que la entidad tiene los recursos (CDP) o que los comprometió (CRP).', 'ref'],
  ['justification', /idoneidad|justificacion|acto administrativo/, 'Justificación de la contratación', 'Por qué la entidad escogió al contratista sin convocatoria abierta.', 'ref'],
  ['market', /analisis del sector|estudio del sector|estudio de(l)? mercado|cotizacion|consultas|sondeo|precios de referencia|\bcot\d|\brup\b/, 'Estudio de mercado', 'Cómo se fijó el presupuesto: cotizaciones y precios de referencia; muestra quién cotizó y a qué precio.', 'ref'],
  ['pliego', /pliego|invitacion|terminos de referencia|documento base|condiciones|convocatoria|aviso/, 'Pliego o invitación', 'Requisitos habilitantes (jurídicos, financieros, experiencia), criterios de evaluación, cronograma, garantías y formatos.', 'yes'],
  ['study', /estudios? previos?|documentos previos|necesidad|^(ok )?ep\b|\bestudio previo/, 'Estudios previos', 'Necesidad, objeto, especificaciones, presupuesto y cómo se calculó, requisitos propuestos, riesgos y garantías.', 'yes'],
  ['schedule', /cronograma/, 'Cronograma', 'Fechas de observaciones, cierre, evaluación y adjudicación.', 'yes'],
  ['offer', /propuesta|oferta/, 'Propuesta del contratista', 'Oferta presentada por el proveedor: alcance, condiciones y precio. Útil como referencia de competencia.', 'ref'],
];
export const NEED_LABEL = { yes: 'Necesario para ofertar', ref: 'Referencia', no: 'No aplica a la oferta' };

/** Qué es un documento del expediente y si sirve para preparar la oferta (por nombre de archivo). */
export function docRole(name, { contract = null } = {}) {
  const n = normalize(String(name || '').replace(/[_.]+/g, ' '));
  for (const [role, re, label, what, need] of ROLES) {
    if (re.test(n)) return { role, label, what, need: contract && need === 'yes' && role !== 'adenda' ? 'ref' : need };
  }
  return { role: 'other', label: 'Otro documento', what: 'Ábrelo en el expediente para confirmar si aplica a la oferta.', need: 'ref' };
}

// ---------- Términos para buscar antecedentes ----------
const STOP = new Set(('contratar contratacion prestacion servicio servicios suministro adquisicion adquirir mantenimiento soporte licencia licencias licenciamiento plan anual para con que los las del por una uno entidad secretaria distrito municipio departamento educacion informacion estandar general integral apoyo gestion actualizacion renovacion compra objeto proceso vigencia correctivo preventivo bogota nacional '
  + 'software plataforma infraestructura tecnologia tecnologica tecnologico sistema sistemas computacional informatica equipos marca derecho derechos uso suscripcion herramienta herramientas solucion soluciones nivel niveles servicio usuarios producto productos '
  + 'dian uae sed sas nit colombia publica publico entidades necesidades requerimientos institucional').split(' '));

/**
 * 1–2 términos distintivos del objeto (marcas, productos, siglas técnicas) para buscar contratos similares.
 * Prioriza la marca declarada («MARCA IBM»), los términos que también aparecen en el catálogo del proveedor
 * y las siglas en mayúsculas cuando el título no está todo en mayúsculas.
 */
export function keyTerms(row, profile = null) {
  const title = String(row?.descripci_n_del_procedimiento || row?.nombre_del_procedimiento || '');
  const acronym = normalize(row?.entidad).split(' ').filter((w) => w.length >= 3).map((w) => w[0]).join('');
  const raw = title.match(/[A-Za-zÁÉÍÓÚÑáéíóúñ0-9][\wÁÉÍÓÚÑáéíóúñ+]*/g) || [];
  const allCaps = raw.filter((w) => /[a-záéíóúñ]/.test(w)).length < raw.length * 0.3;
  const ok = (k) => k.length >= 3 && !STOP.has(k) && !/^\d+$/.test(k) && k !== acronym;
  const out = [];
  const add = (k) => { if (ok(k) && !out.includes(k)) out.push(k); };
  // 1. Marca declarada en el objeto.
  const nt = normalize(title);
  for (const m of nt.matchAll(/\bmarca\s+([a-z0-9+]{2,})/g)) add(m[1]);
  // 2. Términos del objeto que también están en el catálogo del proveedor (sus productos).
  const cat = ' ' + normalize((profile?.catalog || []).map((c) => `${c.name} ${c.description || ''}`).join(' ') + ' ' + (profile?.keywords || '')) + ' ';
  const words = [...new Set(raw.map((w) => normalize(w)))];
  if (cat.trim()) for (const k of words.filter((k) => ok(k) && cat.includes(' ' + k + ' ')).sort((a, b) => a.length - b.length)) add(k);
  // 3. Siglas o marcas en mayúsculas dentro de un título normal.
  if (!allCaps) for (const w of raw) if (/^[A-ZÁÉÍÓÚÑ0-9][A-ZÁÉÍÓÚÑ0-9+]{2,}$/.test(w)) add(normalize(w));
  // 4. Respaldo: las palabras más específicas (largas) del objeto.
  if (!out.length) for (const k of words.filter((k) => ok(k) && k.length >= 7).sort((a, b) => b.length - a.length)) add(k);
  return out.slice(0, 2);
}

// ---------- Consultas a Datos Abiertos (contratos electrónicos SECOP II) ----------
export const CONTRACTS_DATASET = 'https://www.datos.gov.co/resource/jbjy-vk9h.json';
const CONTRACT_COLS = 'id_contrato,proveedor_adjudicado,documento_proveedor,valor_del_contrato,estado_contrato,fecha_de_firma,fecha_de_inicio_del_contrato,fecha_de_fin_del_contrato,nombre_entidad,nit_entidad,objeto_del_contrato,modalidad_de_contratacion,proceso_de_compra,urlproceso';
const mapContract = (c) => ({
  id: c.id_contrato, provider: c.proveedor_adjudicado, doc: c.documento_proveedor, value: Number(c.valor_del_contrato) || 0, state: c.estado_contrato,
  signed: c.fecha_de_firma || null, start: c.fecha_de_inicio_del_contrato || null, end: c.fecha_de_fin_del_contrato || null,
  entity: c.nombre_entidad, entityNit: c.nit_entidad, object: String(c.objeto_del_contrato || '').slice(0, 400), modality: c.modalidad_de_contratacion,
  portfolio: c.proceso_de_compra, url: urlOf(c) || null,
});

/** Contratos firmados para el portafolio del proceso. */
export async function processContracts(row) {
  if (!/^CO1\.BDOS\.\d+$/.test(row?.id_del_portafolio || '')) return [];
  const rows = await soql(CONTRACTS_DATASET, { $select: CONTRACT_COLS, $where: `proceso_de_compra=${quote(row.id_del_portafolio)}`, $limit: '20' }, { timeout: 20000 });
  const nit = digits(row.nit_entidad);
  return rows.filter((c) => !nit || !c.nit_entidad || sameNit(c.nit_entidad, nit)).map(mapContract);
}

/** Adjudicación y contratos del proceso; nunca lanza (el error queda en el resultado). */
export async function awardInfo(row, profile = null) {
  const offers = profile ? ownOffersFor(row, profile).catch(() => []) : Promise.resolve([]);
  try { return buildAward(row, await processContracts(row), null, await offers); } catch (e) { return buildAward(row, [], e?.message || 'Contratos no disponibles', await offers); }
}

/**
 * Antecedentes: contratos firmados en los últimos años con objeto similar (marca, producto o sigla del objeto).
 * Devuelve quién gana, a qué valor y con qué entidades.
 */
export async function marketHistory(row, { years = 3, limit = 50, profile = null } = {}) {
  const terms = keyTerms(row, profile);
  if (!terms.length) return { terms, contracts: [], top: [], sameEntity: [] };
  const since = new Date(Date.now() - years * 365 * 864e5).toISOString().slice(0, 10);
  // Búsqueda de texto completo (indexada, ~1 s) y verificación local de que el objeto contiene los términos.
  const ask = async (ts) => (await soql(CONTRACTS_DATASET, { $select: CONTRACT_COLS, $q: ts.join(' '), $where: `fecha_de_firma > '${since}'`, $order: 'fecha_de_firma DESC', $limit: String(limit) }, { timeout: 20000 }))
    .filter((c) => { const o = ' ' + normalize(c.objeto_del_contrato) + ' '; return ts.every((t) => o.includes(t)); });
  let rows = await ask(terms);
  let used = terms;
  if (rows.length < 3 && terms.length > 1) { rows = await ask([terms[0]]); used = [terms[0]]; }
  const contracts = rows.map(mapContract).filter((c) => c.portfolio !== row.id_del_portafolio);
  const by = new Map();
  for (const c of contracts) {
    const k = digits(c.doc) || corpName(c.provider);
    const t = by.get(k) || { name: c.provider, doc: digits(c.doc), wins: 0, value: 0, entities: new Set() };
    t.wins++; t.value += c.value; t.entities.add(c.entity); by.set(k, t);
  }
  const top = [...by.values()].sort((a, b) => b.wins - a.wins || b.value - a.value).slice(0, 5).map((t) => ({ ...t, entities: [...t.entities].slice(0, 4) }));
  return { terms: used, contracts, top, sameEntity: contracts.filter((c) => sameNit(c.entityNit, row.nit_entidad)) };
}

// ---------- Resultado de varias filas a la vez (listas) y ofertas propias ----------
export const OFFERS_DATASET = 'https://www.datos.gov.co/resource/wi7w-2nvm.json';
const OFFER_COLS = 'id_del_proceso_de_compra,fecha_de_registro,valor_de_la_oferta,nit_del_proveedor,nombre_proveedor';

/** NIT de la empresa y su grupo, con y sin dígito de verificación (como los publica SECOP). */
export function ownNits(profile) {
  const out = new Set();
  for (const c of ownCompanies(profile)) {
    if (c.nit.length < 6) continue;
    out.add(c.nit);
    if (c.nit.length === 10) out.add(c.nit.slice(0, 9));
  }
  return [...out];
}

const mapOffer = (o) => ({ portfolio: o.id_del_proceso_de_compra, date: o.fecha_de_registro || null, value: Number(o.valor_de_la_oferta) || 0, nit: digits(o.nit_del_proveedor), name: clean(o.nombre_proveedor) });
const cache = new Map(); // portafolio → { at, contracts, offers, key }

/**
 * Agrega a cada fila su resultado oficial (contratos firmados y ofertas de tu empresa) en `row.__award`.
 * Consulta por lotes de 40 portafolios; guarda en memoria 10 minutos.
 */
export async function attachAwards(rows, profile) {
  const nits = ownNits(profile); const key = nits.join(',');
  const fresh = (c) => c && Date.now() - c.at < 10 * 60_000 && c.key === key;
  const ports = [...new Set(rows.map((r) => r?.id_del_portafolio).filter((p) => /^CO1\.BDOS\.\d+$/.test(p || '')))].filter((p) => !fresh(cache.get(p)));
  for (let i = 0; i < ports.length; i += 40) {
    const chunk = ports.slice(i, i + 40); const inList = chunk.map(quote).join(',');
    const [cs, os] = await Promise.all([
      soql(CONTRACTS_DATASET, { $select: CONTRACT_COLS, $where: `proceso_de_compra in (${inList})`, $limit: '1000' }, { timeout: 20000 }),
      nits.length ? soql(OFFERS_DATASET, { $select: OFFER_COLS, $where: `id_del_proceso_de_compra in (${inList}) AND nit_del_proveedor in (${nits.map(quote).join(',')})`, $limit: '500' }, { timeout: 20000 }) : Promise.resolve([]),
    ]);
    for (const p of chunk) cache.set(p, { at: Date.now(), key, contracts: cs.filter((c) => c.proceso_de_compra === p).map(mapContract), offers: os.filter((o) => o.id_del_proceso_de_compra === p).map(mapOffer) });
  }
  for (const r of rows) {
    const c = r && cache.get(r.id_del_portafolio);
    if (c) r.__award = buildAward(r, c.contracts.filter((k) => !r.nit_entidad || !k.entityNit || sameNit(k.entityNit, r.nit_entidad)), null, c.offers);
  }
  return rows;
}

/** Ofertas propias de un portafolio (para la ficha). */
export async function ownOffersFor(row, profile) {
  const nits = ownNits(profile);
  if (!nits.length || !/^CO1\.BDOS\.\d+$/.test(row?.id_del_portafolio || '')) return [];
  const os = await soql(OFFERS_DATASET, { $select: OFFER_COLS, $where: `id_del_proceso_de_compra=${quote(row.id_del_portafolio)} AND nit_del_proveedor in (${nits.map(quote).join(',')})`, $limit: '20' }, { timeout: 15000 });
  return os.map(mapOffer);
}

/**
 * Historial de la empresa (y su grupo) en SECOP II: ofertas presentadas y contratos firmados.
 * Devuelve ofertas con su resultado (ganada, adjudicada a otro, en curso) y contratos por renovar.
 */
export async function companyHistory(profile, { years = 3 } = {}) {
  const nits = ownNits(profile);
  if (!nits.length) return { nits, offers: [], contracts: [], renewals: [] };
  const since = new Date(Date.now() - years * 365 * 864e5).toISOString().slice(0, 10);
  const inN = nits.map(quote).join(',');
  const [os, cs] = await Promise.all([
    soql(OFFERS_DATASET, { $select: OFFER_COLS + ',entidad_compradora,descripcion_del_procedimiento,referencia_del_proceso,modalidad', $where: `nit_del_proveedor in (${inN}) AND fecha_de_registro > '${since}'`, $order: 'fecha_de_registro DESC', $limit: '1000' }, { timeout: 30000 }),
    soql(CONTRACTS_DATASET, { $select: CONTRACT_COLS, $where: `documento_proveedor in (${inN}) AND fecha_de_firma > '${since}'`, $order: 'fecha_de_firma DESC', $limit: '1000' }, { timeout: 30000 }),
  ]);
  const contracts = cs.map(mapContract);
  // Ofertas únicas por portafolio (SECOP repite filas por lote o modificación).
  const byPort = new Map();
  for (const o of os) if (!byPort.has(o.id_del_proceso_de_compra)) byPort.set(o.id_del_proceso_de_compra, o);
  const offers = [...byPort.values()].map((o) => ({ ...mapOffer(o), entity: o.entidad_compradora, object: String(o.descripcion_del_procedimiento || '').slice(0, 300), reference: String(o.referencia_del_proceso || '').replace(/\s*\(.*\)\s*$/, '').slice(0, 120), modality: o.modalidad }));
  // Resultado: contratos del portafolio (propios o de otros).
  const ports = offers.map((o) => o.portfolio).filter((p) => /^CO1\.BDOS\.\d+$/.test(p || ''));
  const all = [];
  for (let i = 0; i < ports.length; i += 40) {
    const chunk = ports.slice(i, i + 40);
    all.push(...(await soql(CONTRACTS_DATASET, { $select: CONTRACT_COLS, $where: `proceso_de_compra in (${chunk.map(quote).join(',')})`, $limit: '1000' }, { timeout: 25000 })).map(mapContract));
  }
  const isOwnDoc = (d) => nits.some((n) => sameNit(n, d));
  for (const o of offers) {
    const ks = all.filter((k) => k.portfolio === o.portfolio);
    const mine = ks.find((k) => isOwnDoc(k.doc));
    o.result = mine ? 'won' : ks.length ? 'lost' : 'pending';
    o.winner = mine ? mine.provider : ks[0]?.provider || '';
    o.winValue = (mine || ks[0])?.value || 0;
    o.url = (mine || ks[0])?.url || null;
  }
  const now = Date.now();
  const renewals = contracts.filter((k) => { const end = k.end ? new Date(k.end).getTime() : NaN; return Number.isFinite(end) && end > now - 60 * 864e5 && end < now + 120 * 864e5; })
    .sort((a, b) => new Date(a.end) - new Date(b.end));
  return { nits, offers, contracts, renewals };
}
