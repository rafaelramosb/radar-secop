// Viabilidad estimada ANTES de leer el pliego: combina afinidad, habilitantes declarados en el perfil,
// modalidad y plazo. Es una orientación para priorizar; el dictamen documental es el que decide.
// Compartido por el navegador y las Edge Functions (sin dependencias).
import { normalize, profileAffinity, profileTerms } from './affinity.js';
import { parseCO } from './secop.js';

export const LEVELS = [
  [80, 'alta', 'Alta', 'ok'],
  [60, 'media', 'Media', 'warn'],
  [40, 'baja', 'Baja', 'orange'],
  [0, 'muy_baja', 'Muy baja', 'bad'],
];
export const levelOf = (score) => LEVELS.find(([min]) => score >= min) || LEVELS[LEVELS.length - 1];

/** Clasifica la modalidad de SECOP II en familias con reglas de habilitación parecidas. */
export function modalityClass(modality) {
  const m = normalize(modality);
  if (/solicitud de informacion/.test(m)) return 'rfi';
  if (/minima cuantia/.test(m)) return 'minima';
  if (/subasta/.test(m)) return 'subasta';
  if (/seleccion abreviada/.test(m)) return 'abreviada';
  if (/acuerdo marco/.test(m)) return 'amp';
  if (/licitacion/.test(m)) return 'licitacion';
  if (/concurso de meritos/.test(m)) return 'concurso';
  if (/regimen especial/.test(m)) return 'especial';
  if (/contratacion directa/.test(m)) return 'directa';
  if (/enajenacion/.test(m)) return 'enajenacion';
  return 'otra';
}

const MODALITY = {
  minima: { label: 'Mínima cuantía', rup: false, finance: false, bid: false, points: 5, note: 'Plazos cortos; se adjudica a la oferta de menor precio que cumpla.' },
  abreviada: { label: 'Selección abreviada', rup: true, finance: true, bid: true, points: 4, note: 'Suele exigir RUP, indicadores financieros y garantía de seriedad.' },
  subasta: { label: 'Subasta inversa', rup: true, finance: true, bid: true, points: 3, note: 'Bienes uniformes: gana el menor precio en la subasta.' },
  licitacion: { label: 'Licitación pública', rup: true, finance: true, bid: true, points: 2, note: 'Habilitantes y ponderables exigentes; mayor competencia.' },
  concurso: { label: 'Concurso de méritos', rup: true, finance: true, bid: true, points: 3, note: 'Se califican experiencia y equipo; el precio no da puntaje.' },
  especial: { label: 'Régimen especial', rup: false, finance: true, bid: false, points: 4, note: 'Aplica el manual de contratación de la entidad.' },
  directa: { label: 'Contratación directa', rup: false, finance: false, bid: false, points: 4, note: 'La entidad invita a un proveedor; confirma que la invitación es para ti.' },
  amp: { label: 'Acuerdo marco', rup: true, finance: true, bid: true, points: 1, note: 'Requiere estar habilitado en la Tienda Virtual del Estado.' },
  rfi: { label: 'Solicitud de información', rup: false, finance: false, bid: false, points: 0, note: 'Estudio de mercado: responder no adjudica un contrato.' },
  enajenacion: { label: 'Enajenación', rup: false, finance: false, bid: false, points: 1, note: 'Venta de bienes del Estado.' },
  otra: { label: 'Otra modalidad', rup: false, finance: true, bid: false, points: 3, note: '' },
};
export const modalityInfo = (modality) => MODALITY[modalityClass(modality)];

const has = (v, min = 15) => String(v || '').trim().length >= min;

