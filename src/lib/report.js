// Informe Word (.docx) del análisis de viabilidad, generado en el navegador.
import { AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { CATEGORIES } from '../shared/verdict.js';
import { DOC_TYPE_LABELS } from '../shared/secop.js';
import { fmtDateTime, money } from './ui.js';

const STATUS = { pass: 'Cumple', fail: 'No cumple', unknown: 'Pendiente', not_applicable: 'No aplica' };
const CAT_STATUS = { reviewed: 'Revisada', not_found: 'Sin hallazgos en lo leído', not_required: 'No exigida (sustentado)' };
const SRC_STATUS = { read: 'Leído', partial: 'Lectura parcial', blocked: 'Acceso restringido o ilegible', not_found: 'No se consiguió · validar', not_published: 'Publicación pendiente de la entidad' };

const p = (text, opts = {}) => new Paragraph({ spacing: { after: 120 }, ...opts, children: [new TextRun({ text: String(text ?? ''), size: 21, font: 'Calibri', ...(opts.run || {}) })] });
const h = (text, level = HeadingLevel.HEADING_2) => new Paragraph({ heading: level, spacing: { before: 240, after: 120 }, children: [new TextRun({ text, font: 'Calibri', bold: true, color: '14389F' })] });
const cell = (text, opts = {}) => new TableCell({
  width: opts.width ? { size: opts.width, type: WidthType.PERCENTAGE } : undefined,
  shading: opts.head ? { type: ShadingType.CLEAR, color: 'auto', fill: 'E3E9FB' } : undefined,
  margins: { top: 60, bottom: 60, left: 90, right: 90 },
  children: [new Paragraph({ children: [new TextRun({ text: String(text ?? '—'), size: 18, font: 'Calibri', bold: !!opts.head })] })],
});
const table = (headers, rows, widths) => new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  borders: { top: { style: BorderStyle.SINGLE, size: 4, color: 'D7DDE9' }, bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D7DDE9' }, left: { style: BorderStyle.SINGLE, size: 4, color: 'D7DDE9' }, right: { style: BorderStyle.SINGLE, size: 4, color: 'D7DDE9' }, insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'D7DDE9' }, insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'D7DDE9' } },
  rows: [new TableRow({ tableHeader: true, children: headers.map((x, i) => cell(x, { head: true, width: widths?.[i] })) }), ...rows.map((r) => new TableRow({ children: r.map((x, i) => cell(x, { width: widths?.[i] })) }))],
});

