import test from 'node:test';
import assert from 'node:assert/strict';
import { heuristicDocSummary, extractAsks, compareIndicators, extractFormats, findObject, consolidateAsks } from '../src/shared/docsummary.js';

const PLIEGO = [
  { loc: 'Página 1', text: 'PROYECTO DE PLIEGO\nOBJETO:\n“ RENOVACIÓN Y ADMINISTRACIÓN GESTIONADA DEL SISTEMA DE ANALÍTICA DE DATOS CON INFRAESTRUCTURA EN LA NUBE, INCLUYENDO EL MANTENIMIENTO Y SOPORTE TÉCNICO .”\nDOCUMENTO: PROYECTO DE PLIEGO' },
  { loc: 'Página 6', text: '2.2 ESPECIFICACIONES DEL SERVICIO A CONTRATAR\n2.2.1 ALC A NCE S DEL OBJETO\n1. Garantizar la continuidad de los servicios de nube y de las licencias que sostienen la plataforma de analítica de datos durante la cobertura.\n2. Recibir y tomar el control del sistema: Comprende como mínimo:\n(a) inventario técnico levantado sobre la cuenta de nube;\n(b) inventario funcional de tableros y fuentes;\n3. Brindar soporte técnico ante incidentes. El contratista garantizará una mesa de servicio con cobertura 24/7 y respuesta en sitio en un periodo no mayor a dos (2) horas.\n4. Mantener operativos los tableros de control: hasta dos (2) usuarios con perfil de autoría y hasta ocho (8) usuarios de consulta en Power BI.' },
  { loc: 'Página 55', text: '4.2 CAPACIDAD FINANCIERA\nÍndice de liquidez Mayor o igual a 1,5. Nivel de endeudamiento Igual o menor a 0,51. Razón de cobertura de intereses Mayor o igual a 3,80.' },
  { loc: 'Página 56', text: '4.3 CAPACIDAD TÉCNICA Y DE EXPERIENCIA\nEsta experiencia se acreditará mediante la presentación de mínimo una (1) y máximo tres (3) certificaciones de contratos ejecutados de analítica de datos con tableros Power BI.\n4.1.6 CERTIFICACIÓN DE PAGO DE APORTES\nEl proponente debe presentar certificación de pago de aportes a seguridad social y parafiscales.' },
];
const PROFILE = { has_rup: true, financial_info: 'Índice de liquidez 2,1; endeudamiento 0,6; cobertura de intereses 5', experience_evidence: 'Contrato Gobernación 2025: tableros Power BI y bodega de datos en Azure', team_info: 'Arquitecto de datos y 2 ingenieros BI',
  catalog: [{ name: 'Power BI y tableros de control', description: 'Licenciamiento, diseño y soporte de dashboards Power BI' }, { name: 'Plataforma de datos en la nube', description: 'Lago de datos, integración y administración en Azure con soporte 24/7' }] };

test('objeto: lo que se contrata, en palabras de la entidad', () => {
  const o = findObject(PLIEGO);
  assert.match(o.text, /^RENOVACIÓN Y ADMINISTRACIÓN GESTIONADA/);
  assert.equal(o.loc, 'Página 1');
  assert.equal(findObject([{ loc: 'Hoja 1', text: 'Objeto | Suministro de licencias IBM SPSS Statistics para la entidad | Tipo de Contrato | Compraventa' }]).text, 'Suministro de licencias IBM SPSS Statistics para la entidad');
});

test('exigencias técnicas agrupadas por numeral con sus literales y cruzadas con el catálogo', () => {
  const s = heuristicDocSummary({ segments: PLIEGO, filename: 'pliego.pdf', kind: 'expediente' }, PROFILE);
  const items = s.asks.filter((a) => ['scope', 'tech', 'sla', 'deliverables'].includes(a.category));
  assert.ok(items.length >= 4, String(items.length));
  const recibir = items.find((a) => /Recibir y tomar el control/.test(a.text));
  assert.ok(recibir && recibir.details.length >= 2, 'literales del numeral 2');
  const soporte = items.find((a) => /soporte técnico ante incidentes/.test(a.text));
  assert.equal(soporte.category, 'sla');
  const tableros = items.find((a) => /tableros de control/.test(a.text));
  assert.equal(tableros.match.status, 'yes');
  assert.equal(tableros.match.by, 'Power BI y tableros de control');
  assert.match(s.summary, /Se contrata: RENOVACIÓN/);
  assert.ok(s.coverage.graded > 0 && s.coverage.covered > 0);
});

