// Recorrido de un proceso en Radar: en qué etapa va y cuál es el siguiente paso.
// Se muestra igual en tarjetas, bandeja de análisis, inicio y ficha para que el usuario nunca pierda el hilo.

export const STAGES = ['Afín', 'Estimado', 'Documentos', 'Dictamen', 'Oferta', 'Aprobada', 'Presentada'];

/**
 * @param {{status:string, offer_status?:string, score?:number|null, verdict?:string|null, viable?:boolean, docs?:number, pendingReqs?:number, proc?:object}|null} c
 * @param {object|null} proc estado oficial de la contratación (procStatus): si ya no recibe ofertas, el recorrido se cierra con el resultado.
 * @returns {{stage:number, done:number, state:'active'|'waiting'|'closed'|'done', next:string, actor:'tú'|'Radar'|'—', cta:string}}
 *   stage: índice de la etapa actual (0..6); done: etapas completadas.
 */
export function journey(c, proc = c?.proc || null) {
  const closedByProc = proc && procOutcome(c, proc);
  if (closedByProc) return closedByProc;
  if (!c) return { stage: 0, done: 1, state: 'active', next: 'Abre el caso para que Radar estime la viabilidad y liste los documentos oficiales.', actor: 'tú', cta: 'Abrir caso' };
  const hasEstimate = typeof c.score === 'number';
  const base = hasEstimate ? 2 : 1;
  if (c.status === 'discarded') return { stage: base, done: base, state: 'closed', next: 'Cerrado como no viable por decisión de la empresa. No vuelve a aparecer en tus listas.', actor: '—', cta: '' };
  if (c.offer_status === 'submitted') return { stage: 6, done: 7, state: 'done', next: 'Oferta presentada. Sigue observaciones, evaluación y adjudicación en SECOP II.', actor: 'tú', cta: 'Ver en SECOP II' };
  if (c.offer_status === 'approved') return { stage: 6, done: 6, state: 'active', next: 'Presenta la oferta en SECOP II con tu cuenta siguiendo el kit, y registra el comprobante en Radar.', actor: 'tú', cta: 'Abrir kit de presentación' };
  if (c.offer_status === 'pending_approval') return { stage: 4, done: 4, state: 'active', next: 'Revisa los borradores de la oferta, completa los valores y apruébalos.', actor: 'tú', cta: 'Revisar y aprobar' };
  if (c.status === 'paused') return { stage: c.verdict ? 3 : 2, done: c.verdict ? 3 : 2, state: 'closed', next: 'Pausado por la empresa. Reanúdalo con «Continuar» cuando quieras.', actor: 'tú', cta: 'Reanudar' };
  if (['queued', 'reading', 'comparing'].includes(c.status)) return { stage: 3, done: 3, state: 'waiting', next: 'Radar está leyendo los documentos y comparándolos con tu perfil. Toma unos minutos; te avisará en Alertas.', actor: 'Radar', cta: '' };
  if (c.status === 'attention') return { stage: 3, done: 3, state: 'active', next: 'El análisis no terminó. Solicita un nuevo análisis; si persiste, revisa que los PDF tengan texto.', actor: 'tú', cta: 'Solicitar nuevo análisis' };
  if (c.verdict) {
    if (c.viable) return { stage: 4, done: 4, state: 'active', next: 'El dictamen es viable: prepara los borradores de la oferta.', actor: 'tú', cta: 'Preparar borradores' };
    if (/No viable/.test(c.verdict)) return { stage: 3, done: 4, state: 'active', next: 'Hay requisitos obligatorios que no cumples. Revisa las brechas o descarta el proceso.', actor: 'tú', cta: 'Ver brechas' };
    const n = c.pendingReqs || 0;
    return { stage: 3, done: 4, state: 'active', next: n ? `Carga los soportes de los ${n} requisitos pendientes o confirma lo que falta en SECOP II: el análisis se repite solo.` : 'Confirma en SECOP II cuestionario, adendas e identidad del proceso y carga los documentos faltantes: el análisis se repite solo.', actor: 'tú', cta: 'Completar soportes' };
  }
  if (c.docs) return { stage: 3, done: 3, state: 'waiting', next: 'Documentos cargados: el análisis arranca solo en unos segundos.', actor: 'Radar', cta: '' };
  return { stage: 2, done: base, state: 'active', next: 'Pulsa «Traer documentos» (o «Enviar a Radar» desde el proceso en SECOP II): Radar trae el pliego, los anexos y los estudios previos, los carga y los analiza solo.', actor: 'tú', cta: 'Traer documentos' };
}

const money = (n) => (n ? ' por $' + Math.round(n).toLocaleString('es-CO') : '');

/** Cierre del recorrido por el estado oficial del proceso (adjudicado, cancelado, contratación directa…). */
function procOutcome(c, p) {
  if (c?.status === 'discarded') return null;
  const sent = c?.offer_status === 'submitted';
  const base = c ? (typeof c.score === 'number' ? 2 : 1) : 0;
  const end = (next, cta = 'Ver en SECOP II', state = 'closed', stage = base) => ({ stage, done: state === 'done' ? 7 : stage, state, next, actor: '—', cta });
  switch (p.key) {
    case 'won': return end(`Tu empresa ganó este proceso (${p.winner}${money(p.value)}). Sigue la ejecución del contrato en SECOP II.`, 'Ver en SECOP II', 'done', 6);
    case 'offered': return { stage: 6, done: 6, state: 'waiting', next: p.detail, actor: '—', cta: 'Ver en SECOP II' };
    case 'lost': return end(p.detail, 'Ver resultado');
    case 'awarded': return end(sent ? `Adjudicado a ${p.winner}${money(p.value)}. Tu oferta no fue la elegida: revisa el informe de evaluación para la próxima.` : `Ya se adjudicó a ${p.winner}${money(p.value)}. No recibe ofertas: úsalo como referencia de precio y competencia.`, 'Ver resultado');
    case 'selected': return end('La entidad ya seleccionó al contratista. No recibe ofertas; el contrato aparecerá cuando se firme.', 'Ver resultado');
    case 'cancelled': return end(`${p.label}. No hay oferta que preparar.`);
    case 'evaluation': return sent ? null : end('Cerró la recepción de ofertas y está en evaluación. Ya no es posible ofertar.', 'Ver resultado');
    case 'closing': return sent ? null : end('Pasó la fecha de cierre. Ya no es posible ofertar; espera el informe de evaluación.', 'Ver resultado');
    case 'direct': return end('Contratación directa: solo puede ofertar el proveedor que la entidad invita. Úsalo para saber quién contrata esto, a qué valor y cuándo se renueva.', 'Ver resultado');
    case 'amp': return end('Acuerdo marco: solo cotizan los proveedores del acuerdo en la Tienda Virtual.', 'Ver resultado');
    case 'suspended': return end('Suspendido por la entidad. Espera la reanudación y el nuevo cronograma.');
    case 'draft': return end('La entidad aún no lo publica para ofertas.');
    default: return null;
  }
}

/** Línea de etapas en HTML (compacta para tarjetas o completa con nombres). */
export function journeyHTML(j, { compact = false } = {}) {
  const dots = STAGES.map((name, i) => {
    const cls = i < j.done ? 'done' : i === j.stage ? `cur ${j.state}` : '';
    return `<li class="${cls}" title="${name}"><span class="dot"></span>${compact ? '' : `<span class="lbl">${name}</span>`}</li>`;
  }).join('');
  return `<ol class="journey${compact ? ' compact' : ''}" aria-label="Etapa actual: ${STAGES[j.stage]}">${dots}</ol>`;
}
