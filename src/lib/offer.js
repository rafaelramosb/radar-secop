// Borradores de la oferta (.docx) diligenciados con el perfil y el proceso, y kit de presentación en SECOP II.
// Son formatos base: si el pliego trae formatos propios, prevalecen los de la entidad.
import { AlignmentType, BorderStyle, Document, HeadingLevel, Packer, PageBreak, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { fmtDateTime, money } from './ui.js';

const BLANK = '[____________]';
const v = (x, alt = BLANK) => (String(x ?? '').trim() ? String(x).trim() : alt);
const today = () => new Date().toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota' });

const run = (text, o = {}) => new TextRun({ text: String(text ?? ''), size: 21, font: 'Calibri', ...o });
const p = (text, o = {}) => new Paragraph({ spacing: { after: 140, line: 300 }, alignment: o.align || AlignmentType.JUSTIFIED, children: Array.isArray(text) ? text : [run(text, o.run)] });
const h = (text) => new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 120, after: 200 }, alignment: AlignmentType.CENTER, children: [run(text, { bold: true, size: 26, color: '14389F' })] });
const h2 = (text) => new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 120 }, children: [run(text, { bold: true, color: '14389F' })] });
const brk = () => new Paragraph({ children: [new PageBreak()] });
const border = { style: BorderStyle.SINGLE, size: 4, color: 'BFC7D9' };
const cell = (text, o = {}) => new TableCell({
  width: o.width ? { size: o.width, type: WidthType.PERCENTAGE } : undefined,
  shading: o.head ? { type: ShadingType.CLEAR, color: 'auto', fill: 'E3E9FB' } : undefined,
  margins: { top: 60, bottom: 60, left: 90, right: 90 },
  children: [new Paragraph({ children: [run(text, { size: 18, bold: !!o.head })] })],
});
const table = (headers, rows, widths) => new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
  rows: [new TableRow({ tableHeader: true, children: headers.map((x, i) => cell(x, { head: true, width: widths?.[i] })) }), ...rows.map((r) => new TableRow({ children: r.map((x, i) => cell(x, { width: widths?.[i] })) }))],
});
const signature = (profile) => [
  p(' '), p('______________________________________', { align: AlignmentType.LEFT }),
  p(`Firma: ${profile.kind === 'natural' ? v(profile.name) : v(profile.legal_rep)}`, { align: AlignmentType.LEFT }),
  p(`${profile.kind === 'natural' ? 'Proponente' : 'Representante legal de ' + v(profile.name)} · ${profile.kind === 'natural' ? 'C.C.' : 'NIT'} ${v(profile.tax_id)}`, { align: AlignmentType.LEFT }),
];

const ref = (row, caseRow) => row.referencia_del_proceso || caseRow.process_id;
const object = (row) => String(row.descripci_n_del_procedimiento || row.nombre_del_procedimiento || '').trim();

