// Registro de cuentas. Crea el usuario confirmado desde el servidor con límites por IP.
import { admin, clientIp, fail, handle, HttpError, json, readJson, withinLimit } from '../_shared/http.ts';

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') return fail(req, 'Método no permitido', 405);
  const body = await readJson(req, 4000);
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const name = String(body.name || '').trim().slice(0, 120);
  if (!EMAIL_RE.test(email)) throw new HttpError('Escribe un correo válido.');
  if (password.length < 10 || password.length > 72 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    throw new HttpError('La contraseña debe tener entre 10 y 72 caracteres, con letras y números.');
  }
  const { data: settings } = await admin().from('app_settings').select('signup_open').maybeSingle();
  if (settings && settings.signup_open === false) throw new HttpError('El registro está cerrado. Pide acceso al administrador.', 403);
  const ip = clientIp(req);
  if (!(await withinLimit('ip:' + ip, 'signup', 5, 3600))) throw new HttpError('Demasiados registros desde esta conexión. Intenta en una hora.', 429);
  if (!(await withinLimit('global', 'signup', 300, 86400))) throw new HttpError('Se alcanzó el cupo diario de registros. Intenta mañana.', 429);
  const { error } = await admin().auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
  if (error) {
    // Mensaje genérico: no revela si el correo ya existe.
    return fail(req, 'No fue posible crear la cuenta con esos datos. Si ya tienes una, inicia sesión.', 400);
  }
  return json(req, { ok: true });
}));