function likelyRequirements(cls, p, aff) {
  const m = MODALITY[cls];
  const legalText = normalize(`${p.legal_info} ${p.certifications}`);
  const fin = normalize(p.financial_info);
  const reqs = [
    ['Jurídico', 'Carta de presentación de la oferta firmada', 'draft', 'Radar la diligencia con tus datos para que la revises y firmes.'],
    ['Jurídico', 'RUT actualizado', has(p.tax_id, 5) ? 'yes' : 'unknown', has(p.tax_id, 5) ? 'NIT/identificación registrado en tu perfil.' : 'Registra tu NIT o identificación.'],
  ];
  if (p.kind !== 'natural') reqs.push(['Jurídico', 'Certificado de existencia y representación legal (expedición reciente)', /existencia|camara de comercio/.test(legalText) ? 'yes' : 'unknown', 'Normalmente con expedición no mayor a 30 días.']);
  reqs.push(['Jurídico', 'Documento de identidad del proponente o representante legal', 'unknown', 'Se adjunta copia en SECOP II.']);
  reqs.push(['Jurídico', 'Certificación de pago de seguridad social y parafiscales (art. 50 Ley 789 de 2002)', 'draft', 'Radar prepara el formato; lo firma el representante legal o el revisor fiscal.']);
  reqs.push(['Jurídico', 'Antecedentes disciplinarios, fiscales, judiciales y de medidas correctivas', 'unknown', 'Consulta en línea vigente (Procuraduría, Contraloría, Policía).']);
  if (m.rup) reqs.push(['Jurídico', 'RUP vigente y en firme con clasificación UNSPSC del proceso', p.has_rup ? 'yes' : 'no', p.has_rup ? 'Declarado en tu perfil; verifica códigos y firmeza.' : 'Esta modalidad suele exigir RUP y no lo declaras en tu perfil.']);
  if (m.bid) reqs.push(['Jurídico', 'Garantía de seriedad de la oferta', 'unknown', 'Póliza o garantía por el porcentaje y vigencia que fije el pliego.']);
  reqs.push(['Experiencia', 'Experiencia acreditada en contratos de objeto similar', has(p.experience_evidence) ? 'yes' : (has(p.experience) ? 'unknown' : 'no'), has(p.experience_evidence) ? 'Tienes contratos registrados; deben coincidir con lo que pida el pliego (valor, códigos, años).' : 'Registra contratos ejecutados con cliente, objeto, valor y fechas.']);
  if (m.finance) reqs.push(['Financiero', 'Indicadores financieros y organizacionales (liquidez, endeudamiento, cobertura, rentabilidad)', /liquidez|endeudamiento/.test(fin) ? 'yes' : (has(fin) ? 'unknown' : 'no'), /liquidez|endeudamiento/.test(fin) ? 'Registrados en tu perfil; se comparan contra los mínimos del pliego.' : 'Registra tus indicadores con fecha de corte (RUP o estados financieros).']);
  reqs.push(['Técnico', 'Cumplimiento del anexo o ficha técnica', aff.eligible ? 'unknown' : 'no', aff.eligible ? 'Tu catálogo se relaciona con el objeto; el alcance exacto se verifica en el pliego.' : 'El objeto no se relaciona con tu catálogo.']);
  if (cls === 'concurso') reqs.push(['Técnico', 'Equipo de trabajo con hojas de vida y soportes', has(p.team_info) ? 'yes' : 'unknown', 'Perfiles mínimos según el pliego.']);
  reqs.push(['Documental', 'Compromiso anticorrupción', 'draft', 'Radar prepara el formato.']);
  reqs.push(['Documental', 'Declaración de inhabilidades e incompatibilidades', 'draft', 'Radar prepara el formato.']);
  reqs.push(['Económico', 'Propuesta económica dentro del presupuesto oficial', 'draft', 'Radar prepara la estructura; el valor lo decides tú.']);
  return reqs.map(([category, name, have, why]) => ({ category, name, have, why }));
}

/**
 * Estima la viabilidad de participar (0–100) sin el pliego.
 * @returns {Record<string, any>} score 0–100, nivel, factores, bloqueos, fortalezas, riesgos, requisitos probables y recomendación.
 */