/** Pasos para presentar la oferta con la cuenta del proponente en SECOP II. */
export function kitSteps({ caseRow, report, link }) {
  const row = caseRow.snapshot || {};
  const reqs = (report?.requirements || []).filter((r) => r.status !== 'not_applicable');
  const prep = report?.preparation || [];
  return [
    { title: 'Ingresa a SECOP II con tu cuenta de proveedor', detail: 'https://community.secop.gov.co · Radar no usa ni guarda tus credenciales.' },
    { title: `Abre el proceso ${ref(row, caseRow)}`, detail: link?.url ? `Enlace directo: ${link.url}` : `Búscalo por referencia en «Buscar procesos» (${row.entidad || ''}).` },
    { title: 'Confirma fase, cronograma y adendas', detail: `Cierre registrado: ${fmtDateTime(row.fecha_de_recepcion_de)} · verifica la hora exacta y que no haya adendas posteriores a tu análisis.` },
    { title: 'Crea la oferta y diligencia el cuestionario', detail: 'En «Mis procesos» pulsa «Presentar oferta». Responde cada pregunta del cuestionario con el documento correspondiente.' },
    { title: 'Adjunta los documentos en el orden del pliego', detail: [
      'Carta de presentación firmada (borrador 1 de este paquete).',
      'Compromiso anticorrupción, certificación de aportes y declaración de inhabilidades (borradores 2 a 4).',
      'Soportes jurídicos: RUT, cédula, certificado de existencia, RUP y antecedentes según aplique.',
      'Experiencia: certificaciones o actas de los contratos relacionados en el formato 5.',
      'Indicadores financieros (RUP o estados financieros) si el pliego los exige.',
      ...prep.filter((x) => x.kind !== 'online').map((x) => `${x.name}${x.required ? ' (obligatorio)' : ''}.`),
    ].join(' · ') },
    { title: 'Registra la propuesta económica', detail: `Usa el borrador 6 y, si SECOP lo pide, diligencia la lista de precios en línea. Presupuesto oficial de referencia: ${money(row.precio_base)}.` },
    { title: 'Constituye la garantía de seriedad si el pliego la exige', detail: 'Por el porcentaje y la vigencia que indique la entidad; adjúntala con la oferta.' },
    { title: 'Revisa pendientes del análisis', detail: reqs.filter((r) => r.status === 'unknown').length ? `${reqs.filter((r) => r.status === 'unknown').length} requisitos siguen pendientes de soporte en Radar: ${reqs.filter((r) => r.status === 'unknown').slice(0, 6).map((r) => r.name).join('; ')}.` : 'Sin requisitos pendientes en el último dictamen.' },
    { title: 'Firma y envía antes del cierre', detail: 'SECOP II exige la firma del proponente o su representante. Descarga el comprobante de envío.' },
    { title: 'Regístrala como presentada en Radar', detail: 'Escribe el número o la referencia del comprobante para cerrar el ciclo y hacer seguimiento a la evaluación.' },
  ];
}

