// Eliminación de la cuenta y todos sus datos (perfil, seguimiento, alertas, casos y archivos).
import { admin, fail, handle, HttpError, json, readJson, userFrom } from '../_shared/http.ts';

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') return fail(req, 'Método no permitido', 405);
  const user = await userFrom(req);
  if (!user) return fail(req, 'Inicia sesión.', 401);
  const body = await readJson(req, 1000);
  if (body.action !== 'delete' || body.confirm !== 'ELIMINAR') throw new HttpError('Escribe ELIMINAR para confirmar.');
  const db = admin();
  // Borra los archivos privados del usuario por lotes.
  const bucket = db.storage.from('expedientes');
  const { data: docs } = await db.from('case_documents').select('storage_path,text_path').eq('user_id', user.id);
  const paths = (docs || []).flatMap((d) => [d.storage_path, d.text_path]).filter((p): p is string => !!p && p.startsWith(user.id + '/'));
  for (let i = 0; i < paths.length; i += 100) await bucket.remove(paths.slice(i, i + 100));
  const { error } = await db.auth.admin.deleteUser(user.id);
  if (error) throw error;
  return json(req, { ok: true });
}));