export function estimateViability(row, profile = {}, now = Date.now()) {
  const p = profile || {};
  const aff = profileAffinity(row, p);
  const cls = modalityClass(row?.modalidad_de_contratacion);
  const m = MODALITY[cls];
  const text = ' ' + normalize(`${row?.descripci_n_del_procedimiento || ''} ${row?.nombre_del_procedimiento || ''}`) + ' ';
  const kwHits = profileTerms(p).map(normalize).filter((t) => t.length >= 3 && text.includes(' ' + t + ' '));
  const factors = []; const blockers = []; const strengths = []; const risks = [];

  // 1. Afinidad (30)
  let a = 0;
  if (aff.eligible) {
    const concepts = new Set((aff.evidence || []).flatMap((e) => e.basis || []));
    a = Math.min(30, 18 + 6 * Math.max(0, (aff.evidence || []).length - 1) + 3 * Math.max(0, concepts.size - 1));
    strengths.push(`El objeto se relaciona con tu catálogo: ${aff.matched.join(', ')}.`);
  } else if (kwHits.length) {
    a = 6; risks.push(`Solo coinciden palabras clave (${kwHits.slice(0, 4).join(', ')}); el objeto no corresponde claramente a tu catálogo.`);
  } else { risks.push('El objeto no se relaciona con tu catálogo.'); }
  factors.push({ name: 'Afinidad con el catálogo', points: a, max: 30 });

  // 2. Habilitantes jurídicos (20)
  let j = 0;
  if (has(p.tax_id, 5)) j += 4;
  if (p.kind === 'natural' || has(p.legal_rep, 5)) j += 3;
  if (has(p.legal_info)) j += 3;
  if (m.rup) { if (p.has_rup) { j += 10; strengths.push('Declaras RUP vigente, requisito habitual en esta modalidad.'); } else { blockers.push('La modalidad suele exigir RUP vigente y en firme, y tu perfil no lo declara.'); } }
  else j += 10;
  factors.push({ name: 'Habilitantes jurídicos', points: j, max: 20 });

  // 3. Experiencia (20)
  let e = 0;
  if (has(p.experience_evidence, 20)) { e += 12; strengths.push('Tienes contratos ejecutados registrados para acreditar experiencia.'); }
  else risks.push('No registras contratos ejecutados: la experiencia suele ser habilitante.');
  if ((p.catalog || []).some((c) => has(c.experience, 10))) e += 4;
  if (has(p.experience, 20)) e += 4;
  factors.push({ name: 'Experiencia acreditable', points: e, max: 20 });

  // 4. Capacidad financiera (15)
  const fin = normalize(p.financial_info);
  let f;
  if (m.finance) {
    f = /liquidez|endeudamiento/.test(fin) ? 15 : has(fin) ? 7 : 0;
    if (!f) risks.push('No registras indicadores financieros; esta modalidad suele evaluarlos.');
  } else f = 12 + (has(fin) ? 3 : 0);
  factors.push({ name: 'Capacidad financiera', points: f, max: 15 });

  // 5. Tiempo para preparar (10)
  const dl = parseCO(row?.fecha_de_recepcion_de);
  const days = dl ? (dl.getTime() - now) / 864e5 : null;
  const t = days === null ? 4 : days >= 7 ? 10 : days >= 4 ? 7 : days >= 2 ? 4 : days > 0 ? 1 : 0;
  if (days !== null && days < 2 && days > 0) risks.push('Cierra en menos de 2 días: queda poco tiempo para preparar la oferta.');
  if (days !== null && days <= 0) blockers.push('El plazo de recepción de ofertas ya venció.');
  factors.push({ name: 'Tiempo para preparar', points: t, max: 10 });
  if (/observaciones|manifestacion de interes|borrador/.test(normalize(row?.fase))) risks.push(`El proceso está en la fase «${row.fase}»: todavía no se reciben ofertas; revisa el cronograma.`);

  // 6. Modalidad y competencia (5)
  factors.push({ name: 'Modalidad y competencia', points: m.points, max: 5, note: m.note });
  if (cls === 'rfi') blockers.push('Es una solicitud de información (estudio de mercado): no adjudica un contrato.');
  if (cls === 'amp') blockers.push('Los acuerdos marco solo admiten proveedores habilitados en la Tienda Virtual del Estado.');

  let score = factors.reduce((n, x) => n + x.points, 0);
  if (!aff.eligible) score = Math.min(score, 35);
  if (blockers.length) score = Math.min(score, cls === 'rfi' || (days !== null && days <= 0) ? 10 : 45);
  score = Math.max(0, Math.min(100, Math.round(score)));
  const [, level, levelLabel, lcls] = levelOf(score);

  const likely = likelyRequirements(cls, p, aff);
  const missing = likely.filter((r) => r.have === 'no').map((r) => r.name);
  let recommendation;
  if (blockers.length) recommendation = 'No recomendable mientras no resuelvas: ' + blockers.join(' ');
  else if (score >= 80) recommendation = 'Buena candidata. Descarga el pliego desde SECOP II y cárgalo: si el análisis documental confirma más del 80 %, Radar prepara los borradores de la oferta para tu aprobación.';
  else if (score >= 60) recommendation = 'Viable con trabajo. Carga el pliego para confirmar requisitos y completa en tu perfil: ' + (missing.join('; ') || 'los soportes de experiencia y financieros') + '.';
  else recommendation = 'Probabilidad baja de cumplir habilitantes con lo que registras hoy. ' + (missing.length ? 'Te falta: ' + missing.join('; ') + '.' : 'Revisa el pliego antes de invertir tiempo.');

  return {
    version: 1, engine: 'heuristic', score, level, levelLabel, cls: lcls, modality: m.label,
    factors, blockers, strengths, risks, likely_requirements: likely, recommendation,
    summary: `Viabilidad estimada ${levelLabel.toLowerCase()} (${score} %) antes de leer el pliego. ${m.note}`.trim(),
    at: new Date(now).toISOString(),
  };
}
