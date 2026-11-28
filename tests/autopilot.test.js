// Pruebas de la estimación de viabilidad y del estado visible de los casos: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateViability, modalityClass, levelOf } from '../src/shared/estimate.js';
import { caseState } from '../src/shared/casestate.js';

const inDays = (d) => new Date(Date.now() + d * 864e5 - 5 * 36e5).toISOString().slice(0, 19);
const row = (extra = {}) => ({ id_del_proceso: 'CO1.REQ.9', descripci_n_del_procedimiento: 'Renovación del licenciamiento de software antivirus para los equipos de cómputo de la alcaldía municipal', modalidad_de_contratacion: 'Mínima cuantía', fecha_de_recepcion_de: inDays(10), estado_del_procedimiento: 'Publicado', ...extra });
const catalog = [{ name: 'Licenciamiento de software antivirus y ofimática', description: 'Venta y renovación de licencias antivirus y Microsoft 365.', experience: 'Alcaldía de Soacha 2024' }];
const full = { kind: 'juridica', name: 'Datos SAS', tax_id: '900123456-7', legal_rep: 'Ana Pérez', legal_info: 'Certificado de existencia y representación legal de la Cámara de Comercio de Bogotá', has_rup: true, experience_evidence: 'Contrato 045 de 2024 con Alcaldía de Soacha, licencias antivirus, $80.000.000', experience: 'Desde 2018 vendemos licencias a entidades públicas y privadas.', financial_info: 'Índice de liquidez 2,1; endeudamiento 40 %', catalog };

test('Modalidades de SECOP II se clasifican', () => {
  assert.equal(modalityClass('Mínima cuantía'), 'minima');
  assert.equal(modalityClass('Selección Abreviada de Menor Cuantía'), 'abreviada');
  assert.equal(modalityClass('Selección abreviada subasta inversa'), 'subasta');
  assert.equal(modalityClass('Licitación pública Obra Publica'), 'licitacion');
  assert.equal(modalityClass('Concurso de méritos abierto'), 'concurso');
  assert.equal(modalityClass('Contratación régimen especial (con ofertas)'), 'especial');
  assert.equal(modalityClass('Solicitud de información a los Proveedores'), 'rfi');
});

test('Perfil completo y afín en mínima cuantía: viabilidad alta', () => {
  const e = estimateViability(row(), full);
  assert.ok(e.score >= 80, e.score);
  assert.equal(e.level, 'alta');
  assert.equal(e.blockers.length, 0);
  assert.ok(e.likely_requirements.some((r) => r.have === 'draft'));
});

test('Sin RUP en selección abreviada: bloqueo y tope de 45 %', () => {
  const e = estimateViability(row({ modalidad_de_contratacion: 'Selección Abreviada de Menor Cuantía' }), { ...full, has_rup: false });
  assert.ok(e.score <= 45, e.score);
  assert.match(e.blockers.join(' '), /RUP/);
  assert.equal(e.likely_requirements.find((r) => /RUP/.test(r.name)).have, 'no');
});

test('Objeto sin relación con el catálogo: máximo 35 %', () => {
  const e = estimateViability(row({ descripci_n_del_procedimiento: 'Construcción de placa huella en la vereda El Carmen del municipio' }), full);
  assert.ok(e.score <= 35, e.score);
});

test('Solicitud de información y plazos vencidos no son ofertables', () => {
  assert.ok(estimateViability(row({ modalidad_de_contratacion: 'Solicitud de información a los Proveedores' }), full).score <= 10);
  assert.ok(estimateViability(row({ fecha_de_recepcion_de: inDays(-1) }), full).score <= 10);
});

test('Perfil vacío baja la estimación y explica lo que falta', () => {
  const e = estimateViability(row(), { catalog });
  assert.ok(e.score < 80, e.score);
  assert.match(e.recommendation, /falta|Te falta|completa/i);
});

test('Niveles de color', () => {
  assert.equal(levelOf(85)[3], 'ok'); assert.equal(levelOf(65)[3], 'warn'); assert.equal(levelOf(45)[3], 'orange'); assert.equal(levelOf(10)[3], 'bad');
});

test('Estado visible del caso por prioridad', () => {
  assert.equal(caseState({ status: 'discarded', offer_status: 'none' }).label, 'Descartado');
  assert.equal(caseState({ status: 'ready', offer_status: 'pending_approval', verdict: 'Proyecto viable (preliminar)', viable: true }).key, 'approval');
  assert.equal(caseState({ status: 'ready', offer_status: 'approved' }).key, 'approved');
  assert.equal(caseState({ status: 'ready', offer_status: 'submitted' }).label, 'Oferta presentada');
  assert.equal(caseState({ status: 'ready', offer_status: 'none', verdict: 'Requiere validación', identified: 62 }).label, 'Por verificar · 62 %');
  assert.equal(caseState({ status: 'ready', offer_status: 'none', verdict: 'No viable', identified: 20 }).cls, 'bad');
  const est = caseState({ status: 'awaiting_documents', offer_status: 'none', score: 72 });
  assert.equal(est.label, 'Estimado 72 %'); assert.equal(est.cls, 'warn');
  assert.equal(caseState({ status: 'queued', offer_status: 'none', score: 72 }).key, 'working');
  assert.equal(caseState({ status: 'awaiting_documents', offer_status: 'none' }).key, 'docs');
  assert.equal(caseState(null), null);
});
