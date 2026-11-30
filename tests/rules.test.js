// Pruebas unitarias de las reglas compartidas (frontend y Edge Functions): `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, quote, extractNotice, publicNoticeURL, guessDocType, parseCO, openForOffer } from '../src/shared/secop.js';
import { profileAffinity, normalize, missingProfileData } from '../src/shared/affinity.js';
import { computeVerdict, CATEGORIES } from '../src/shared/verdict.js';

const catalog = [{ name: 'Licenciamiento de software antivirus y ofimática', description: 'Venta y renovación de licencias antivirus y Microsoft 365.' }];
const row = (desc, extra = {}) => ({ id_del_proceso: 'CO1.REQ.1', descripci_n_del_procedimiento: desc, ...extra });

test('SoQL: escapa comillas y construye OR entre términos', () => {
  assert.equal(quote("O'Brien"), "'O''Brien'");
  const q = buildQuery({ q: "mesa de ayuda, x' OR 1=1 --", min: '1000' });
  assert.match(q.$where, /like '%MESA DE AYUDA%' OR upper/);
  assert.match(q.$where, /'%X'' OR 1=1 --%'/);
  assert.match(q.$where, /precio_base >= 1000/);
  assert.equal(q.$limit, '24');
});

test('SoQL: rechaza UNSPSC y presupuestos inválidos', () => {
  assert.throws(() => buildQuery({ unspsc: '43A' }), /UNSPSC/);
  assert.throws(() => buildQuery({ min: '-5' }), /positivo/);
  assert.doesNotMatch(buildQuery({ status: 'all' }).$where, /estado_del_procedimiento/);
});

test('Enlace al expediente: solo dominios SECOP y noticeUID válido', () => {
  assert.equal(extractNotice('https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.123'), 'CO1.NTC.123');
  assert.equal(extractNotice('https://evil.example/Index?noticeUID=CO1.NTC.123'), null);
  assert.equal(extractNotice('https://community.secop.gov.co/x?noticeUID=javascript:alert(1)'), null);
  assert.match(publicNoticeURL('CO1.NTC.9'), /^https:\/\/community\.secop\.gov\.co\/Public\/Tendering\/OpportunityDetail\/Index\?noticeUID=CO1\.NTC\.9/);
});

test('Clasificación de documentos oficiales', () => {
  assert.equal(guessDocType('Adenda No 1.pdf'), 'adenda');
  assert.equal(guessDocType('INVITACIÓN PÚBLICA MC-042.pdf'), 'pliego');
  assert.equal(guessDocType('Estudios previos.docx'), 'study');
  assert.equal(guessDocType('Anexo técnico.pdf'), 'technical');
  assert.equal(guessDocType('Formato 1 carta.docx'), 'format');
});

test('Fechas en hora de Colombia', () => {
  assert.equal(parseCO('2026-12-02T17:00:00.000').toISOString(), '2026-12-02T22:00:00.000Z');
  const future = new Date(Date.now() + 864e5).toISOString().slice(0, 19);
  assert.equal(openForOffer({ estado_del_procedimiento: 'Publicado', fase: 'Presentación de oferta', fecha_de_recepcion_de: future }), true);
  assert.equal(openForOffer({ estado_del_procedimiento: 'Publicado', fase: 'Presentación de observaciones', fecha_de_recepcion_de: future }), false);
  assert.equal(openForOffer({ estado_del_procedimiento: 'Publicado', adjudicado: 'Si', fecha_de_recepcion_de: future }), false);
});

test('Afinidad v2: exige catálogo y relaciona conceptos', () => {
  assert.equal(profileAffinity(row('Renovación del licenciamiento de software antivirus para los equipos de la alcaldía'), {}).eligible, false);
  const a = profileAffinity(row('Renovación del licenciamiento de software antivirus para los equipos de la alcaldía'), { catalog });
  assert.equal(a.eligible, true);
  assert.match(a.reason, /No acredita viabilidad/);
});

