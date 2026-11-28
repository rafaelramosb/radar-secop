// Cálculo de cumplimiento y dictamen (regla de v26).
// Cumplimiento acreditado = Σ pesos que cumplen con evidencia / Σ pesos identificados aplicables × 100.

import { openForOffer } from './secop.js';

export const CATEGORIES = ['Jurídico', 'Experiencia', 'Financiero', 'Técnico', 'Documental', 'Cronograma'];

export function computeVerdict({ requirements, sources, categoryReviews, coverage, row }) {
  const reqs = (requirements || []).map((r) => ({ ...r, weight: Math.min(100, Math.max(1, Math.round(Number(r.weight) || 1))) }));
  const included = reqs.filter((r) => r.status !== 'not_applicable');
  const total = included.reduce((n, r) => n + r.weight, 0);
  const earned = included.filter((r) => r.status === 'pass').reduce((n, r) => n + r.weight, 0);
  const pendingW = included.filter((r) => r.status === 'unknown').reduce((n, r) => n + r.weight, 0);
  const identified = total ? Math.floor((earned / total) * 1000) / 10 : null;
  const pendingPct = total ? Math.round((pendingW / total) * 1000) / 10 : null;
  const reviews = categoryReviews || [];
  const categoriesDone = CATEGORIES.every((c) => reviews.some((x) => x.category === c && ['reviewed', 'not_required'].includes(x.status)));
  const cov = coverage || {};
  const complete = categoriesDone && cov.pliegoRead === true && cov.technicalRead === true && cov.studiesChecked === true
    && cov.scheduleRead === true && cov.formatsChecked === true && cov.adendasChecked === true
    && cov.questionnaireRead === true && cov.identityConfirmed === true
    && (sources || []).some((s) => s.status === 'read') && (sources || []).every((s) => !s.required || s.status === 'read');
  const mandatoryFail = reqs.some((r) => r.mandatory && r.status === 'fail');
  const mandatoryUnknown = reqs.some((r) => r.mandatory && r.status === 'unknown');
  const open = row ? openForOffer(row) : false;
  const viable = complete && open && identified !== null && identified > 80 && !mandatoryFail && !mandatoryUnknown;
  const verdict = mandatoryFail ? 'No viable' : viable ? 'Proyecto viable (preliminar)' : 'Requiere validación';
  const reasons = [];
  if (!viable && !mandatoryFail) {
    if (!complete) reasons.push('La cobertura documental está incompleta: confirma pliego, anexo técnico, estudios, cronograma, formatos, adendas, cuestionario y la identidad del proceso.');
    if (!open) reasons.push('El proceso no aparece abierto para oferta en la fuente (fase de observaciones, manifestación de interés o cierre vencido).');
    if (mandatoryUnknown) reasons.push('Hay requisitos obligatorios sin evidencia de la empresa.');
    if (identified !== null && identified <= 80) reasons.push('El cumplimiento acreditado no supera el 80 %.');
    if (identified === null) reasons.push('No hay requisitos identificados para computar.');
  }
  return { requirements: reqs, score: complete ? identified : null, identified, pendingPct, coverage: { ...cov, complete }, viable, verdict, reasons, mandatoryFail };
}
