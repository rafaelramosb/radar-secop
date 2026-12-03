// Resumen detallado de un documento del expediente y su cruce con el perfil, sin IA.
// 1. «Qué se contrata»: el objeto tal como lo escribe la entidad.
// 2. «Lo que piden»: cada exigencia del documento (alcance, componentes técnicos, niveles de servicio,
//    entregables, personal, experiencia, capacidad financiera, documentos, puntaje, garantías y plazos)
//    con su ubicación.
// 3. Cruce: cada exigencia contra los productos y servicios del catálogo, las habilidades técnicas y la
//    información registrada en el perfil → «Lo cubres», «Parcial», «No está en tu perfil» o «Informativo».
// Compartido por el servidor (respaldo cuando la IA no está disponible), el navegador y las pruebas.
import { normalize } from './affinity.js';

export const SUMMARY_VERSION = 5;

/** Categorías de exigencias, en el orden en que se muestran. */
export const ASK_CATEGORIES = [
  ['scope', 'Alcance: lo que debes hacer'],
  ['tech', 'Componentes técnicos, licencias y plataforma'],
  ['sla', 'Soporte y niveles de servicio'],
  ['deliverables', 'Entregables'],
  ['team', 'Personal y equipo de trabajo'],
  ['experience', 'Experiencia exigida'],
  ['financial', 'Capacidad financiera y organizacional'],
  ['legal', 'Documentos y habilitantes jurídicos'],
  ['scoring', 'Criterios de puntaje'],
  ['terms', 'Garantías, plazo y pago'],
];
const CAT_LABEL = Object.fromEntries(ASK_CATEGORIES);
const TECHNICAL = new Set(['scope', 'tech', 'sla', 'deliverables']);

const FACTS = [
  ['Objeto', /\bobjeto\b.{0,20}(?:contratar|consiste|es|del contrato|del proceso)|el objeto (?:del|de la) (?:contrato|presente|proceso)/],
  ['Presupuesto', /presupuesto oficial|valor (?:estimado|total) del contrato|\$\s?\d{1,3}(?:[.,]\d{3}){2,}/],
  ['Plazo de ejecución', /plazo de ejecucion|termino de ejecucion|duracion del contrato/],
  ['Cierre y cronograma', /cierre del proceso|presentacion de (?:ofertas|propuestas)|fecha limite|recepcion de ofertas/],
  ['Garantías', /garantia de seriedad|garantia unica|poliza de cumplimiento|garantias?\b/],
  ['Experiencia exigida', /experiencia (?:minima|especifica|general|acreditada|del proponente)/],
  ['Capacidad financiera', /indice de liquidez|endeudamiento|capital de trabajo|cobertura de intereses/],
  ['Habilitantes jurídicos', /registro unico de proponentes|\brup\b|certificado de existencia/],
  ['Criterios de evaluación', /puntaje|criterios? de (?:evaluacion|calificacion|ponderacion)|factores? de (?:evaluacion|escogencia)|menor precio/],
  ['Requisitos técnicos', /especificaciones tecnicas|ficha tecnica|anexo tecnico|caracteristicas tecnicas/],
  ['Forma de pago', /forma de pago|pagos? (?:mensual|parcial|unico)|desembolso/],
];

// ---------- Texto ----------
/** Une las líneas cortadas del PDF y repara números partidos («202 6» → «2026»). */
const tidy = (t) => String(t || '').replace(/\s*\n\s*/g, ' ').replace(/\b(\d{3}) (\d)\b/g, '$1$2').replace(/\s{2,}/g, ' ').trim();

