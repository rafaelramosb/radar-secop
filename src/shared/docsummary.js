// Resumen práctico de un documento del expediente y su ajuste al perfil, sin IA.
// Extrae datos clave con su ubicación y estima cuánto coincide el documento con los productos y la información de la empresa.
// Compartido por el servidor (respaldo cuando la IA no está disponible) y las pruebas.
import { normalize } from './affinity.js';

const FACTS = [
  ['Objeto', /\bobjeto\b.{0,20}(?:contratar|consiste|es|del contrato|del proceso)|el objeto (?:del|de la) (?:contrato|presente|proceso)/],
  ['Presupuesto', /presupuesto oficial|valor (?:estimado|total) del contrato|\$\s?\d{1,3}(?:[.,]\d{3}){2,}/],
  ['Plazo de ejecución', /plazo de ejecucion|termino de ejecucion|duracion del contrato/],
  ['Cierre y cronograma', /cierre del proceso|presentacion de (?:ofertas|propuestas)|fecha limite|recepcion de ofertas/],
  ['Garantías', /garantia de seriedad|garantia unica|poliza de cumplimiento|garantias?\b/],
  ['Experiencia exigida', /experiencia (?:minima|especifica|general|acreditada|del proponente)/],
  ['Capacidad financiera', /indice de liquidez|endeudamiento|capital de trabajo|cobertura de intereses/],
  ['Habilitantes jurídicos', /registro unico de proponentes|\brup\b|certificado de existencia/],
  ['Criterios de evaluación', /puntaje|criterios? de (?:evaluacion|calificacion|ponderacion)|factores? de (?:evaluacion|escogencia)|menor precio/],
  ['Requisitos técnicos', /especificaciones tecnicas|ficha tecnica|anexo tecnico|caracteristicas tecnicas/],
  ['Forma de pago', /forma de pago|pagos? (?:mensual|parcial|unico)|desembolso/],
];

const splitSentences = (seg) => String(seg.text || '').split(/(?<=[.;:])\s+|\n+/).map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s.length >= 25 && s.length <= 700).map((s) => ({ loc: seg.loc || '', s }));

const STOPISH = new Set('para como entre sobre desde hasta segun dentro donde cuando cada todo toda todos todas este esta estos estas dicho dicha mismo misma deben debera debe sera seran podra contrato contratista entidad proponente oferta ofertas proceso numero articulo pliego documento anexo cual cuales tiene tienen sido ello caso'.split(' '));

/**
 * @param {{segments:Array<{loc:string,text:string}>, filename:string, doc_type?:string, kind?:string}} doc
 * @param {object} profile
 */
export function heuristicDocSummary(doc, profile = {}) {
  const sents = (doc.segments || []).flatMap(splitSentences);
  const norms = sents.map((x) => normalize(x.s));
  const facts = [];
  for (const [label, re] of FACTS) {
    const i = norms.findIndex((n) => re.test(n));
    if (i >= 0) facts.push({ label, value: sents[i].s.slice(0, 320), loc: sents[i].loc });
  }
  // Resumen: frases que describen el objeto o el alcance, en orden de aparición.
  const lead = sents.filter((x, i) => /objeto|contratar|adquirir|adquisicion|suministro|prestacion|alcance|renovacion|licenciamiento/.test(norms[i])).slice(0, 3).map((x) => x.s.slice(0, 260));
  const summary = (lead.length ? lead : sents.slice(0, 2).map((x) => x.s.slice(0, 260))).join(' ');

  // Ajuste: productos del catálogo mencionados y requisitos que la empresa ya tiene registrados.
  const docNorm = ' ' + norms.join(' ') + ' ';
  const catalog = (profile.catalog || []).filter((c) => c && c.name);
  const aligned = []; const products = [];
  for (const c of catalog) {
    const terms = [...new Set(normalize(c.name + ' ' + (c.description || '')).split(' ').filter((w) => w.length >= 4 && !STOPISH.has(w)))];
    const hits = terms.filter((w) => docNorm.includes(' ' + w + ' '));
    if (hits.length >= 2 || (hits.length === 1 && terms.length <= 2)) { products.push(c.name); aligned.push(`Menciona ${hits.slice(0, 4).join(', ')}: relacionado con «${c.name}».`); }
  }
  const p = profile;
  const checks = [
    [/registro unico de proponentes|\brup\b/, !!p.has_rup, 'Pide RUP', 'Declaras RUP vigente.'],
    [/indice de liquidez|endeudamiento|capital de trabajo/, /liquidez|endeudamiento/.test(normalize(p.financial_info)), 'Evalúa indicadores financieros y no los tienes registrados', 'Tus indicadores financieros están registrados.'],
    [/experiencia (?:minima|especifica|general|acreditada|del proponente)/, String(p.experience_evidence || '').trim().length > 20, 'Exige experiencia y no registras contratos ejecutados', 'Tienes contratos ejecutados para acreditar experiencia.'],
    [/garantia de seriedad|poliza/, null, 'Exige garantía o póliza: tramítala con tu aseguradora', ''],
    [/equipo de trabajo|personal minimo|hoja de vida/, String(p.team_info || '').trim().length > 20, 'Pide equipo de trabajo y no lo registras', 'Tienes equipo registrado.'],
  ];
  const gaps = []; let reqTotal = 0; let reqMet = 0;
  for (const [re, ok, gap, good] of checks) {
    if (!re.test(docNorm)) continue;
    if (ok === null) { gaps.push(gap); continue; }
    reqTotal++;
    if (ok) { reqMet++; aligned.push(good); } else gaps.push(gap);
  }
  const productScore = catalog.length ? Math.min(1, products.length / Math.min(2, catalog.length)) : 0;
  const reqScore = reqTotal ? reqMet / reqTotal : 0.5;
  const score = doc.kind === 'soporte' ? null : Math.round(100 * (0.55 * productScore + 0.45 * reqScore));
  return {
    engine: 'heuristic', title: doc.filename, doc_type: doc.doc_type || 'other',
    summary: summary || 'No se encontró texto descriptivo suficiente en este documento.',
    key_facts: facts, requirements_found: facts.filter((f) => ['Experiencia exigida', 'Capacidad financiera', 'Habilitantes jurídicos', 'Requisitos técnicos', 'Garantías'].includes(f.label)).length,
    fit: { score, aligned: aligned.slice(0, 6), gaps: gaps.slice(0, 6), products },
    alerts: [],
  };
}
