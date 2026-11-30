// Regla de afinidad de Radar SECOP (portada de v26, versión 2).
// La afinidad prioriza candidatos; no es elegibilidad ni probabilidad de adjudicación.
// Se usa igual en la interfaz y en las funciones del servidor.

export const normalize = (v) => String(v || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const STOP = new Set(('de del la el los las y o en para por con al un una que su sus se a e servicios servicio suministro suministrar adquisicion adquirir contratar contrato contractual objeto necesidad apoyo gestion desarrollo implementacion mantenimiento soporte integral integrales institucional empresa empresarial empresas productos producto solucion soluciones sistema sistemas plataforma informacion datos software tecnologico tecnologicos tecnologica tecnologicas tecnico tecnica tecnicos tecnicas profesional profesionales realizar prestacion prestar funcionamiento procesos proceso actividades actividad operativo operativa operacion fortalecimiento cumplimiento municipal municipio entidad publico publica mediante traves incluye').split(' '));

// «Licenciamiento» solo es de software cuando el texto lo dice; excluye licencias urbanísticas, ambientales o laborales.
const SOFTWARE_CTX = /software|antivirus|microsoft|office ?365|windows|autocad|firewall|\bvpn\b|\bedr\b|\bxdr\b|backup|veeam|vmware|oracle|sql|seguridad perimetral|seguridad informatica|correo electronico|nube|cloud|servidor(?:es)?|base de datos|plataforma tecnologica|herramienta tecnologica|adobe|\bwaf\b|\bprtg\b|suscripcion(?:es)?/;
const NON_SOFTWARE_LICENSE = /licencias? (?:de )?(?:construccion|urbanistic|ambiental|de conduccion|de funcionamiento|de maternidad|de paternidad|no remunerad)|licenciamiento y construccion|permisos y licenciamiento|traslados licenciamientos/;

const STRONG_SOFTWARE = /software|firewall|antivirus|microsoft|seguridad perimetral|\bvpn\b|backup|licenciamiento de (?:la )?(?:plataforma|herramienta|solucion)/;

// Conceptos con sinónimos: una oferta y una necesidad que comparten concepto se consideran afines.
export const CONCEPTS = [
  ['Bases de datos', /bases? de datos|\b(?:sql|oracle|postgresql|mysql|mongodb|dba)\b/],
  ['Automatización de procesos', /\brpa\b|automatizacion de procesos|automatizacion robotica|robots? de software/],
  ['ERP', /\berp\b|planificacion de recursos empresariales|gestion de recursos empresariales/],
  ['CRM', /\bcrm\b|gestion de (?:relaciones con )?clientes/],
  ['Inteligencia de negocios', /power bi|inteligencia de negocios|business intelligence|tableros de (?:control|indicadores)|analitica de datos/],
  ['Gobierno de datos', /gobierno de datos|gobernanza de datos|calidad de datos|catalogo de datos/],
  ['Arquitectura de datos', /arquitectura de datos|bodega de datos|data warehouse|lakehouse|data lake|ingenieria de datos/],
  ['Chatbot', /chatbots?|asistente (?:virtual|conversacional)|agente conversacional/],
  ['Comercio electrónico', /e commerce|ecommerce|comercio electronico|tienda (?:virtual|en linea)/],
  ['Desarrollo de software', /desarrollo de (?:software|aplicaciones)|fabrica de software|software a (?:la )?medida/],
  ['Gestión documental', /gestion documental|gestor documental/],
  ['Sitios web', /sitios? web|paginas? web|portal(?:es)? web/],
  ['Ciberseguridad', /ciberseguridad|seguridad (?:informatica|de la informacion)|\bsoc\b|pentest|prueba de penetracion/],
  ['Mesa de ayuda', /mesa de ayuda|mesa de servicio|service desk|help ?desk/],
  ['Licenciamiento de software', { test: (t) => /licenc/.test(t) && SOFTWARE_CTX.test(t) && (!NON_SOFTWARE_LICENSE.test(t) || STRONG_SOFTWARE.test(t)) }],
  ['Conectividad', /conectividad|canales? de internet|enlaces? dedicados?|fibra optica/],
  ['Interventoría', /interventoria/],
  ['Estudios y diseños', /estudios y disenos|disenos? (?:estructural|arquitectonic|hidraulic)/],
  ['Revisoría fiscal', /revisoria fiscal|revisor fiscal/],
  ['Aseo y cafetería', /aseo y cafeteria|servicio de aseo|elementos de aseo/],
  ['Vigilancia', /vigilancia (?:y seguridad )?privada|servicio de vigilancia/],
  ['Alimentación escolar', /alimentacion escolar|\bpae\b|complemento alimentario/],
  ['Capacitación', /capacitacion|formacion (?:en|para)|diplomado/],
  ['Dotación', /dotacion|vestuario y calzado|uniformes/],
  ['Transporte', /servicio de transporte|transporte (?:especial|escolar|de personal)/],
  ['Publicidad', /publicidad|piezas? publicitarias|material publicitario|campana de comunicacion/],
  ['Eventos y logística', /operador logistico|apoyo logistico|organizacion de eventos/],
];

const PHYSICAL = /\b(?:obra|obras|pavimentacion|alimentacion|alimentos|raciones|reactivos|laboratorio|pesas|dotacion|vehiculos|combustible|aseo|vigilancia)\b|construccion de (?:vias|edificios|infraestructura|escuelas|viviendas|parques|puentes)/;
const DIGITAL = /\b(?:software|erp|crm|chatbot|chatbots|aplicaciones|licenciamiento)\b|arquitectura de datos|gobierno de datos|power bi|sitios? web|paginas? web|comercio electronico|bases? de datos|\b(?:sql|oracle|postgresql|dba)\b/;

export const tokens = (t) => [...new Set(normalize(t).split(' ').filter((w) => w.length > 3 && !STOP.has(w)))];

// Conceptos amplios: por sí solos no demuestran que la oferta corresponde (capacitar en analítica ≠ capacitar mineros;
// revender IBM SPSS ≠ revender Adobe). Exigen además compartir al menos un término de dominio con el objeto.
const BROAD = new Set(['Licenciamiento de software', 'Capacitación', 'Dotación', 'Transporte', 'Publicidad', 'Eventos y logística']);
const GENERIC = new Set(('licencia licencias licenciamiento renovacion renovar actualizacion actualizar suscripcion suscripciones capacitacion capacitaciones ' +
  'analisis analitico analitica analiticas analiticos formacion presencial virtual vivo online linea curso cursos taller talleres diplomado diplomados entrenamiento venta ventas compra compras ' +
  'instalacion configuracion asesoria consultoria acompanamiento personal equipo equipos herramienta herramientas usuarios usuario anual anuales ' +
  'nivel niveles tipo general generales especializado especializada especializados avanzado avanzada basico basica nuevo nuevas nuevos ' +
  'publicidad dotacion transporte eventos logistica logistico campana piezas material elementos').split(' '));
const SHORT_OK = /^[a-z0-9]{3}$/;
const domainTokens = (t) => [...new Set(normalize(t).split(' ').filter((w) => (w.length > 3 || (SHORT_OK.test(w) && !/^\d+$/.test(w))) && !STOP.has(w) && !GENERIC.has(w) && !['los', 'las', 'del', 'con', 'por', 'una', 'que', 'sus', 'mas', 'sin', 'ano', 'dos', 'son', 'muy'].includes(w)))];

// Preparación por perfil (se reutiliza al evaluar miles de procesos).
const PREPARED = new WeakMap();
function prepare(profile) {
  const cached = PREPARED.get(profile);
  if (cached) return cached;
  const catalog = Array.isArray(profile?.catalog) ? profile.catalog.filter((x) => x && String(x.name || '').trim()).slice(0, 20) : [];
  const items = catalog.map((item) => {
    const offer = normalize(item.name + ' ' + (item.description || ''));
    const nameTokens = tokens(item.name);
    const exactName = normalize(item.name);
    return {
      product: String(item.name).slice(0, 200), offerDigital: DIGITAL.test(offer),
      concepts: CONCEPTS.filter(([, re]) => re.test(offer)),
      nameTokens, descTokens: tokens(item.description || ''), exactName,
      phraseable: exactName.split(' ').length >= 2 && nameTokens.length >= 2,
      domain: domainTokens(item.name + ' ' + (item.description || '')),
    };
  });
  const prepared = { items };
  if (profile && typeof profile === 'object') PREPARED.set(profile, prepared);
  return prepared;
}

/**
 * @param {{descripci_n_del_procedimiento?:string,nombre_del_procedimiento?:string}} row fila oficial de SECOP II
 * @param {{catalog?:Array<{name:string,description?:string}>}} profile perfil del proveedor
 */
export function profileAffinity(row, profile) {
  const { items } = prepare(profile);
  const object = String(row?.descripci_n_del_procedimiento || row?.nombre_del_procedimiento || '').trim();
  const text = normalize(object);
  const reject = (reason) => ({ version: 2, eligible: false, matched: [], evidence: [], reason, status: 'Sin afinidad acreditada' });
  if (text.length < 25) return reject('Objeto contractual ausente o insuficiente: requiere revisión del usuario antes de analizar.');
  if (!items.length) return reject('Falta un catálogo concreto en tu perfil: las palabras clave y el UNSPSC por sí solos no acreditan que prestes el servicio.');
  const matches = [];
  const padded = ' ' + text + ' ';
  const physical = PHYSICAL.test(text);
  const head = text.split(/ para | registrando | mediante /)[0];
  for (const it of items) {
    // Una palabra tecnológica incidental no convierte una obra o un suministro físico en oportunidad de TI.
    if (physical && it.offerDigital && !/software|aplicaciones|licenciamiento|bases? de datos|chatbot|erp|crm/.test(head)) continue;
    let concepts = it.concepts.filter(([, re]) => re.test(text)).map(([label]) => label);
    const sharedDomain = it.domain.filter((w) => padded.includes(' ' + w + ' '));
    // Los conceptos amplios cuentan solo si además hay un término de dominio en común (o si la oferta es genérica).
    if (concepts.length && concepts.every((c) => BROAD.has(c)) && it.domain.length && !sharedDomain.length) concepts = [];
    const shared = it.nameTokens.filter((w) => padded.includes(' ' + w + ' '));
    const descriptive = it.descTokens.filter((w) => padded.includes(' ' + w + ' '));
    const phrase = it.phraseable && padded.includes(' ' + it.exactName + ' ');
    const supported = concepts.length > 0 || phrase || (shared.length >= 2 && shared.length / Math.max(1, it.nameTokens.length) >= 0.6 && descriptive.length >= 2);
    if (supported) {
      const basis = concepts.length ? concepts : phrase ? [it.exactName] : shared;
      if (concepts.length && sharedDomain.length) basis.push(...sharedDomain.slice(0, 3));
      matches.push({ product: it.product, basis });
    }
  }
  if (!matches.length) return reject('El objeto no permite vincular una necesidad concreta con un producto o servicio de tu catálogo. Coincidencias aisladas, títulos y UNSPSC no habilitan el análisis automático.');
  return {
    version: 2, eligible: true, status: 'Afinidad inicial por revisar',
    matched: matches.map((x) => x.product), evidence: matches,
    reason: matches.map((x) => 'Necesidad relacionada con «' + x.product + '»: ' + x.basis.join(', ')).join('; ') + '. Relación textual inicial; verifica alcance, lotes y entregables. No acredita viabilidad.',
  };
}

/** Términos de búsqueda del perfil: palabras clave + nombres del catálogo, hasta 100 distintos. */
export function profileTerms(profile) {
  const raw = [...String(profile?.keywords || '').split(','), ...(profile?.catalog || []).map((x) => x?.name || '')];
  const seen = new Set(); const out = [];
  for (const t of raw) { const v = String(t).trim().slice(0, 100); const k = normalize(v); if (v && k && !seen.has(k)) { seen.add(k); out.push(v); } if (out.length >= 100) break; }
  return out;
}

/** Datos del perfil que faltan para acreditar requisitos habituales. */
export function missingProfileData(profile) {
  const labels = { name: 'nombre del proveedor', tax_id: 'NIT o identificación', legal_rep: 'representante legal', experience_evidence: 'contratos ejecutados con soporte', financial_info: 'indicadores financieros con fecha de corte', legal_info: 'soportes jurídicos', team_info: 'equipo disponible' };
  const missing = Object.keys(labels).filter((k) => !String(profile?.[k] || '').trim() && (k !== 'legal_rep' || profile?.kind === 'juridica')).map((k) => labels[k]);
  if (!(profile?.catalog || []).length) missing.push('catálogo detallado de productos y servicios');
  return missing;
}
