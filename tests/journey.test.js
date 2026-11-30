// Pruebas del recorrido por etapas y del resumen de documentos sin IA: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { journey, STAGES } from '../src/shared/journey.js';
import { heuristicDocSummary } from '../src/shared/docsummary.js';

test('Recorrido: cada estado dice la etapa y quién actúa', () => {
  assert.equal(STAGES.length, 7);
  let j = journey({ status: 'awaiting_documents', offer_status: 'none', score: 70, docs: 0 });
  assert.equal(STAGES[j.stage], 'Documentos'); assert.equal(j.actor, 'tú'); assert.match(j.next, /pliego/);
  j = journey({ status: 'reading', offer_status: 'none', score: 70, docs: 2 });
  assert.equal(j.actor, 'Radar'); assert.equal(j.state, 'waiting');
  j = journey({ status: 'ready', offer_status: 'none', verdict: 'Requiere validación', viable: false, pendingReqs: 3 });
  assert.equal(STAGES[j.stage], 'Dictamen'); assert.match(j.next, /3 requisitos/);
  j = journey({ status: 'ready', offer_status: 'pending_approval', verdict: 'Proyecto viable (preliminar)', viable: true });
  assert.equal(STAGES[j.stage], 'Oferta'); assert.equal(j.cta, 'Revisar y aprobar');
  j = journey({ status: 'ready', offer_status: 'approved' });
  assert.equal(STAGES[j.stage], 'Presentada'); assert.match(j.next, /SECOP II/);
  j = journey({ status: 'ready', offer_status: 'submitted' });
  assert.equal(j.state, 'done'); assert.equal(j.done, 7);
  j = journey({ status: 'discarded', offer_status: 'none', score: 40 });
  assert.equal(j.state, 'closed'); assert.equal(j.actor, '—');
  assert.equal(journey(null).cta, 'Abrir caso');
});

test('Resumen sin IA: datos clave con ubicación y ajuste al perfil', () => {
  const doc = { filename: 'pliego.pdf', doc_type: 'pliego', kind: 'expediente', segments: [
    { loc: 'Página 1', text: 'El objeto del contrato es la renovación del licenciamiento de software IBM SPSS Modeler y SPSS Statistics para la entidad. El presupuesto oficial es de $ 250.000.000 incluido IVA.' },
    { loc: 'Página 4', text: 'El proponente deberá estar inscrito en el Registro Único de Proponentes RUP. Se exige experiencia específica en dos contratos de licenciamiento IBM. Índice de liquidez mayor o igual a 1,5.' },
    { loc: 'Página 6', text: 'Se debe constituir garantía de seriedad de la oferta por el 10 % del presupuesto. El plazo de ejecución es de doce meses.' },
  ] };
  const profile = { has_rup: false, experience_evidence: 'Contrato con Compensar 2024 licencias IBM SPSS por $120.000.000', financial_info: '', catalog: [{ name: 'IBM SPSS Modeler', description: 'Plataforma de modelado predictivo y minería de datos.' }, { name: 'Licencias IBM SPSS Statistics', description: 'Suministro y renovación de licencias.' }] };
  const s = heuristicDocSummary(doc, profile);
  const labels = s.key_facts.map((f) => f.label);
  for (const l of ['Objeto', 'Presupuesto', 'Habilitantes jurídicos', 'Experiencia exigida', 'Capacidad financiera', 'Garantías', 'Plazo de ejecución']) assert.ok(labels.includes(l), l);
  assert.equal(s.key_facts.find((f) => f.label === 'Garantías').loc, 'Página 6');
  assert.ok(s.fit.products.includes('IBM SPSS Modeler'));
  assert.ok(s.fit.gaps.some((g) => /RUP/.test(g)));
  assert.ok(s.fit.gaps.some((g) => /indicadores/.test(g)));
  assert.ok(s.fit.aligned.some((g) => /contratos ejecutados/.test(g)));
  assert.ok(s.fit.score > 0 && s.fit.score < 100, String(s.fit.score));
});