test('indicadores financieros: compara lo exigido con lo registrado', () => {
  const r = compareIndicators('Índice de liquidez Mayor o igual a 1,5. Nivel de endeudamiento Igual o menor a 0,51.', PROFILE.financial_info);
  assert.equal(r.status, 'no');
  assert.match(r.note, /liquidez: exigen ≥ 1,5, tienes 2,1 ✓/);
  assert.match(r.note, /endeudamiento: exigen ≤ 0,51, tienes 0,6 ✗/);
  assert.equal(compareIndicators('Índice de liquidez Mayor o igual a 1,5', ''), null);
});

test('documentos por aportar y experiencia', () => {
  const s = heuristicDocSummary({ segments: PLIEGO, filename: 'pliego.pdf', kind: 'expediente' }, PROFILE);
  assert.ok(s.asks.some((a) => a.category === 'legal' && a.match.status === 'todo'));
  assert.ok(s.asks.some((a) => a.category === 'experience' && a.match.status === 'yes'));
});

test('formatos de la oferta y consolidado del expediente', () => {
  const f = extractFormats([{ loc: 'Hoja 1', text: 'FORMATO 1 - CARTA DE PRESENTACIÓN DE LA PROPUESTA PROPONENTE Señores | FORMATO Nº 5 - EXPERIENCIA ESPECÍFICA DEL PROPONENTE PROPONENTE Señores | FORMATO Nº 6- PROPUESTA ECONOMICA PROPONENTE Ciudad y fecha' }]);
  assert.deepEqual(f.map((x) => x.title), ['CARTA DE PRESENTACIÓN DE LA PROPUESTA', 'EXPERIENCIA ESPECÍFICA DEL PROPONENTE', 'PROPUESTA ECONOMICA']);
  const a = heuristicDocSummary({ segments: PLIEGO, filename: 'pliego.pdf', kind: 'expediente' }, PROFILE);
  const b = heuristicDocSummary({ segments: [], filename: 'S2 ANEXO 7G ACREDITACION MIPYME.doc', kind: 'expediente' }, PROFILE);
  assert.equal(b.asks[0].category, 'scoring');
  const con = consolidateAsks([{ filename: 'pliego.pdf', summary: a }, { filename: 'anexo.doc', summary: b }, { filename: 'pliego copia.pdf', summary: a }], 'Objeto SECOP');
  assert.equal(con.asks.length, a.asks.length + 1);
  assert.match(con.object.text, /^RENOVACIÓN/);
});

test('extractAsks ignora reglas del portal y encabezados repetidos', () => {
  const asks = extractAsks([
    { loc: 'Página 3', text: 'PLIEGO SAMC 108\nLos usuarios deberán reportar la falla general a Colombia Compra Eficiente en un plazo máximo de tres (3) horas.' },
    { loc: 'Página 4', text: 'PLIEGO SAMC 108\nTexto.' }, { loc: 'Página 5', text: 'PLIEGO SAMC 108\nTexto.' },
  ]);
  assert.equal(asks.length, 0);
});

test('el cruce con el perfil ignora palabras funcionales', async () => {
  const { matchAsk } = await import('../src/shared/docsummary.js');
  const profile = { catalog: [{ name: 'Modelos Analíticos', description: 'Modelos de los datos con analítica del negocio' }] };
  const m = matchAsk({ category: 'tech', text: 'Marca y Modelo IBM FlashCore Module con los switches del sitio' }, profile);
  assert.notEqual(m.status, 'yes');
  assert.ok(!/\b(con|los|del)\b/.test(m.note), m.note);
});

test('anexo técnico: un rótulo de tabla se completa con su dato', () => {
  const segs = [{ loc: 'Página 20', text: '5.2.1 Marca y Modelo\nIBM Storage Networking SAN256B-8 con puertos de 32 Gbps\nCantidad cuatro (4), dos por sitio, con licencias de puertos activas' }];
  const asks = extractAsks(segs, { techDoc: true });
  assert.ok(asks.some((a) => /^Marca y Modelo: IBM Storage/.test(a.text)), JSON.stringify(asks));
});

test('una palabra suelta de la descripción de un producto no basta para un cruce parcial', async () => {
  const { matchAsk } = await import('../src/shared/docsummary.js');
  const profile = { catalog: [{ name: 'CALA AML (Prevención del lavado de dinero)', description: 'Monitoreo transaccional en modo activo para entidades financieras' }, { name: 'Licencias IBM SPSS Statistics', description: 'Licenciamiento y soporte' }] };
  assert.equal(matchAsk({ category: 'tech', text: 'Dos cuchillas de procesamiento funcionando en modo activo redundantes' }, profile).status, 'no');
  assert.equal(matchAsk({ category: 'tech', text: 'Cobertura para los productos IBM instalados' }, profile).status, 'partial');
});