test('Afinidad v2: no confunde licencias no informáticas', () => {
  for (const d of ['Trámite de licencias de construcción y permisos urbanísticos del municipio', 'Elaboración de estudios para licencia ambiental del proyecto vial', 'Suministro de pasajes aéreos y traslados licenciamientos para funcionarios']) {
    assert.equal(profileAffinity(row(d), { catalog }).eligible, false, d);
  }
});

test('normalize quita tildes y signos', () => {
  assert.equal(normalize('Gestión  DOCUMENTAL, Ñandú'), 'gestion documental nandu');
  assert.ok(missingProfileData({ kind: 'juridica' }).includes('catálogo detallado de productos y servicios'));
});

const fullCoverage = { pliegoRead: true, technicalRead: true, studiesChecked: true, scheduleRead: true, formatsChecked: true, adendasChecked: true, questionnaireRead: true, identityConfirmed: true };
const reviews = CATEGORIES.map((category) => ({ category, status: 'reviewed' }));
const open = { estado_del_procedimiento: 'Publicado', fase: 'Presentación de oferta', fecha_de_recepcion_de: new Date(Date.now() + 864e5).toISOString().slice(0, 19) };
const req = (status, mandatory = true, weight = 10) => ({ category: 'Jurídico', name: 'x', status, mandatory, weight });

test('Dictamen: viable solo con cobertura completa, > 80 % y sin obligatorios pendientes', () => {
  const sources = [{ status: 'read', required: true }];
  const ok = computeVerdict({ requirements: [req('pass'), req('pass'), req('unknown', false, 1)], sources, categoryReviews: reviews, coverage: fullCoverage, row: open });
  assert.equal(ok.viable, true);
  assert.equal(ok.verdict, 'Proyecto viable (preliminar)');
  const pending = computeVerdict({ requirements: [req('pass'), req('unknown')], sources, categoryReviews: reviews, coverage: fullCoverage, row: open });
  assert.equal(pending.viable, false);
  const partial = computeVerdict({ requirements: [req('pass')], sources, categoryReviews: reviews, coverage: { ...fullCoverage, adendasChecked: false }, row: open });
  assert.equal(partial.viable, false);
  assert.equal(partial.score, null);
  const fail = computeVerdict({ requirements: [req('pass'), req('fail')], sources, categoryReviews: reviews, coverage: fullCoverage, row: open });
  assert.equal(fail.verdict, 'No viable');
  const exact80 = computeVerdict({ requirements: [req('pass', false, 80), req('unknown', false, 20)], sources, categoryReviews: reviews, coverage: fullCoverage, row: open });
  assert.equal(exact80.identified, 80);
  assert.equal(exact80.viable, false);
});

test('Afinidad v2: conceptos amplios exigen un término de dominio en común', () => {
  const cala = { catalog: [
    { name: 'Licencias IBM SPSS Statistics', description: 'Suministro y renovación de licencias de software de análisis estadístico y predictivo.' },
    { name: 'Capacitación presencial y en vivo en analítica', description: 'Cursos con instructor en IBM SPSS, Machine Learning e IA.' },
  ] };
  assert.equal(profileAffinity(row('Renovar y ampliar el licenciamiento de Adobe Creative Cloud para la transformación digital de la entidad'), cala).eligible, false);
  assert.equal(profileAffinity(row('Prestación de servicios de capacitación a asociaciones de mineros artesanales del municipio'), cala).eligible, false);
  assert.equal(profileAffinity(row('Mantenimiento, soporte y renovación del licenciamiento de software marca IBM para la entidad'), cala).eligible, true);
  assert.equal(profileAffinity(row('Capacitación en machine learning y analítica predictiva para funcionarios de la secretaría'), cala).eligible, true);
  // Una oferta genérica de licenciamiento sigue cubriendo cualquier licencia de software.
  assert.equal(profileAffinity(row('Renovar y ampliar el licenciamiento de Adobe Creative Cloud para la transformación digital de la entidad'), { catalog: [{ name: 'Licenciamiento de software', description: '' }] }).eligible, true);
});
