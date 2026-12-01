// Abre o actualiza un caso de análisis: verifica el proceso en la fuente oficial,
// calcula la afinidad con el perfil y lista los documentos oficiales publicados.
import { admin, fail, handle, HttpError, json, readJson, userFrom, withinLimit } from '../_shared/http.ts';
import { getProcess, officialDocuments, resolveProcessLink, snapshot } from '../_shared/secop.js';
import { missingProfileData, profileAffinity } from '../_shared/affinity.js';
import { estimateViability } from '../_shared/estimate.js';
import { aiAvailable } from '../_shared/ai.ts';
import { awardInfo, procStatus } from '../_shared/procurement.js';

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') return fail(req, 'Método no permitido', 405);
  const user = await userFrom(req);
  if (!user) return fail(req, 'Inicia sesión.', 401);
  const body = await readJson(req, 2000);
  const processId = String(body.processId || '');
  const origin = ['manual', 'profile', 'alert'].includes(String(body.origin)) ? String(body.origin) : 'manual';
  const createIfMissing = body.create !== false;
  if (!/^CO1\.REQ\.\d+$/.test(processId)) throw new HttpError('Identificador de proceso inválido.');
  if (!(await withinLimit('user:' + user.id, 'case-open', 80, 3600))) throw new HttpError('Demasiadas solicitudes. Espera unos minutos.', 429);

  const db = admin();
  const { data: existing } = await db.from('cases').select('*').eq('user_id', user.id).eq('process_id', processId).maybeSingle();
  if (!existing && !createIfMissing) return json(req, { case: null });

  const row = await getProcess(processId);
  if (!row) throw new HttpError('No encontramos el proceso en la fuente oficial.', 404);
  const { data: profile } = await db.from('profiles').select('*').eq('user_id', user.id).maybeSingle();
  const affinity = profileAffinity(row, profile || {});
  let documents: unknown[] = [];
  let docsNote = '';
  try { documents = await officialDocuments(row); } catch { docsNote = 'El catálogo de archivos de SECOP II no respondió; vuelve a consultar más tarde.'; }
  let link: Record<string, unknown> = {};
  const [, award] = await Promise.all([
    resolveProcessLink(row).then((l) => { link = l; }).catch(() => { link = { error: 'No se pudo recuperar el enlace en este momento.' }; }),
    awardInfo(row, profile || {}),
  ]);
  // Estado oficial: si ya no recibe ofertas (adjudicado, directa, cancelado), el caso queda como referencia.
  const ps = procStatus(row, award, profile || {});
  const procPatch = { award, proc_status: ps.key };
  const initial_review = {
    checkedAt: new Date().toISOString(),
    missing: missingProfileData(profile || {}),
    link, docsNote,
    next: ps.canBid ? 'Descarga del expediente los documentos de la fase vigente y cárgalos en el caso para leer requisitos y contrastarlos con tu perfil. La afinidad no es un dictamen de viabilidad.' : `${ps.label}. No hay oferta que preparar: el caso sirve como referencia de precio y competencia.`,
  };

  // Viabilidad estimada antes del pliego (reglas); el piloto automático la refina con IA si hay clave.
  const estimate = estimateViability(row, profile || {});
  const estimatePatch = !existing || existing.estimate?.engine !== 'ai'
    ? { estimate, estimate_status: (await aiAvailable()) ? 'pending' : 'ready' } : {};
  if (existing) {
    const { data, error } = await db.from('cases').update({ snapshot: snapshot(row), affinity, initial_review, official_documents: documents, last_activity_at: new Date().toISOString(), ...estimatePatch, ...procPatch }).eq('id', existing.id).select('*').single();
    if (error) throw error;
    return json(req, { case: data, created: false });
  }
  const { data, error } = await db.from('cases').insert({
    user_id: user.id, process_id: processId, snapshot: snapshot(row), origin, affinity, initial_review,
    official_documents: documents, status: 'awaiting_documents',
    stage_note: ps.canBid ? 'Esperando documentos del expediente' : `Referencia · ${ps.label}`.slice(0, 300), ...estimatePatch, ...procPatch,
  }).select('*').single();
  if (error) {
    if (/an.lisis activos/.test(error.message)) throw new HttpError(error.message, 409);
    if (error.code === '23505') { const { data: again } = await db.from('cases').select('*').eq('user_id', user.id).eq('process_id', processId).single(); return json(req, { case: again, created: false }); }
    throw error;
  }
  return json(req, { case: data, created: true });
}));
