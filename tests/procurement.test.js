import test from 'node:test';
import assert from 'node:assert/strict';
import { procStatus, buildAward, docRole, keyTerms, sameNit, flowFor, flowStep } from '../src/shared/procurement.js';
import { journey } from '../src/shared/journey.js';
import { caseState } from '../src/shared/casestate.js';

// Proceso real: SED · soporte IBM SPSS Statistics (contratación directa, contrato firmado con INFORMESE SAS).
const SED = {
  id_del_proceso: 'CO1.REQ.11256341', id_del_portafolio: 'CO1.BDOS.11067280', entidad: 'SECRETARIA DE EDUCACION DEL DISTRITO', nit_entidad: '8999990619',
  nombre_del_procedimiento: 'Contratar el plan anual de Soporte y Mantenimiento Estándar para las licencias IBM SPSS STATISTICS que soportan la información estadística de la Secretaría de Educación del Distrito - SED.',
  fase: 'Presentación de oferta', estado_del_procedimiento: 'Seleccionado', modalidad_de_contratacion: 'Contratación directa', adjudicado: 'No',
  nombre_del_proveedor: 'No Definido', precio_base: '62980949', justificaci_n_modalidad_de: 'No existe pluralidad de oferentes en el mercado',
};
const CONTRACT = [{ id: 'CO1.PCCNTR.10105504', provider: 'INFORMESE SAS', doc: '800177588', value: 62980949, state: 'En ejecución', signed: '2026-10-29T14:25:23.662' }];

test('adjudicado a otro proveedor: no recibe ofertas y muestra al contratista', () => {
  const ps = procStatus(SED, buildAward(SED, CONTRACT), { name: 'CALA Analytics', tax_id: '901234567' });
  assert.equal(ps.key, 'awarded');
  assert.equal(ps.canBid, false);
  assert.match(ps.label, /INFORMESE SAS/);
  assert.equal(ps.value, 62980949);
});

test('ganado por una empresa del grupo (NIT con o sin dígito de verificación)', () => {
  const ps = procStatus(SED, buildAward(SED, CONTRACT), { name: 'CALA Analytics', related_companies: 'INFORMESE SAS · NIT 800.177.588-1' });
  assert.equal(ps.key, 'won');
  const j = journey({ status: 'awaiting_documents', offer_status: 'none', proc: ps });
  assert.equal(j.state, 'done');
  assert.equal(caseState({ status: 'awaiting_documents', offer_status: 'none', proc: ps }).key, 'won');
  assert.ok(sameNit('8001775881', '800177588'));
  assert.ok(!sameNit('800177588', '900177588'));
});

test('seleccionado sin contrato publicado y contratación directa sin adjudicar', () => {
  assert.equal(procStatus(SED, null, {}).key, 'selected');
  const open = { ...SED, estado_del_procedimiento: 'Publicado' };
  const ps = procStatus(open, null, {});
  assert.equal(ps.key, 'direct');
  assert.equal(ps.canBid, false);
  const j = journey({ status: 'awaiting_documents', offer_status: 'none', score: 75 }, ps);
  assert.equal(j.state, 'closed');
  assert.match(j.next, /solo puede ofertar el proveedor que la entidad invita/);
  assert.equal(caseState({ status: 'awaiting_documents', offer_status: 'none', score: 75, proc: ps }).key, 'closedproc');
});

test('estados abiertos: oferta, observaciones, manifestación, evaluación y cierre vencido', () => {
  const base = { modalidad_de_contratacion: 'Selección Abreviada de Menor Cuantía', estado_del_procedimiento: 'Publicado', fase: 'Presentación de oferta', fecha_de_recepcion_de: '2099-01-01T10:00:00' };
  assert.equal(procStatus(base, null, {}).key, 'open');
  assert.equal(procStatus({ ...base, fase: 'Presentación de observaciones' }, null, {}).key, 'pre');
  const mi = procStatus({ ...base, fase: 'Manifestación de interés (Menor Cuantía)' }, null, {});
  assert.equal(mi.key, 'interest');
  assert.equal(mi.flow.steps[flowStep(mi)].label, 'Manifestación de interés');
  assert.equal(procStatus({ ...base, estado_del_procedimiento: 'Evaluación' }, null, {}).key, 'evaluation');
  assert.equal(procStatus({ ...base, fecha_de_recepcion_de: '2020-01-01T10:00:00' }, null, {}).key, 'closing');
  assert.equal(procStatus({ ...base, estado_del_procedimiento: 'Cancelado' }, null, {}).key, 'cancelled');
  assert.equal(journey({ status: 'awaiting_documents', offer_status: 'none' }, procStatus(base, null, {})).stage, 2);
});

test('flujo por modalidad: mínima cuantía gana el menor precio; concurso no compite por precio', () => {
  assert.match(flowFor('Mínima cuantía').winner, /menor precio/);
  assert.match(flowFor('Concurso de méritos abierto').winner, /no es factor/);
  assert.equal(flowFor('Contratación directa').open, false);
});

