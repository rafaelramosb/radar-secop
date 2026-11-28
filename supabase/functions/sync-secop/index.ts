// Sincroniza el espejo de procesos vigentes de SECOP II y ejecuta alertas.
// Modo programado (x-cron-secret): sincroniza y revisa las reglas de todos los usuarios.
// Modo usuario (JWT, { action: 'scan' }): "Consultar alertas ahora" solo para esa cuenta.
import { admin, fail, handle, HttpError, isCron, json, readJson, userFrom, withinLimit } from '../_shared/http.ts';
import { DATASET, extractNotice, parseCO, quote, snapshot, soql, splitTerms, expandTerms, todayCO, urlOf } from '../_shared/secop.js';
import { normalize, profileAffinity, profileTerms } from '../_shared/affinity.js';

const FIELDS = 'id_del_proceso,referencia_del_proceso,entidad,nit_entidad,codigo_entidad,id_del_portafolio,departamento_entidad,ciudad_entidad,nombre_del_procedimiento,descripci_n_del_procedimiento,fase,estado_del_procedimiento,modalidad_de_contratacion,tipo_de_contrato,codigo_principal_de_categoria,precio_base,duracion,unidad_de_duracion,fecha_de_publicacion_del,fecha_de_recepcion_de,urlproceso,adjudicado';

type Mirror = Record<string, any>;

function toMirror(r: Record<string, any>): Mirror {
  const title = String(r.nombre_del_procedimiento || '').slice(0, 2000);
  const description = String(r.descripci_n_del_procedimiento || '').slice(0, 6000);
  return {
    id: r.id_del_proceso, ref: r.referencia_del_proceso || null, entity: r.entidad || null, entity_nit: r.nit_entidad || null,
    entity_code: r.codigo_entidad || null, portfolio_id: r.id_del_portafolio || null, department: r.departamento_entidad || null,
    city: r.ciudad_entidad || null, title, description, phase: r.fase || null, state: r.estado_del_procedimiento || null,
    modality: r.modalidad_de_contratacion || null, contract_type: r.tipo_de_contrato || null,
    unspsc: String(r.codigo_principal_de_categoria || '').replace(/^V1\./, '') || null,
    budget: Number(r.precio_base) || 0, duration: [r.duracion, r.unidad_de_duracion].filter(Boolean).join(' ') || null,
    published_at: parseCO(r.fecha_de_publicacion_del)?.toISOString() || null, deadline: parseCO(r.fecha_de_recepcion_de)?.toISOString() || null,
    url: urlOf(r) || null, awarded: r.adjudicado || null,
    norm: normalize(description + ' ' + title).slice(0, 8000),
    synced_at: new Date().toISOString(),
  };
}

export function fromMirror(m: Mirror): Record<string, any> {
  const fmt = (iso: string | null) => iso ? new Date(new Date(iso).getTime() - 5 * 3600e3).toISOString().slice(0, 19) : undefined;
  return {
    id_del_proceso: m.id, referencia_del_proceso: m.ref, entidad: m.entity, nit_entidad: m.entity_nit, codigo_entidad: m.entity_code,
    id_del_portafolio: m.portfolio_id, departamento_entidad: m.department, ciudad_entidad: m.city, nombre_del_procedimiento: m.title,
    descripci_n_del_procedimiento: m.description, fase: m.phase, estado_del_procedimiento: m.state, modalidad_de_contratacion: m.modality,
    tipo_de_contrato: m.contract_type, codigo_principal_de_categoria: m.unspsc ? 'V1.' + m.unspsc : undefined, precio_base: String(m.budget || 0),
    fecha_de_publicacion_del: fmt(m.published_at), fecha_de_recepcion_de: fmt(m.deadline), urlproceso: m.url, adjudicado: m.awarded,
  };
}