export async function buildReportDocx({ report, caseRow, profile }) {
  const row = caseRow.snapshot || {};
  const reqs = report.requirements || [];
  const sources = report.sources || [];
  const children = [
    new Paragraph({ alignment: AlignmentType.LEFT, spacing: { after: 60 }, children: [new TextRun({ text: 'RADAR SECOP · INFORME DE VIABILIDAD DOCUMENTAL', bold: true, size: 18, color: '566179', font: 'Calibri' })] }),
    new Paragraph({ heading: HeadingLevel.TITLE, spacing: { after: 120 }, children: [new TextRun({ text: String(row.nombre_del_procedimiento || row.descripci_n_del_procedimiento || caseRow.process_id).slice(0, 300), bold: true, size: 32, font: 'Calibri' })] }),
    p(`Proveedor: ${profile?.name || '—'}${profile?.tax_id ? ' · NIT/ID ' + profile.tax_id : ''}`),
    p(`Generado: ${fmtDateTime(new Date())} · Informe del ${fmtDateTime(report.created_at)} · Motor: ${report.engine === 'ai' ? 'análisis asistido por IA con citas verificadas' : report.engine === 'decision' ? 'decisión empresarial' : 'lectura automática por patrones'}`),
    h('Proceso'),
    table(['Campo', 'Valor'], [
      ['Referencia', row.referencia_del_proceso], ['ID SECOP II', caseRow.process_id], ['Entidad', row.entidad],
      ['Modalidad', row.modalidad_de_contratacion], ['Fase registrada', row.fase], ['Presupuesto', money(row.precio_base)],
      ['Cierre registrado', fmtDateTime(row.fecha_de_recepcion_de)], ['Ciudad', [row.ciudad_entidad, row.departamento_entidad].filter(Boolean).join(', ')],
    ], [30, 70]),
    h('Dictamen'),
    p(report.verdict, { run: { bold: true, size: 26, color: report.viable ? '147346' : /No viable/.test(report.verdict) ? 'B0222A' : '9A5306' } }),
    p(`Cumplimiento acreditado sobre requisitos identificados: ${report.identified_score ?? 'Sin base'}${report.identified_score !== null && report.identified_score !== undefined ? ' %' : ''} · Pendiente de verificación: ${report.pending_pct ?? '—'}${report.pending_pct !== null && report.pending_pct !== undefined ? ' %' : ''} · Cobertura documental: ${report.coverage?.complete ? 'completa' : 'parcial'}`),
    p(report.summary || ''),
    p('El porcentaje mide el cumplimiento documentado sobre los requisitos identificados. No es probabilidad de adjudicación. La decisión de participar exige cotejar el expediente vigente, los plazos, las adendas y los soportes en SECOP II.', { run: { italics: true, color: '566179', size: 18 } }),
  ];
  if ((report.category_reviews || []).length) {
    children.push(h('Verificación por categoría'));
    children.push(table(['Categoría', 'Estado', 'Nota'], CATEGORIES.map((c) => { const x = report.category_reviews.find((r) => r.category === c) || {}; return [c, CAT_STATUS[x.status] || '—', x.note || '']; }), [20, 22, 58]));
  }
  if (reqs.length) {
    children.push(h('Requisitos identificados'));
    children.push(table(['Categoría', 'Requisito', 'Oblig.', 'Peso', 'Resultado', 'Fuente y ubicación', 'Evidencia o soporte pendiente'],
      reqs.map((r) => [r.category, r.name, r.mandatory ? 'Sí' : 'No', r.weight, STATUS[r.status] || r.status, `${sources[r.sourceIndex]?.title || '—'} · ${r.location || ''}${r.quote ? ' — «' + r.quote + '»' : ''}`, r.companyEvidence || (r.support ? `${r.support.name}: ${r.support.instructions}` : r.reason || '')]),
      [11, 22, 6, 6, 9, 24, 22]));
  }
  if ((report.favorable || []).length) { children.push(h('Puntos a favor')); report.favorable.forEach((x) => children.push(p('• ' + x))); }
  if ((report.gaps || []).length) { children.push(h('Brechas')); report.gaps.forEach((x) => children.push(p('• ' + x))); }
  if (sources.length) {
    children.push(h('Documentos'));
    children.push(table(['Documento', 'Tipo', 'Estado', 'Detalle'], sources.map((s) => [s.title, DOC_TYPE_LABELS[s.doc_type] || s.doc_type || '', SRC_STATUS[s.status] || s.status, s.detail || (s.kind === 'soporte' ? 'Soporte aportado por la empresa' : '')]), [38, 18, 18, 26]));
  }
  if ((report.preparation || []).length) {
    children.push(h('Preparación de la oferta'));
    children.push(table(['Elemento', 'Tipo', 'Obligatorio', 'Instrucciones', 'Fuente'], report.preparation.map((x) => [x.name, { format: 'Formato', support: 'Soporte', online: 'En SECOP II' }[x.kind] || x.kind, x.required ? 'Sí' : 'No', x.instructions, x.source || '']), [24, 10, 10, 38, 18]));
  }
  children.push(h('Siguientes pasos'));
  ['Confirma en SECOP II la fase vigente, el cronograma, el cuestionario y las adendas.', 'Aporta en Radar los soportes pendientes y solicita un nuevo análisis.', 'Revisa precio, firmas, facultades y vigencias de los documentos antes de presentar.', 'Presenta la oferta con tu cuenta de proveedor en SECOP II y conserva el comprobante.'].forEach((x, i) => children.push(p(`${i + 1}. ${x}`)));

  const doc = new Document({ creator: 'Radar SECOP', title: 'Informe de viabilidad · ' + (row.referencia_del_proceso || caseRow.process_id), styles: { default: { document: { run: { font: 'Calibri', size: 21 } } } }, sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } }, children }] });
  return Packer.toBlob(doc);
}