test('documentos del expediente: qué es cada uno y si sirve para ofertar', () => {
  const r = (n, contract = null) => docRole(n, { contract });
  assert.equal(r('DOCUMENTOS PREVIOS.pdf').role, 'study');
  assert.equal(r('DOCUMENTOS PREVIOS.pdf').need, 'yes');
  assert.equal(r('consultas definitivo.pdf').role, 'market');
  assert.equal(r('PROPUESTA.pdf').role, 'offer');
  assert.equal(r('IDONEIDAD.pdf').role, 'justification');
  assert.equal(r('CDP_977_IBM_SPSS_$62.980.949.pdf').role, 'budget');
  assert.equal(r('CRP_6367_Cto_10105504_IBM_SPSS_29-10-2026 (1).pdf').role, 'budget');
  assert.equal(r('CO1_PCCNTR_10105504_Firmado.pdf').role, 'contract');
  assert.equal(r('CPS ACTUALIZADO (1).pdf').role, 'contract');
  for (const n of ['Acta inicio INFORMESEfirmada.pdf', 'Alcance Acta inicio INFORMESEf.pdf', 'APROBACION POLIZAS_CTO. 10105504-2026_INFORMESE SAS_INICIAL (1).pdf', '1.2 ACTA APROBACION DE ENTREGABLES PAGO No.01.pdf', 'CO1_PCCNTR_10105504_En ejecución.pdf', 'I-2026-153876_INFORMESE SAS_Memorando__Apoyo a la Supervision_CONT10105504.pdf']) assert.equal(r(n).need, 'no', n);
  assert.equal(r('Proyecto de Pliego de Condiciones.pdf').role, 'pliego');
  assert.equal(r('ANEXO 1 ESPECIFICACIONES TÉCNICAS.pdf').role, 'technical');
  assert.equal(r('FORMATOS.zip').role, 'format');
  assert.equal(r('Adenda No. 2.pdf').role, 'adenda');
  assert.equal(r('Informe de evaluación.pdf').role, 'evaluation');
  assert.equal(r('Acta de cierre.pdf').role, 'evaluation');
  assert.equal(r('OK EP Analítica 2026.pdf').role, 'study');
  assert.equal(r('SDP N°283 ANALITICA DE DATOS.pdf').role, 'budget');
  assert.equal(r('AEROPUERTO MATECAÑA COT8218-2026.pdf').role, 'market');
  assert.equal(r('RUP LA COMPUTIENDA.pdf').role, 'market');
  assert.equal(r('ANALISIS DEL SECTOR ANALITICA DE DATOS 2026 AIM.pdf').role, 'market');
  assert.equal(r('MATRIZ DE RIESGO SAMC ANALITICA 2026.pdf').role, 'risk');
  assert.equal(r('S2 FORMATOS A-SAMC-108-2026 ANALITICA DE DATOS.xlsx').role, 'format');
  assert.equal(r('DOCUMENTOS PREVIOS.pdf', 'CO1.PCCNTR.1').need, 'ref');
});

test('términos distintivos del objeto para buscar antecedentes', () => {
  assert.deepEqual(keyTerms(SED), ['ibm', 'spss']);
  const dian = { entidad: 'DIRECCION DE IMPUESTOS Y ADUANAS NACIONALES', nombre_del_procedimiento: 'MANTENIMIENTO, SOPORTE Y RENOVACIÓN DE LA PLATAFORMA DE INFRAESTRUCTURA COMPUTACIONAL Y EL LICENCIAMIENTO DE SOFTWARE MARCA IBM PARA LA UAE-DIAN' };
  assert.deepEqual(keyTerms(dian), ['ibm']);
  const cala = { catalog: [{ name: 'Licencias IBM SPSS Statistics', description: 'Venta y soporte de IBM SPSS Modeler y Statistics' }] };
  assert.deepEqual(keyTerms(SED, cala), ['ibm', 'spss']);
  assert.ok(keyTerms({ nombre_del_procedimiento: 'Renovación del licenciamiento de Microsoft Office 365', entidad: 'ALCALDIA DE CALI' }).includes('microsoft'));
});

test('ofertas de tu empresa: en evaluación, no ganada y ganada', () => {
  const prof = { name: 'CALA Analytics', related_companies: 'INFORMESE SAS · 800177588' };
  const offer = [{ portfolio: 'CO1.BDOS.1', date: '2026-07-24T10:00:00', value: 13292834, nit: '800177588', name: 'INFORMESE SAS' }];
  const base = { modalidad_de_contratacion: 'Mínima cuantía', estado_del_procedimiento: 'Evaluación', fase: 'Presentación de oferta' };
  const ev = procStatus(base, buildAward(base, [], null, offer), prof);
  assert.equal(ev.key, 'offered');
  assert.match(ev.detail, /presentó oferta/);
  assert.equal(journey({ status: 'awaiting_documents', offer_status: 'none' }, ev).state, 'waiting');
  assert.equal(caseState({ status: 'awaiting_documents', offer_status: 'none', proc: ev }).key, 'submitted');
  const lost = procStatus({ ...base, estado_del_procedimiento: 'Seleccionado' }, buildAward(base, [{ provider: 'OTRA SAS', doc: '900111222', value: 12000000 }], null, offer), prof);
  assert.equal(lost.key, 'lost');
  assert.match(lost.label, /OTRA SAS/);
  const won = procStatus({ ...base, estado_del_procedimiento: 'Seleccionado' }, buildAward(base, [{ provider: 'INFORMESE SAS', doc: '800177588', value: 13292834 }], null, offer), prof);
  assert.equal(won.key, 'won');
});