async function syncMirror() {
  const db = admin();
  const started = new Date().toISOString();
  const now = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 19);
  const all: Record<string, any>[] = [];
  for (let offset = 0; offset < 50000; offset += 5000) {
    const rows = await soql(DATASET, {
      $select: FIELDS, $limit: '5000', $offset: String(offset), $order: 'id_del_proceso',
      $where: `fecha_de_recepcion_de > '${now}' AND estado_del_procedimiento in ('Publicado','Abierto') AND (adjudicado IS NULL OR (adjudicado <> 'Si' AND adjudicado <> 'Sí'))`,
    }, { timeout: 60000, retries: 2 });
    all.push(...rows);
    if (rows.length < 5000) break;
  }
  // Un proceso puede venir repetido; se conserva la fila que trae enlace público.
  const byId = new Map<string, Record<string, any>>();
  for (const r of all) {
    if (!/^CO1\.REQ\.\d+$/.test(r.id_del_proceso || '')) continue;
    const prev = byId.get(r.id_del_proceso);
    if (!prev || (extractNotice(urlOf(r)) && !extractNotice(urlOf(prev)))) byId.set(r.id_del_proceso, r);
  }
  const mirror = [...byId.values()].map(toMirror);
  for (let i = 0; i < mirror.length; i += 500) {
    const { error } = await db.from('secop_processes').upsert(mirror.slice(i, i + 500), { onConflict: 'id' });
    if (error) throw error;
  }
  // Retira los procesos que ya cerraron o que dejaron de estar abiertos en la fuente.
  await db.from('secop_processes').delete().lt('synced_at', started);
  await db.from('secop_processes').delete().lt('deadline', new Date().toISOString());
  return { fetched: all.length, kept: mirror.length };
}

function ruleMatches(m: Mirror, p: Record<string, string>): boolean {
  const terms = expandTerms(splitTerms(p.q)).map(normalize).filter(Boolean);
  if (terms.length && !terms.some((t) => (' ' + normalize(m.description) + ' ').includes(' ' + t) || normalize(m.description).includes(t))) return false;
  if (p.city && !normalize(m.city).includes(normalize(p.city))) return false;
  if (p.entity && !normalize(m.entity).includes(normalize(p.entity))) return false;
  if (p.department && m.department !== p.department) return false;
  if (p.mode && m.modality !== p.mode) return false;
  if (p.unspsc && !String(m.unspsc || '').startsWith(p.unspsc)) return false;
  if (p.min && Number(m.budget) < Number(p.min)) return false;
  if (p.max && Number(m.budget) > Number(p.max)) return false;
  if (p.services === '1' && m.contract_type !== 'Prestación de servicios') return false;
  return !!m.deadline && new Date(m.deadline).getTime() > Date.now();
}

const fmtMoney = (n: number) => n ? '$' + Math.round(n).toLocaleString('es-CO') : 'sin presupuesto publicado';