const BULLET = /^[✓✔•▪●◦–\-➢►]\s*/;
const CONNECTOR = /(?:[,;:(]|\b(?:de|del|la|el|los|las|y|o|e|en|con|para|por|a|al|que|un|una|su|sus|se|sin|entre|como|sobre|cada|este|esta)\b)$/i;
const STARTS_NEW = /^(?:[✓✔•▪●◦–\-➢►]|\d{1,2}(?:\.\d{1,2}){0,4}\.?\s|\([a-z0-9]{1,4} ?\)|[a-h]\.\s|[A-ZÁÉÍÓÚÑ¿“"])/;

/** Líneas repetidas en muchas páginas (membretes, direcciones, «Página X de Y», clasificación). */
function repeatedLines(segments) {
  const count = new Map();
  for (const seg of segments || []) {
    const seen = new Set(String(seg.text || '').split('\n').map((l) => normalize(l).replace(/\b\d+\b/g, '#')).filter((l) => l.length >= 4 && l.length <= 160));
    for (const l of seen) count.set(l, (count.get(l) || 0) + 1);
  }
  const n = (segments || []).length;
  return new Set([...count].filter(([, c]) => c >= 3 && c >= n * 0.3).map(([l]) => l));
}

/** Une las líneas del PDF en líneas lógicas: separa ítems de lista y títulos, une oraciones cortadas. */
function logicalLines(text, drop) {
  const raw = String(text || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !drop.has(normalize(l).replace(/\b\d+\b/g, '#')) && !/^p[aá]gina \d+( de \d+)?$/i.test(l));
  if (!raw.length) return [];
  const lens = raw.map((l) => l.length).sort((a, b) => a - b);
  const wide = Math.max(60, lens[Math.floor(lens.length * 0.85)] || 80);
  const out = []; let cur = raw[0]; let last = raw[0];
  for (const l of raw.slice(1)) {
    const breakHere = last.length < wide * 0.72 && !CONNECTOR.test(last) && STARTS_NEW.test(l);
    if (breakHere || (BULLET.test(l) && !CONNECTOR.test(last)) || /^\d{1,2}(?:\.\d{1,2}){0,4}\.?\s+[A-ZÁÉÍÓÚÑ]/.test(l) && !CONNECTOR.test(last)) { out.push(cur); cur = l; } else cur += ' ' + l;
    last = l;
  }
  out.push(cur);
  return out;
}

/** Cláusulas: numerales («1.», «2.2.1», «(a)», «a.»), viñetas, líneas de lista y oraciones, con su ubicación. */
function clauses(segments) {
  const drop = repeatedLines(segments);
  const raw = [];
  for (const seg of segments || []) {
    for (const line of logicalLines(seg.text, drop)) {
      const t = tidy(line);
      const parts = t.split(/\s(?=(?:\d{1,2}(?:\.\d{1,2}){0,4}\.?\s+[A-ZÁÉÍÓÚÑ(“"])|(?:\([a-z]{1,4} ?\)\s)|(?:[a-h]\.\s+[A-ZÁÉÍÓÚÑ])|(?:[✓✔•▪●◦–➢►]\s))|(?<=[.;])\s+(?=[A-ZÁÉÍÓÚÑ¿(])/);
      let carry = '';
      for (const p of parts) {
        const s = (carry + p).replace(BULLET, '').trim();
        if (/^(?:\d{1,2}(?:\.\d{1,2}){0,4}\.?|[a-h]\.|\([a-z]{1,4} ?\))$/i.test(s)) { carry = s + ' '; continue; }
        carry = '';
        if (s.length >= 18) raw.push({ loc: seg.loc || '', s: s.length > 900 ? s.slice(0, 900) : s });
      }
    }
  }
  const where = new Map();
  for (const c of raw) { const k = normalize(c.s).slice(0, 50); if (!where.has(k)) where.set(k, new Set()); where.get(k).add(c.loc); }
  return raw.filter((c) => (where.get(normalize(c.s).slice(0, 50))?.size || 0) < 3);
}

const HEADING = /^(?:\d{1,2}(?:\.\d{1,2}){0,3}\.?\s+)?([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ ,;:/()-]{6,90})(?:[:.]|\s|$)/;

const CAT_RULES = [
  ['scoring', /puntaje|puntos|factores? de (evaluacion|ponderacion|escogencia)|criterios? de (evaluacion|calificacion|desempate)|ponderacion|asignara \d+|apoyo a la industria nacional|incentivo/],
  ['financial', /indice de liquidez|endeudamiento|capital de trabajo|razon de cobertura|rentabilidad del (patrimonio|activo)|capacidad (financiera|organizacional)|patrimonio/],
  ['experience', /experiencia (minima|especifica|general|acreditada|del proponente|comprobada)|certificaciones? de contratos|contratos ejecutados|codigos? (unspsc|del clasificador)|smmlv/],
  ['legal', /registro unico de proponentes|\brup\b|certificado de existencia|representacion legal|antecedentes|paz y salvo|parafiscales|seguridad social|\brut\b|cedula|consorcio|union temporal|carta de presentacion|compromiso anticorrupcion|inhabilidad/],
  ['team', /profesional|ingenier|tecnolog[oa]|perfil (del|de los)|hoja de vida|equipo (de trabajo|minimo)|personal (minimo|requerido)|anos de experiencia|certificad[oa] (en|como)|lider|gerente de proyecto|especialista/],
  ['terms', /garantia (de seriedad|unica|de cumplimiento)|poliza|amparo|plazo de ejecucion|termino de ejecucion|forma de pago|pago (mensual|unico|parcial)|unico pago|anticipo|vigencia del contrato|desembolso/],
  ['sla', /tiempo de (respuesta|solucion|atencion)|niveles? de servicio|\bans\b|\bsla\b|7 ?x ?24|24 ?x ?7|horas habiles|mesa de (ayuda|servicio)|incidente|disponibilidad (de|del) (servicio|la plataforma)|soporte (tecnico|remoto|en sitio)|ticket/],
  ['deliverables', /entregables?|informe (mensual|final|tecnico|de gestion)|acta de (recibo|inicio|entrega)|documentacion (tecnica|del)|manual(es)? de|bitacora|plan de trabajo/],
  ['tech', /licencia|licenciamiento|software|suscripcion|version|modulo|plataforma|nube|cloud|servidor|base de datos|integracion|api\b|tablero|dashboard|analitica|inteligencia (de negocios|artificial)|power bi|almacenamiento|cifrado|autenticacion|usuarios? (con perfil|concurrentes|nominales)|hardware|equipo de computo|infraestructura|red\b|seguridad de la informacion/],
  ['scope', /garantizar|realizar|ejecutar|prestar el servicio|administrar|operar|implementar|migrar|desarrollar|configurar|instalar|actualizar|mantener|capacitar|capacitacion|transferencia de conocimiento|acompanamiento|evolucionar|suministrar|proveer/],
];

const ASK_SIGNAL = /\b(debe|deberan?|deber[aá]|se requiere|requerid[oa]s?|exige|exigira|como minimo|minimo|maximo|hasta|incluir|incluye|incluira|contar con|garantizar|suministrar|proveer|entregar|realizar|mantener|cumplir|acreditar|presentar|aportar|allegar|disponer|asegurar|obligaciones?)\b/;
const PROCEDURE = /manifestacion de interes|audiencia|observaciones (al|a los|sobre)|cronograma|sorteo|expedicion de adendas|veedur|convocatoria limitada|mipyme|oferta electronica|en el secop|plataforma (del )?secop|propuesta (electronica|en linea)/;
const BOILER = /\((carrera|calle)\b|objeto de la entidad|se encuentran en el numeral|\bpiso \d|\bedificio\b|\bcarrera \d|\bcalle \d|sotano|gestion ambiental|seguridad y salud en el trabajo|\bsst\b|residuos|recursos naturales|ahorr(ar|o) (de )?(agua|energia)|constitucion|lealtad y buena fe|obligaciones generales|legislacion aplicable|protocolo de fallas|respuestas? a los tickets|primeros auxilios|confidencialidad|reservad[oa]s?|cedula de ciudadania|\bsigla\b|correo electronico|secop ii|colombia compra eficiente|indisponibilidad|falla (general|particular)|ley \d|decreto \d|articulo \d|codigo civil|ministerio publico|supervisor (y|o) (el )?interventor|facultad de modificar|multas?\b|clausula penal|caducidad|terminacion unilateral|liquidacion del contrato|pacto de integridad|seguridad aeroportuaria|habeas data|tratamiento de datos personales|domicilio contractual/;
const STOP = new Set(('para como entre sobre desde hasta segun dentro donde cuando cada todo toda todos todas este esta estos estas dicho dicha mismo misma deben debera deberan debe sera seran podra contrato contratista entidad proponente oferta ofertas proceso numero articulo pliego documento anexo cual cuales tiene tienen sido ello caso servicio servicios minimo maximo durante cobertura vigencia mediante parte partes forma acuerdo traves solo sean sera haya hayan cumplir incluir realizar garantizar contar presentar acreditar entregar todos cuenta caso '
  + 'datos informacion solucion sistema sistemas gestion actividades actividad necesarias necesario requerido requeridos requerida tecnico tecnica tecnicos especializado especializada proyecto proyectos objeto alcance condiciones relacion relacionados aquellos aquellas otros otras general generales especifica especifico nivel niveles calidad '
  // Palabras funcionales: no dicen nada del perfil y producían cruces falsos («con», «los», «del»).
  + 'del los las con una uno unos unas que por sus nos les mas pero sin ser hay fue han muy ese esa esos esas aqui alli asi tal tan cual son estan esta estado estados dos tres cuatro cinco seis siete ocho nueve diez primer primera segundo segunda cada actual actualmente cantidad marca caracteristica caracteristicas ante bajo tras toda dar hacer haber debe tener lugar dia dias mes meses ano anos hora horas vez veces sitio sitios '
  + 'the and for with from that this are was not all any per its our your into other via').split(' '));

// Variantes que significan lo mismo para el cruce con el perfil.
const SYN = { dashboards: 'tablero', dashboard: 'tablero', tableros: 'tablero', cloud: 'nube', analytics: 'analitica', analitico: 'analitica', analiticos: 'analitica', bi: 'inteligencia', business: 'inteligencia', intelligence: 'inteligencia', licencias: 'licencia', licenciamiento: 'licencia', capacitaciones: 'capacitacion', formacion: 'capacitacion', entrenamiento: 'capacitacion', training: 'capacitacion', soporte: 'soporte', support: 'soporte', datawarehouse: 'bodega', warehouse: 'bodega', lago: 'lake', lakehouse: 'lake', etl: 'integracion', integraciones: 'integracion', pipelines: 'integracion', pronostico: 'prediccion', pronosticos: 'prediccion', predictivo: 'prediccion', predictiva: 'prediccion', forecasting: 'prediccion', modelos: 'modelo', machine: 'aprendizaje', learning: 'aprendizaje', ia: 'artificial', ai: 'artificial', azure: 'azure', aws: 'aws', gcp: 'google', mineria: 'mineria' };
// Palabras comunes en documentos técnicos: por sí solas no prueban que el perfil cubra la exigencia.
const WEAK = new Set('soporte licencia diseno automatico administracion mantenimiento operacion operativo servicio plataforma seguridad gestion monitoreo configuracion actualizacion version usuario acceso red tiempo instalacion documentacion capacitacion infraestructura componente funcionamiento disponibilidad respaldo integracion modelo tecnologia equipo personal remoto sitio mensual diario anual control reporte informe entrega cumplimiento procedimiento proceso hardware software'.split(' '));
const stem = (w) => SYN[w] || (w.length >= 6 && w.endsWith('es') ? w.slice(0, -2) : w.length >= 5 && w.endsWith('s') ? w.slice(0, -1) : w);
const tokens = (txt) => [...new Set(normalize(txt).split(' ').filter((w) => (w.length >= 3 || ['bi', 'ia', 'ai'].includes(w)) && !STOP.has(w) && !/^\d+$/.test(w)).map(stem))];

// ---------- Objeto ----------
/** El objeto del proceso, tal como lo escribe la entidad. */
export function findObject(segments) {
  for (const seg of segments || []) {
    const t = tidy(seg.text);
    const m = t.match(/(?:^|[\s“"])(?:\d{1,2}(?:\.\d{1,2})*\.?\s*)?(?:OBJETO|Objeto)(?: DEL (?:CONTRATO|PROCESO)| del (?:contrato|proceso))?\s*[:.]\s*[“"«]?\s*([^”"»•]{25,700}?)\s*(?:[”"»]|\.\s|DOCUMENTO:|$)/)
      || t.match(/(?:^|\s)(?:\d{1,2}\.?\s*)?OBJETO\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ,][^]{25,600}?)(?:\.\s|\.$)/)
      || t.match(/\bObjeto\s*\|\s*([^|]{25,700}?)\s*(?:\||$)/)
      || t.match(/\bel objeto (?:del (?:presente )?(?:contrato|proceso)(?: de contratación)?|a contratar) (?:es|será|consiste en)[:\s]+[“"«]?([^”"»]{25,700}?)(?:[”"»]|\.\s|$)/i);
    if (m && /x{5,}|\[incluir|_{4,}|\[indicar|\.{5,}|…{2,}/i.test(m[1])) continue; // formato con espacios para diligenciar
    if (m) return { text: m[1].replace(/\s+(Tipo de Contrato|Modalidad|Plazo de ejecuci[oó]n|Valor|Presupuesto)\b.*$/i, '').replace(/\s+/g, ' ').replace(/\s+([.,;])/g, '$1').trim().replace(/\.$/, ''), loc: seg.loc || '' };
  }
  return null;
}

// ---------- Cruce con el perfil ----------
function profileIndex(profile = {}) {
  const items = (profile.catalog || []).filter((c) => c && c.name).map((c) => ({ name: c.name, nameToks: new Set(tokens(c.name)), toks: new Set(tokens(`${c.name} ${c.description || ''} ${c.category || ''}`)) }));
  const fields = [
    ['palabras clave', profile.keywords], ['actividad', profile.activity], ['certificaciones', profile.certifications],
    ['equipo', profile.team_info], ['experiencia', `${profile.experience || ''} ${profile.experience_evidence || ''}`], ['capacidad', profile.capacity],
  ].map(([label, v]) => ({ label, toks: new Set(tokens(v || '')) }));
  return { items, fields };
}

const has = (v, n = 20) => String(v || '').trim().length > n;

/**
 * Cruza una exigencia con el perfil.
 * @returns {{status:'yes'|'partial'|'no'|'info', by:string, note:string}}
 */
export function matchAsk(ask, profile = {}, idx = profileIndex(profile)) {
  const n = normalize(ask.text);
  switch (ask.category) {
    case 'legal':
      if (/registro unico de proponentes|\brup\b/.test(n)) return profile.has_rup ? { status: 'yes', by: 'RUP declarado', note: 'Declaras RUP vigente.' } : { status: 'no', by: '', note: 'Pide RUP y no lo declaras en tu perfil.' };
      return { status: 'todo', by: '', note: 'Documento que debes aportar con la oferta.' };
    case 'financial': {
      const cmp = compareIndicators(ask.text, profile.financial_info);
      if (cmp) return cmp;
      return /liquidez|endeudamiento|capital|patrimonio|rentabilidad/.test(normalize(profile.financial_info)) ? { status: 'partial', by: 'Indicadores financieros', note: 'Tienes indicadores registrados: compara cada valor con el exigido.' } : { status: 'no', by: '', note: 'Registra tus indicadores financieros (RUP) para compararlos.' };
    }
    case 'experience': {
      if (!has(profile.experience_evidence)) return { status: 'no', by: '', note: 'No registras contratos ejecutados para acreditar experiencia.' };
      const t = tokens(ask.text); const ev = new Set(tokens(profile.experience_evidence));
      const hit = t.filter((w) => ev.has(w));
      return hit.length >= 2 ? { status: 'yes', by: 'Contratos ejecutados', note: `Tus contratos mencionan ${hit.slice(0, 4).join(', ')}.` } : { status: 'partial', by: 'Contratos ejecutados', note: 'Tienes contratos registrados: confirma objeto, valor y códigos exigidos.' };
    }
    case 'team':
      return has(profile.team_info) ? { status: 'partial', by: 'Equipo registrado', note: 'Tienes equipo registrado: confirma perfiles, títulos y años exigidos.' } : { status: 'no', by: '', note: 'No registras equipo de trabajo en tu perfil.' };
    case 'scoring': case 'terms':
      return { status: 'info', by: '', note: '' };
    default: {
      const t = tokens(ask.text);
      if (!t.length) return { status: 'info', by: '', note: '' };
      const strength = (hit) => hit.reduce((acc, w) => acc + (WEAK.has(w) ? 0.5 : 1), 0);
      let best = null;
      for (const it of idx.items) {
        const hit = t.filter((w) => it.toks.has(w));
        const strong = hit.filter((w) => !WEAK.has(w));
        const sc = strength(hit);
        const inName = strong.filter((w) => it.nameToks.has(w)).length;
        if (!best || sc > best.sc || (sc === best.sc && inName > best.inName)) best = { name: it.name, hit, strong, sc, inName };
      }
      if (best && best.strong.length >= 2 && best.sc >= 2.5) return { status: 'yes', by: best.name, note: `Relacionado por: ${best.hit.slice(0, 5).join(', ')}.` };
      if (best && best.strong.length === 1 && best.sc >= 2) return { status: 'partial', by: best.name, note: `Relación parcial con ${best.name} (${best.hit.slice(0, 4).join(', ')}): confirma que lo cubres.` };
      const fieldHits = idx.fields.map((f) => ({ label: f.label, hit: t.filter((w) => f.toks.has(w) && !WEAK.has(w)) })).sort((a, b) => b.hit.length - a.hit.length)[0];
      // Una sola palabra en común solo cuenta si está en el nombre del producto (no en su descripción),
      // o si al menos dos palabras coinciden con tus habilidades, actividad o certificaciones.
      const nameHit = best && best.strong.length >= 1 && best.inName >= 1;
      if (nameHit || (fieldHits && fieldHits.hit.length >= 2)) {
        const by = nameHit ? best.name : fieldHits.label;
        const words = nameHit ? best.strong : fieldHits.hit;
        return { status: 'partial', by, note: `Relación parcial con ${by} (${words.slice(0, 3).join(', ')}): confirma que lo cubres.` };
      }
      return { status: 'no', by: '', note: 'No aparece en tu catálogo ni en tus habilidades registradas.' };
    }
  }
}

// Indicadores financieros: compara lo exigido con lo registrado en el perfil.
const INDICATORS = [
  ['liquidez', /indice de liquidez|\bliquidez\b/], ['endeudamiento', /endeudamiento/], ['cobertura de intereses', /cobertura de intereses/],
  ['ROE', /\broe\b|rentabilidad (sobre|del) (el )?patrimonio/], ['ROA', /\broa\b|rentabilidad (sobre|del) (el )?activo/],
];
const num = (v) => Number(String(v).replace(/\s/g, '').replace(',', '.'));
export function compareIndicators(askText, financialInfo) {
  const a = normalize(String(askText).replace(/(\d),(\d)/g, '$1p$2'));
  const f = normalize(String(financialInfo || '').replace(/(\d),(\d)/g, '$1p$2'));
  if (!f) return null;
  const notes = []; let ok = 0; let bad = 0;
  for (const [label, re] of INDICATORS) {
    const m = a.match(new RegExp('(?:' + re.source + ')' + '.{0,60}?(mayor o igual|menor o igual|mayor|menor|superior|inferior|minimo|maximo)\\D{0,15}(\\d+(?:p\\d+)?)'));
    if (!m) continue;
    const fm = f.match(new RegExp('(?:' + re.source + ')' + '\\D{0,25}(\\d+(?:p\\d+)?)'));
    if (!fm) { notes.push(`${label}: no registrado`); continue; }
    const need = num(m[m.length - 1].replace('p', ',')); const mine = num(fm[fm.length - 1].replace('p', ','));
    const high = /mayor|superior|minimo/.test(m[m.length - 2]);
    const pass = high ? mine >= need : mine <= need;
    pass ? ok++ : bad++;
    notes.push(`${label}: exigen ${high ? '≥' : '≤'} ${String(need).replace('.', ',')}, tienes ${String(mine).replace('.', ',')}${pass ? ' ✓' : ' ✗'}`);
  }
  if (!notes.length) return null;
  return { status: bad ? 'no' : ok ? 'yes' : 'partial', by: 'Indicadores financieros', note: notes.join(' · ') };
}

// ---------- Exigencias del documento ----------
function categorize(n, heading) {
  for (const [cat, re] of CAT_RULES) if (re.test(n)) return cat;
  const h = normalize(heading).replace(/ /g, '');
  if (/especificacion|alcance|obligacionesespecificas|requerimientostecnicos|anexotecnico|fichatecnica/.test(h)) return 'scope';
  return null;
}

const TECH_SECTION = /especificacion|alcance|obligacionesespecificas|obligacionesespeciales|obligacionestecnicas|requerimiento|entregable|anexotecnico|fichatecnica|condicionestecnicas|caracteristicas|componentes|niveldeservicio|soportetecnico/;
const OTHER_SECTION = /obligacionesgenerales|obligacionesdelaentidad|obligacionesdelsupervisor|capacidad|experiencia|habilitante|juridic|financier|organizacional|puntaje|ponderacion|evaluacion|garantia|formadepago/;
const TECH_RULES = CAT_RULES.filter(([k]) => ['team', 'sla', 'deliverables', 'tech', 'scope'].includes(k));
const short = (t, n) => { t = t.replace(/^\(?[a-z0-9]{1,4}(?:\.\d{1,2}){0,3}[.)]\s+/i, '').trim(); if (t.length <= n) return t; const cut = t.slice(0, n); return cut.slice(0, Math.max(cut.lastIndexOf(' '), n - 60)) + '…'; };

const numericHeavy = (t) => { const d = (t.match(/\d/g) || []).length; return d / Math.max(1, t.length) > 0.18 || /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b.*\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/.test(t); };

/**
 * Exigencias del documento con categoría, ubicación y detalle.
 * En las secciones técnicas (o en todo un anexo técnico) cada numeral es un ítem con sus literales, viñetas y
 * líneas de lista como detalle; en el resto toma las cláusulas que exigen algo (experiencia, indicadores, documentos, puntaje…).
 */
export function extractAsks(segments, { max = 50, perCategory = 12, techDoc = false } = {}) {
  const cls = clauses(segments);
  const obj = findObject(segments); const objectNorm = obj ? normalize(obj.text).slice(0, 60) : '';
  let heading = techDoc ? 'ESPECIFICACIONES TECNICAS' : ''; let item = null;
  const found = [];
  const close = () => {
    if (!item) return;
    let title = item.title.replace(/^\d{1,2}(?:\.\d{1,2}){0,4}\.?\s+/, '').replace(/\s+\d{1,2}(?:\.\d{1,2}){1,5}\.?$/, '');
    // Rótulo de tabla («Marca y Modelo», «Cantidad»): el dato real está en la primera línea de detalle.
    if (item.details.length && /^(marca|modelo|marca y modelo|cantidad|caracteristicas?|descripcion|referencia|tipo|especificaciones?)( (y|del|de la|de los) [a-z ]{3,30})?$/.test(normalize(title))) title = `${title}: ${item.details.shift()}`;
    if (!item.details.length && (title.length < 30 && !ASK_SIGNAL.test(normalize(title)) || /:$/.test(title.trim()))) { item = null; return; } // título suelto sin contenido
    if (title.length < 25 && item.details.length <= 1 && (item.details[0] || '').length < 60 && !ASK_SIGNAL.test(normalize(title))) { item = null; return; } // celda de tabla
    const all = normalize(title + ' ' + item.details.join(' '));
    let cat = 'scope';
    for (const [k, re] of TECH_RULES) if (re.test(normalize(title))) { cat = k; break; }
    if (cat === 'scope') for (const [k, re] of TECH_RULES) if (k !== 'scope' && re.test(all)) { cat = k; break; }
    found.push({ category: cat, text: short(title, 240), details: item.details.slice(0, 10), loc: item.loc, score: 6 + Math.min(item.details.length, 4), key: normalize(title).slice(0, 80) });
    item = null;
  };
  for (const c of cls) {
    const n = normalize(c.s);
    if (objectNorm && n.includes(objectNorm)) continue;
    const numbered = /^\d{1,2}(?:\.\d{1,2}){0,4}\.?\s+\S/.test(c.s);
    // Encabezado en mayúsculas (con o sin numeral).
    const up = c.s.match(/^(?:\d{1,2}(?:\.\d{1,2}){0,4}\.?\s+)?([A-ZÁÉÍÓÚÑ0-9][A-ZÁÉÍÓÚÑ0-9 ,;:/()–.-]{6,})(?=\s+[A-ZÁÉÍÓÚÑ]?[a-záéíóúñ]|$)/);
    if (up && up[1].replace(/[^A-ZÁÉÍÓÚÑ]/g, '').length >= 6) {
      const rest = c.s.slice(up[0].length).trim();
      if (rest.length < 25) { close(); heading = c.s; if (techDoc && numbered && TECH_SECTION.test(normalize(c.s).replace(/ /g, ''))) item = { title: c.s, details: [], loc: c.loc }; continue; }
      if (numbered || /^[A-ZÁÉÍÓÚÑ ]{12,}$/.test(up[1].trim())) { close(); heading = up[0]; }
    }
    // Títulos de sección en minúsculas que cambian de contexto.
    if (c.s.length < 110 && /^(?:\d{1,2}(?:\.\d{1,2}){0,4}\.?\s+)?obligaciones\s+(?:generales|del contratista|de la entidad|del supervisor|de las partes|de la [a-záéíóúñ]+|del [a-záéíóúñ]+)\b/i.test(c.s) && !/especial|especific|tecnic/i.test(c.s)) { close(); heading = 'OBLIGACIONES GENERALES'; continue; }
    if (c.s.length < 110 && /^(?:\d{1,2}(?:\.\d{1,2}){0,4}\.?\s+)?obligaciones\s+(?:especiales|especificas|específicas|tecnicas|técnicas)\b/i.test(c.s)) { close(); heading = 'OBLIGACIONES ESPECIFICAS'; continue; }
    const hn = normalize(heading).replace(/ /g, '');
    const inTech = (techDoc || TECH_SECTION.test(hn)) && !OTHER_SECTION.test(hn);
    if (inTech) {
      if (BOILER.test(n) || PROCEDURE.test(n)) continue;
      if (numbered) { close(); item = { title: c.s, details: [], loc: c.loc }; continue; }
      if (numericHeavy(c.s)) continue; // filas de inventario o tablas de códigos
      if (item) { if (item.details.length < 14) item.details.push(short(c.s, 170)); continue; }
      const listItem = c.s.length <= 160 && !/[.;:]$/.test(c.s.trim()) && /alcance|especificacion|componente|requerimiento|incluye|comprende/.test(hn + ' ' + n);
      if (!ASK_SIGNAL.test(n) && !/\b\d+\s*(usuarios?|licencias?|horas|dias|meses|anos|gb|tb|%)\b/.test(n) && !listItem) continue;
      let cat = 'scope'; for (const [k, re] of TECH_RULES) if (re.test(n)) { cat = k; break; }
      found.push({ category: cat, text: short(c.s, 240), details: [], loc: c.loc, score: 4, key: n.slice(0, 80) });
      continue;
    }
    close();
    if (BOILER.test(n) || PROCEDURE.test(n)) continue;
    const cat = categorize(n, heading);
    if (!cat) continue;
    if (cat === 'financial' && /consorci|union(es)? temporal/.test(n)) continue;
    if (cat === 'financial' && !(/liquidez|endeudamiento|cobertura de intereses|\broe\b|\broa\b|rentabilidad|capital de trabajo|patrimonio/.test(n) && /\d/.test(n))) continue;
    if (cat === 'legal' && !/proponente|oferente|propuesta|oferta/.test(n)) continue;
    if (cat === 'legal' && (/consorci|union(es)? temporal|correo|plataforma|una sola propuesta/.test(n) || !/certificad|certificacion|carta de presentacion|registro unico|\brup\b|antecedentes|paz y salvo|parafiscales|seguridad social|\brut\b|cedula|documento de identidad|compromiso|formato|inhabilidad|existencia y representacion/.test(n))) continue;
    if (cat === 'scoring' && !/\b\d+\s*puntos?\b|hasta \d+|menor precio|precio mas bajo|orden de elegibilidad por/.test(n)) continue;
    const signal = ASK_SIGNAL.test(n);
    const qty = /\b\d+\s*(usuarios?|licencias?|horas|dias|meses|anos|gb|tb|smmlv|%|por ciento|certificaciones|contratos|profesionales)\b|\(\d+\)|\d+[.,]\d+/.test(n);
    if (TECHNICAL.has(cat) && !qty) continue; // fuera de la sección técnica solo si trae cantidades
    const inSection = OTHER_SECTION.test(normalize(heading).replace(/ /g, ''));
    const score = (signal ? 2 : 0) + (qty ? 2 : 0) + (inSection ? 1 : 0) + (c.s.length > 60 ? 1 : 0);
    if (score < 3) continue;
    found.push({ category: cat, text: short(c.s, 280), details: [], loc: c.loc, score, key: n.slice(0, 80) });
  }
  close();
  const seen = new Set(); const unique = found.filter((a) => (seen.has(a.key) ? false : (seen.add(a.key), true)));
  const out = [];
  for (const [cat] of ASK_CATEGORIES) {
    const list = unique.filter((a) => a.category === cat);
    const keep = new Set([...list].sort((a, b) => b.score - a.score).slice(0, perCategory));
    out.push(...list.filter((a) => keep.has(a)));
  }
  return out.slice(0, max).map(({ category, text, details, loc }) => ({ category, text, details, loc }));
}

/** Formatos que la entidad exige diligenciar («FORMATO 1 - CARTA DE PRESENTACIÓN…»). */
export function extractFormats(segments, { anexos = false } = {}) {
  const t = (segments || []).map((x) => tidy(x.text)).join(' | ');
  const out = []; const seen = new Set();
  for (const m of t.matchAll(anexos ? /\b(?:FORMATO|ANEXO)\s*(?:N[°ºo.]*\s*)?(\d{1,2}[A-Z]?)\s*[-–:.]\s*([A-ZÁÉÍÓÚÑ][^|\n]{4,110}?)(?=\s*(?:\||FORMATO|ANEXO|Entidad|Proceso|Señores|Ciudad|$))/gi : /\bFORMATO\s*(?:N[°ºo.]*\s*)?(\d{1,2}[A-Z]?)\s*[-–:.]\s*([A-ZÁÉÍÓÚÑ][^|\n]{4,110}?)(?=\s*(?:\||FORMATO|ANEXO|Entidad|Proceso|Señores|Ciudad|$))/g)) {
    const title = m[2].replace(/\s+/g, ' ').replace(/\s+Ciudad\b.*$/, '').replace(/(\bDEL\s+PROPONENTE)(\s+PROPONENTE)+$/i, '$1').replace(/(?<!\bDEL)\s+PROPONENTE$/i, '').trim();
    const key = m[1] + normalize(title).slice(0, 30);
    if (seen.has(key)) continue; seen.add(key);
    out.push({ num: m[1], title, loc: '' });
  }
  return out;
}

/** Riesgos asignados al contratista en una matriz de riesgos. */
export function extractRisks(segments) {
  const t = (segments || []).map((x) => tidy(x.text)).join(' ');
  const rows = t.split(/\s(?=\d{1,2}\s+(?:General|Espec[ií]fico)\s)/).slice(1);
  return rows.map((r) => {
    const n = normalize(r);
    const who = /\bcontratista\b/.test(n) && !/\bentidad\b.*\bentidad\b/.test(n) ? 'Contratista' : /\bcontratista\b/.test(n) ? 'Compartido' : 'Entidad';
    const desc = r.replace(/^\d{1,2}\s+(?:General|Espec[ií]fico)\s+(?:Interno|Externo)?\s*(?:Planeaci[oó]n|Selecci[oó]n|Contrataci[oó]n|Ejecuci[oó]n)?\s*(?:De\s+\S+|Operacional(?:es)?|Econ[oó]mico|Regulatorio|Tecnol[oó]gico|Ambiental|Social|Pol[ií]tico)?\s*/i, '');
    const level = (n.match(/\b(bajo|medio|alto|extremo)\b/) || [])[1] || '';
    return { who, level, text: desc.slice(0, 200) };
  }).filter((x) => x.text.length > 20);
}

/**
 * Resumen del documento con exigencias cruzadas contra el perfil.
 * @param {{segments:Array<{loc:string,text:string}>, filename:string, doc_type?:string, kind?:string}} doc
 * @param {object} profile
 */
export function heuristicDocSummary(doc, profile = {}) {
  const segments = doc.segments || [];
  const sents = clauses(segments);
  const norms = sents.map((x) => normalize(x.s));
  const facts = [];
  for (const [label, re] of FACTS) {
    const i = norms.findIndex((n) => re.test(n) && !BOILER.test(n));
    if (i >= 0) facts.push({ label, value: sents[i].s.slice(0, 320), loc: sents[i].loc });
  }
  const object = findObject(segments);
  if (object && !facts.some((f) => f.label === 'Objeto')) facts.unshift({ label: 'Objeto', value: object.text.slice(0, 320), loc: object.loc });

  const idx = profileIndex(profile);
  const fname = normalize(doc.filename);
  const techDoc = /anexo tecnico|especificaciones? tecnicas?|ficha tecnica|requerimientos? tecnicos?|condiciones tecnicas/.test(fname);
  let asks = doc.kind === 'soporte' ? [] : extractAsks(segments, { techDoc }).map((a) => ({ ...a, match: matchAsk({ ...a, text: a.text + ' ' + (a.details || []).join(' ') }, profile, idx) }));
  // Formatos: cada uno es un documento que debes diligenciar y firmar.
  const formats = doc.kind === 'soporte' ? [] : extractFormats(segments, { anexos: /formato/.test(fname) });
  for (const f of formats) {
    const fn = normalize(f.title);
    const cat = /experiencia/.test(fn) ? 'experience' : /economic|precio/.test(fn) ? 'terms' : 'legal';
    const note = /economic|precio/.test(fn) ? 'Formato de propuesta económica: Radar prepara el borrador y tú defines el valor.' : /consorcio|union temporal/.test(fn) ? 'Solo si te presentas en consorcio o unión temporal.' : /carta de presentacion|anticorrupcion|pacto/.test(fn) ? 'Radar lo diligencia con tus datos para que lo revises y firmes.' : 'Formato que debes diligenciar y firmar.';
    asks.push({ category: cat, text: `Formato ${f.num}: ${f.title}`, details: [], loc: f.loc, match: { status: cat === 'experience' ? matchAsk({ category: 'experience', text: f.title }, profile, idx).status : 'todo', by: '', note } });
  }
  // Formatos sin texto legible (p. ej. .doc antiguos de criterios de desempate): se describen por su nombre.
  if (!segments.length && /anexo|formato/.test(fname)) asks.push({ category: /mipyme|mujer|discapacidad|indigena|reincorporacion|pension|vejez|afro|victima/.test(fname) ? 'scoring' : 'legal', text: String(doc.filename).replace(/\.[a-z0-9]+$/i, ''), details: [], loc: '', match: { status: 'todo', by: '', note: /mipyme|mujer|discapacidad|indigena|reincorporacion|pension|vejez/.test(fname) ? 'Criterio de desempate o puntaje adicional: diligéncialo solo si tu empresa cumple la condición.' : 'Formato que debes diligenciar.' } });
  // Matriz de riesgos: los que quedan a cargo del contratista.
  const risks = /matriz de riesgo|riesgos/.test(fname) ? extractRisks(segments) : [];
  for (const r of risks.filter((x) => x.who !== 'Entidad').slice(0, 10)) asks.push({ category: 'terms', text: `Riesgo a cargo del ${r.who === 'Compartido' ? 'contratista (compartido)' : 'contratista'}${r.level ? ' · ' + r.level : ''}: ${r.text}`, details: [], loc: '', match: { status: 'info', by: '', note: 'Inclúyelo en tu precio y en tu plan de trabajo.' } });
  const byCat = Object.fromEntries(ASK_CATEGORIES.map(([k]) => [k, asks.filter((a) => a.category === k).length]));
  const tech = asks.filter((a) => TECHNICAL.has(a.category));
  const graded = asks.filter((a) => !['info', 'todo'].includes(a.match.status));
  const covered = graded.filter((a) => a.match.status === 'yes').length;
  const partial = graded.filter((a) => a.match.status === 'partial').length;

  // Resumen en prosa: qué es, qué se contrata y qué concentra el documento.
  const topCats = ASK_CATEGORIES.filter(([k]) => byCat[k]).sort((a, b) => byCat[b[0]] - byCat[a[0]]).slice(0, 3).map(([, l]) => l.toLowerCase());
  const lead = sents.filter((x, i) => !/objeto de la entidad|mision|funciones de la/.test(norms[i]) && /objeto|contratar|adquirir|adquisicion|suministro|prestacion|alcance|renovacion|licenciamiento/.test(norms[i]) && !BOILER.test(norms[i])).slice(0, 2).map((x) => x.s.slice(0, 260));
  const parts = [];
  if (object) parts.push(`Se contrata: ${object.text.slice(0, 300)}.`); else if (lead.length && !formats.length && !risks.length) parts.push(lead.join(' '));
  if (formats.length) parts.push(`Trae ${formats.length} formato(s) para la oferta: ${formats.map((f) => f.title.toLowerCase()).slice(0, 6).join('; ')}.`);
  if (risks.length) parts.push(`Matriz con ${risks.length} riesgos; ${risks.filter((r) => r.who !== 'Entidad').length} quedan a cargo del contratista.`);
  if (asks.length) parts.push(`El documento trae ${asks.length} exigencias${topCats.length ? `, sobre todo de ${topCats.join(', ')}` : ''}.`);
  if (graded.length) parts.push(`Con lo registrado en tu perfil cubres ${covered} y tienes relación parcial con ${partial} de ${graded.length} que se pueden comparar.`);
  const summary = parts.join(' ') || (sents.slice(0, 2).map((x) => x.s.slice(0, 260)).join(' ') || 'No se encontró texto descriptivo suficiente en este documento.');

  // Coincidencias y brechas (compatibles con la versión anterior) y productos relacionados.
  // Productos del catálogo: los que responden a exigencias y los que el documento menciona.
  const docToks = new Set(tokens(norms.join(' ')));
  const mentioned = idx.items.filter((it) => { const hit = [...it.toks].filter((w) => docToks.has(w)); return hit.length >= 2 || (hit.length === 1 && it.toks.size <= 2); }).map((it) => it.name);
  const products = [...new Set([...asks.filter((a) => a.match.status === 'yes' && idx.items.some((it) => it.name === a.match.by)).map((a) => a.match.by), ...mentioned])];
  const aligned = []; const gaps = [];
  for (const p of products) { const k = asks.filter((a) => a.match.by === p && a.match.status === 'yes').length; aligned.push(k ? `Tu producto «${p}» responde a ${k} exigencia(s) del documento.` : `El documento menciona lo que ofreces en «${p}».`); }
  for (const a of asks.filter((x) => x.match.status === 'yes' && !products.includes(x.match.by))) aligned.push(a.match.note);
  for (const a of asks.filter((x) => x.match.status === 'no')) gaps.push(TECHNICAL.has(a.category) ? `${CAT_LABEL[a.category]}: ${a.text.slice(0, 140)}` : a.match.note);
  const legacy = legacyChecks(norms.join(' '), profile);
  for (const g of legacy.gaps) if (!gaps.some((x) => x === g)) gaps.push(g);
  for (const g of legacy.aligned) if (!aligned.includes(g)) aligned.push(g);

  const techScore = tech.length ? (tech.filter((a) => a.match.status === 'yes').length + 0.5 * tech.filter((a) => a.match.status === 'partial').length) / tech.length : null;
  const reqScore = legacy.total ? legacy.met / legacy.total : null;
  const productScore = (profile.catalog || []).length ? Math.min(1, products.length / Math.min(2, profile.catalog.length)) : 0;
  const mix = [[techScore, 0.55], [reqScore, 0.3], [productScore, 0.15]].filter(([v]) => v !== null);
  const wsum = mix.reduce((s, [, w]) => s + w, 0);
  const score = doc.kind === 'soporte' ? null : Math.round(100 * (wsum ? mix.reduce((s, [v, w]) => s + v * w, 0) / wsum : 0));

  return {
    engine: 'heuristic', version: SUMMARY_VERSION, title: doc.filename, doc_type: doc.doc_type || 'other',
    object, summary, asks,
    coverage: { graded: graded.length, covered, partial, missing: graded.length - covered - partial, tech: tech.length },
    key_facts: facts, requirements_found: asks.length,
    fit: { score, aligned: [...new Set(aligned)].slice(0, 8), gaps: [...new Set(gaps)].slice(0, 8), products },
    alerts: [],
  };
}

function legacyChecks(docNorm, p) {
  const checks = [
    [/registro unico de proponentes|\brup\b/, !!p.has_rup, 'Pide RUP y no lo declaras', 'Declaras RUP vigente.'],
    [/indice de liquidez|endeudamiento|capital de trabajo/, /liquidez|endeudamiento/.test(normalize(p.financial_info)), 'Evalúa indicadores financieros y no los tienes registrados', 'Tus indicadores financieros están registrados.'],
    [/experiencia (?:minima|especifica|general|acreditada|del proponente|comprobada)/, has(p.experience_evidence), 'Exige experiencia y no registras contratos ejecutados', 'Tienes contratos ejecutados para acreditar experiencia.'],
    [/garantia de seriedad|poliza/, null, 'Exige garantía o póliza: tramítala con tu aseguradora', ''],
    [/equipo de trabajo|personal minimo|hoja de vida/, has(p.team_info), 'Pide equipo de trabajo y no lo registras', 'Tienes equipo registrado.'],
  ];
  const gaps = []; const aligned = []; let total = 0; let met = 0;
  for (const [re, ok, gap, good] of checks) {
    if (!re.test(docNorm)) continue;
    if (ok === null) { gaps.push(gap); continue; }
    total++;
    if (ok) { met++; aligned.push(good); } else gaps.push(gap);
  }
  return { gaps, aligned, total, met };
}

/**
 * Consolidado del expediente: objeto y exigencias de todos los documentos, sin duplicados.
 * @param {Array<{filename:string, summary?:object}>} docs
 * @param {string} fallbackObject objeto del proceso según SECOP II
 */
export function consolidateAsks(docs, fallbackObject = '') {
  const withSm = docs.filter((d) => d.summary && Array.isArray(d.summary.asks));
  const objDoc = withSm.find((d) => d.summary.object?.text);
  const seen = new Set(); const asks = [];
  for (const d of withSm) for (const a of d.summary.asks) {
    const k = normalize(a.text).slice(0, 70);
    if (seen.has(k)) continue; seen.add(k);
    asks.push({ ...a, file: d.filename });
  }
  const graded = asks.filter((a) => a.match?.status && !['info', 'todo'].includes(a.match.status));
  return {
    object: objDoc ? { ...objDoc.summary.object, file: objDoc.filename } : fallbackObject ? { text: fallbackObject, loc: '', file: 'SECOP II' } : null,
    asks, docs: withSm.length,
    coverage: { graded: graded.length, covered: graded.filter((a) => a.match.status === 'yes').length, partial: graded.filter((a) => a.match.status === 'partial').length, missing: graded.filter((a) => a.match.status === 'no').length },
  };
}