export async function buildOfferDocx({ caseRow, report, profile = {}, link = null }) {
  const row = caseRow.snapshot || {};
  const pr = profile || {};
  const who = pr.kind === 'natural' ? `${v(pr.name)}, identificado(a) con cédula de ciudadanía No. ${v(pr.tax_id)}` : `${v(pr.legal_rep)}, en calidad de representante legal de ${v(pr.name)}, NIT ${v(pr.tax_id)}`;
  const entity = v(row.entidad, 'la Entidad');
  const reqs = (report?.requirements || []).filter((r) => r.status !== 'not_applicable');
  const STATUS = { pass: 'Cumple', fail: 'No cumple', unknown: 'Pendiente de soporte' };
  const children = [];

  // 0. Portada y control
  children.push(
    new Paragraph({ spacing: { after: 60 }, children: [run('RADAR SECOP · PAQUETE DE OFERTA · BORRADORES PARA APROBACIÓN', { bold: true, size: 18, color: '566179' })] }),
    new Paragraph({ heading: HeadingLevel.TITLE, spacing: { after: 160 }, children: [run(object(row).slice(0, 260) || caseRow.process_id, { bold: true, size: 30 })] }),
    table(['Campo', 'Valor'], [
      ['Entidad', entity], ['Referencia', ref(row, caseRow)], ['ID SECOP II', caseRow.process_id], ['Modalidad', v(row.modalidad_de_contratacion, '—')],
      ['Presupuesto oficial', money(row.precio_base)], ['Cierre registrado', fmtDateTime(row.fecha_de_recepcion_de)],
      ['Proponente', v(pr.name)], ['Dictamen de Radar', report ? `${report.verdict} · ${report.identified_score ?? '—'} % acreditado` : 'Sin dictamen'],
      ['Estado de la oferta', { pending_approval: 'Pendiente de aprobación', approved: `Aprobada por ${caseRow.offer_approved_by || ''} el ${fmtDateTime(caseRow.offer_approved_at)}`, submitted: 'Presentada' }[caseRow.offer_status] || 'Borrador'],
      ['Generado', fmtDateTime(new Date())],
    ], [30, 70]),
    p(' '),
    p('Estos documentos se diligenciaron automáticamente con los datos de tu perfil y del proceso. Antes de aprobarlos revisa cada valor marcado con ' + BLANK + ', ajusta la redacción a los formatos que exija el pliego (si la entidad publicó formatos propios, úsalos) y verifica vigencias, firmas y facultades del firmante. La oferta solo se presenta con tu cuenta de proveedor en SECOP II.', { run: { italics: true, color: '566179', size: 19 } }),
    h2('Contenido'),
    ...['1. Carta de presentación de la oferta', '2. Compromiso anticorrupción', '3. Certificación de pago de aportes a seguridad social y parafiscales', '4. Declaración de inhabilidades, incompatibilidades y conflicto de intereses', '5. Formato de experiencia', '6. Propuesta económica', '7. Lista de verificación de requisitos', '8. Kit de presentación en SECOP II'].map((x) => p(x, { align: AlignmentType.LEFT })),
  );

  // 1. Carta de presentación
  children.push(brk(), h('1. CARTA DE PRESENTACIÓN DE LA OFERTA'),
    p(`${v(pr.city, '[Ciudad]')}, ${today()}`, { align: AlignmentType.LEFT }),
    p('Señores', { align: AlignmentType.LEFT }), p(entity, { align: AlignmentType.LEFT, run: { bold: true } }),
    p(`Referencia: Proceso ${ref(row, caseRow)} — ${object(row).slice(0, 600)}`, { align: AlignmentType.LEFT, run: { bold: true } }),
    p(`${who}, presento oferta para el proceso de la referencia y, en caso de resultar adjudicatario, me obligo a suscribir el contrato y a ejecutarlo en los términos del pliego de condiciones o invitación, sus anexos y adendas.`),
    p('Declaro bajo la gravedad del juramento que:'),
    ...[
      'Conozco y acepto el pliego de condiciones o la invitación, sus anexos, adendas y respuestas a observaciones, y la oferta cumple las especificaciones técnicas exigidas.',
      'La información y los documentos de la oferta son veraces, y autorizo a la Entidad a verificarlos.',
      'No me encuentro incurso(a), ni la persona que represento, en causales de inhabilidad, incompatibilidad o conflicto de intereses previstas en la Constitución y la ley.',
      `La oferta tiene una vigencia de ${BLANK} días calendario contados a partir de la fecha de cierre, o la que exija el pliego.`,
      `El valor total de la oferta es ${BLANK} (incluido IVA y demás impuestos, tasas y contribuciones a que haya lugar), según la propuesta económica adjunta.`,
      `El plazo de ejecución ofrecido es ${v(row.duracion && row.duracion !== '0' ? row.duracion + ' ' + (row.unidad_de_duracion || '') : '', BLANK)}, o el que establezca el pliego.`,
      'Me comprometo a constituir las garantías exigidas y a cumplir las obligaciones de seguridad social y parafiscales durante la ejecución.',
    ].map((x, i) => p(`${i + 1}. ${x}`)),
    p('Datos de contacto para notificaciones:', { run: { bold: true } }),
    table(['Dato', 'Valor'], [['Proponente', v(pr.name)], ['NIT / C.C.', v(pr.tax_id)], ['Representante legal', pr.kind === 'natural' ? 'No aplica' : v(pr.legal_rep)], ['Dirección', v(pr.address)], ['Ciudad', v(pr.city)], ['Teléfono', v(pr.phone)], ['Correo electrónico', v(pr.contact_email)]], [35, 65]),
    ...signature(pr),
  );

  // 2. Compromiso anticorrupción
  children.push(brk(), h('2. COMPROMISO ANTICORRUPCIÓN'),
    p(`${who}, en el marco del proceso ${ref(row, caseRow)} de ${entity}, manifiesto que:`),
    ...[
      'Apoyo la acción del Estado colombiano y de la Entidad para fortalecer la transparencia y la rendición de cuentas en la contratación pública.',
      'No ofreceré ni daré sobornos ni ninguna otra forma de halago, retribución o prebenda a servidores públicos o asesores de la Entidad, directa o indirectamente.',
      'No celebraré acuerdos ni realizaré conductas que tengan por objeto o efecto la colusión en el proceso, ni prácticas restrictivas de la competencia.',
      'Revelaré de manera clara y completa los pagos que haya hecho o deba hacer a asesores o intermediarios relacionados con la oferta.',
      'Conozco las consecuencias derivadas del incumplimiento de este compromiso, incluido el rechazo de la oferta o la terminación del contrato.',
    ].map((x, i) => p(`${i + 1}. ${x}`)),
    p(`Para constancia se firma en ${v(pr.city, '[Ciudad]')}, ${today()}.`),
    ...signature(pr),
  );

  // 3. Aportes
  children.push(brk(), h('3. CERTIFICACIÓN DE PAGO DE APORTES A SEGURIDAD SOCIAL Y PARAFISCALES'),
    p('(Artículo 50 de la Ley 789 de 2002 y artículo 9 de la Ley 828 de 2003)', { align: AlignmentType.CENTER, run: { italics: true } }),
    p(pr.kind === 'natural'
      ? `${who}, certifico que me encuentro al día en el pago de mis aportes al Sistema de Seguridad Social Integral (salud, pensión y riesgos laborales) como trabajador(a) independiente, y, de tener trabajadores a cargo, en los aportes parafiscales correspondientes, durante los últimos seis (6) meses anteriores a la fecha de cierre del proceso ${ref(row, caseRow)}.`
      : `${who}, certifico que la sociedad ha realizado el pago de los aportes de sus empleados a los sistemas de salud, pensiones, riesgos laborales y de los aportes parafiscales (Cajas de Compensación Familiar, ICBF y SENA, cuando aplique) durante los últimos seis (6) meses anteriores a la fecha de cierre del proceso ${ref(row, caseRow)}.`),
    p('Esta certificación la firma el revisor fiscal cuando la sociedad está obligada a tenerlo; en caso contrario, el representante legal. Adjuntar copia de la tarjeta profesional y del certificado de antecedentes de la Junta Central de Contadores del revisor fiscal, si aplica.', { run: { italics: true, color: '566179', size: 19 } }),
    ...signature(pr),
  );

  // 4. Inhabilidades
  children.push(brk(), h('4. DECLARACIÓN DE INHABILIDADES, INCOMPATIBILIDADES Y CONFLICTO DE INTERESES'),
    p(`${who}, declaro bajo la gravedad del juramento, que se entiende prestado con la firma de este documento, que ni yo ni la persona que represento, ni sus socios o miembros de órganos de administración, nos encontramos incursos en las causales de inhabilidad e incompatibilidad previstas en el artículo 8 de la Ley 80 de 1993, la Ley 1150 de 2007, la Ley 1474 de 2011 y demás normas aplicables, ni en situación de conflicto de intereses para participar en el proceso ${ref(row, caseRow)} y celebrar el contrato correspondiente.`),
    p('Declaro además que no figuro en el boletín de responsables fiscales de la Contraloría General de la República, que no tengo sanciones disciplinarias vigentes que impidan contratar con el Estado y que no tengo medidas correctivas pendientes de pago según el Registro Nacional de Medidas Correctivas.'),
    p('En caso de sobrevenir alguna inhabilidad o incompatibilidad, informaré de inmediato a la Entidad.'),
    ...signature(pr),
  );

  // 5. Experiencia
  const lines = String(pr.experience_evidence || '').split(/\n+|;\s*(?=[A-ZÁÉÍÓÚÑ])/).map((x) => x.trim()).filter((x) => x.length > 8).slice(0, 15);
  const catExp = (pr.catalog || []).filter((c) => String(c.experience || '').trim()).map((c) => `${c.name}: ${c.experience}`);
  children.push(brk(), h('5. FORMATO DE EXPERIENCIA DEL PROPONENTE'),
    p('Relacione los contratos con los que acredita la experiencia exigida. Cada contrato debe soportarse con certificación del contratante, acta de liquidación o el RUP, según lo pida el pliego.'),
    table(['No.', 'Contratante', 'Objeto', 'Valor (COP)', 'Fecha inicio – fin', 'Códigos UNSPSC', 'Soporte'],
      (lines.length ? lines : catExp.length ? catExp : ['']).map((x, i) => [String(i + 1), BLANK, x || BLANK, BLANK, BLANK, BLANK, BLANK]).concat(lines.length ? [] : [['', '', 'Registra tus contratos ejecutados en Mi perfil para diligenciar este formato automáticamente.', '', '', '', '']]),
      [5, 15, 32, 12, 14, 11, 11]),
    p(' '), ...signature(pr),
  );

  // 6. Propuesta económica
  children.push(brk(), h('6. PROPUESTA ECONÓMICA'),
    p(`Proceso ${ref(row, caseRow)} · ${entity}. Presupuesto oficial: ${money(row.precio_base)}. La oferta no puede superar el presupuesto oficial; en mínima cuantía se adjudica a la oferta de menor precio que cumpla.`),
    table(['Ítem', 'Descripción', 'Unidad', 'Cantidad', 'Valor unitario', 'IVA', 'Valor total'], [
      ['1', object(row).slice(0, 400) || BLANK, BLANK, BLANK, BLANK, BLANK, BLANK],
      ['', 'TOTAL OFERTA (incluido IVA)', '', '', '', '', BLANK],
    ], [6, 40, 9, 9, 12, 10, 14]),
    p(' '),
    p('Declaro que los valores ofertados incluyen todos los costos directos e indirectos, impuestos, tasas y contribuciones necesarios para la ejecución del contrato, y que se mantienen durante la vigencia de la oferta. Si el pliego exige un formato económico propio o la lista de precios en SECOP II, prevalece ese formato.'),
    ...signature(pr),
  );

  // 7. Lista de verificación
  children.push(brk(), h('7. LISTA DE VERIFICACIÓN DE REQUISITOS'),
    reqs.length ? table(['Categoría', 'Requisito', 'Oblig.', 'Estado', 'Evidencia o soporte'], reqs.map((r) => [r.category, r.name, r.mandatory ? 'Sí' : 'No', STATUS[r.status] || r.status, r.companyEvidence || r.support?.name || r.reason || '']), [12, 34, 7, 13, 34])
      : p('Carga el pliego en el caso para obtener la lista de requisitos citados.'),
  );
  if ((report?.preparation || []).length) {
    children.push(h2('Formatos y documentos que pide el pliego'), table(['Elemento', 'Tipo', 'Obligatorio', 'Instrucciones'], report.preparation.map((x) => [x.name, { format: 'Formato', support: 'Soporte', online: 'En SECOP II' }[x.kind] || x.kind, x.required ? 'Sí' : 'No', x.instructions]), [30, 12, 12, 46]));
  }

  // 8. Kit
  children.push(brk(), h('8. KIT DE PRESENTACIÓN EN SECOP II'),
    ...kitSteps({ caseRow, report, link }).flatMap((s, i) => [p(`${i + 1}. ${s.title}`, { align: AlignmentType.LEFT, run: { bold: true } }), p(s.detail, { align: AlignmentType.LEFT })]),
  );

  const doc = new Document({
    creator: 'Radar SECOP', title: 'Paquete de oferta · ' + ref(row, caseRow),
    styles: { default: { document: { run: { font: 'Calibri', size: 21 } } } },
    sections: [{ properties: { page: { margin: { top: 1100, bottom: 1100, left: 1200, right: 1200 } } }, children }],
  });
  return Packer.toBlob(doc);
}