async function scanUsers(userIds: string[] | null, mirrorRows: Mirror[]) {
  const db = admin();
  let rulesQ = db.from('alert_rules').select('*').eq('enabled', true);
  if (userIds) rulesQ = rulesQ.in('user_id', userIds);
  const { data: rules } = await rulesQ;
  const owners = [...new Set([...(rules || []).map((r) => r.user_id), ...(userIds || [])])];
  let profQ = db.from('profiles').select('*');
  profQ = userIds ? profQ.in('user_id', userIds) : profQ.eq('auto_analysis', true);
  const { data: profiles } = await profQ;
  const profileMap = new Map((profiles || []).map((p) => [p.user_id, p]));
  const notices: Record<string, unknown>[] = [];
  const perRule: Record<string, number> = {};

  for (const rule of rules || []) {
    const profile = profileMap.get(rule.user_id) || (await db.from('profiles').select('*').eq('user_id', rule.user_id).maybeSingle()).data || {};
    profileMap.set(rule.user_id, profile);
    let count = 0;
    for (const m of mirrorRows) {
      if (!ruleMatches(m, rule.params || {})) continue;
      const row = fromMirror(m);
      const aff = profileAffinity(row, profile);
      if (rule.only_affinity && !aff.eligible) continue;
      count++;
      if (count > 60) break;
      notices.push({
        user_id: rule.user_id, kind: 'match', rule_id: rule.id, process_id: m.id,
        title: String(m.title || m.description || 'Proceso').slice(0, 300),
        body: `${m.entity || ''} · ${fmtMoney(Number(m.budget))} · Alerta «${rule.name}»${aff.eligible ? ' · afín a tu catálogo' : ''}`.slice(0, 1900),
        payload: { row: snapshot(row), rule: rule.name, affinity: { eligible: aff.eligible, reason: aff.reason } },
        signature: 'rule:' + rule.id + ':' + m.id + ':' + (m.deadline || ''),
      });
    }
    perRule[rule.id] = count;
    await db.from('alert_rules').update({ last_run_at: new Date().toISOString(), last_count: count }).eq('id', rule.id);
  }

  // Descubrimiento por perfil: candidatos nuevos afines al catálogo.
  for (const [uid, profile] of profileMap) {
    if (!profile || profile.auto_analysis === false || !(profile.catalog || []).length) continue;
    const terms = profileTerms(profile).map(normalize).filter((t) => t.length >= 3);
    let n = 0;
    for (const m of mirrorRows) {
      if (n >= 25) break;
      if (terms.length && !terms.some((t) => m.norm.includes(t))) continue;
      const row = fromMirror(m);
      const aff = profileAffinity(row, profile);
      if (!aff.eligible) continue;
      if (profile.departments?.length && !profile.departments.includes(m.department)) continue;
      n++;
      notices.push({
        user_id: uid, kind: 'profile', process_id: m.id, title: String(m.title || 'Proceso').slice(0, 300),
        body: `${m.entity || ''} · ${fmtMoney(Number(m.budget))} · ${aff.reason}`.slice(0, 1900),
        payload: { row: snapshot(row), affinity: aff },
        signature: 'profile:' + m.id + ':' + (m.deadline || ''),
      });
    }
  }

  // Recordatorios de cierre de procesos en seguimiento (3 días o menos).
  let savedQ = db.from('saved_processes').select('user_id,process_id,snapshot,status').in('status', ['por_revisar', 'preparando']);
  if (userIds) savedQ = savedQ.in('user_id', userIds);
  const { data: saved } = await savedQ;
  for (const s of saved || []) {
    const dl = parseCO(s.snapshot?.fecha_de_recepcion_de);
    if (!dl) continue;
    const ms = dl.getTime() - Date.now();
    if (ms <= 0 || ms > 3 * 864e5) continue;
    notices.push({
      user_id: s.user_id, kind: 'deadline', process_id: s.process_id,
      title: ('Cierra pronto: ' + (s.snapshot?.nombre_del_procedimiento || s.process_id)).slice(0, 300),
      body: `Recepción de ofertas hasta ${dl.toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' })}. Confirma la hora en SECOP II.`,
      payload: { row: s.snapshot }, signature: 'deadline:' + s.process_id + ':' + s.snapshot?.fecha_de_recepcion_de,
    });
  }

  let inserted = 0;
  for (let i = 0; i < notices.length; i += 300) {
    const { data, error } = await db.from('notifications').upsert(notices.slice(i, i + 300), { onConflict: 'user_id,signature', ignoreDuplicates: true }).select('id');
    if (error) throw error;
    inserted += data?.length || 0;
  }
  return { rules: (rules || []).length, users: owners.length, candidates: notices.length, newNotifications: inserted, perRule };
}

async function loadMirror(): Promise<Mirror[]> {
  const db = admin();
  const out: Mirror[] = [];
  for (let from = 0; from < 60000; from += 1000) {
    const { data, error } = await db.from('secop_processes').select('*').gt('deadline', new Date().toISOString()).order('published_at', { ascending: false }).range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') return fail(req, 'Método no permitido', 405);
  const db = admin();
  if (await isCron(req)) {
    const { data: run } = await db.from('sync_runs').insert({ kind: 'sync' }).select('id').single();
    try {
      const sync = await syncMirror();
      const scan = await scanUsers(null, await loadMirror());
      const detail = { ...sync, ...scan, today: todayCO() };
      await db.from('sync_runs').update({ finished_at: new Date().toISOString(), ok: true, detail }).eq('id', run!.id);
      return json(req, detail);
    } catch (e) {
      await db.from('sync_runs').update({ finished_at: new Date().toISOString(), ok: false, detail: { error: String(e).slice(0, 500) } }).eq('id', run!.id);
      throw e;
    }
  }
  const user = await userFrom(req);
  if (!user) return fail(req, 'Inicia sesión.', 401);
  const body = await readJson(req, 1000);
  if (body.action !== 'scan') throw new HttpError('Acción no válida.');
  if (!(await withinLimit('user:' + user.id, 'scan', 20, 3600))) throw new HttpError('Ya consultaste muchas veces esta hora. Intenta más tarde.', 429);
  let mirror = await loadMirror();
  if (!mirror.length) { await syncMirror(); mirror = await loadMirror(); }
  const result = await scanUsers([user.id], mirror);
  const { data: last } = await db.from('sync_runs').select('finished_at').eq('ok', true).order('id', { ascending: false }).limit(1).maybeSingle();
  return json(req, { ...result, sourceSyncedAt: last?.finished_at || null, openProcesses: mirror.length });
}));

// Evita advertencias por import sin uso en algunos empaquetados.
void quote;
