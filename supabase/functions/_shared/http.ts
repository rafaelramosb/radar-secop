// Utilidades comunes de las funciones de Radar SECOP.
import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2.45.4';

// Orígenes autorizados para el navegador. La autenticación es por token Bearer, no por cookies.
const ORIGIN_RE = /^(https:\/\/radar-secop(?:-[a-z0-9-]+)?\.vercel\.app|https:\/\/[a-z0-9-]+-rafaelramosbs-projects\.vercel\.app|https:\/\/rafaelramosb\.github\.io|http:\/\/(?:localhost|127\.0\.0\.1):\d{2,5})$/;
const extraOrigins = (Deno.env.get('ALLOWED_ORIGINS') || '').split(',').map((s) => s.trim()).filter(Boolean);

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowed = ORIGIN_RE.test(origin) || extraOrigins.includes(origin);
  return {
    'access-control-allow-origin': allowed ? origin : 'https://radar-secop.vercel.app',
    'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
    'access-control-allow-methods': 'POST, GET, OPTIONS',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}

export const fail = (req: Request, message: string, status = 400) => json(req, { error: message }, status);

let _admin: SupabaseClient | null = null;
export function admin(): SupabaseClient {
  if (!_admin) _admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  return _admin;
}

export async function userFrom(req: Request): Promise<User | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || token.split('.').length !== 3) return null;
  const { data, error } = await admin().auth.getUser(token);
  return error ? null : data.user;
}

export async function isCron(req: Request): Promise<boolean> {
  const s = req.headers.get('x-cron-secret');
  if (!s || s.length < 32) return false;
  const { data } = await admin().rpc('verify_cron_secret', { p_secret: s });
  return data === true;
}

/** Devuelve true si la solicitud está dentro del límite. Ante error del contador, falla cerrado. */
export async function withinLimit(key: string, bucket: string, max: number, windowSeconds: number): Promise<boolean> {
  const { data, error } = await admin().rpc('rate_limit_hit', { p_key: key, p_bucket: bucket, p_limit: max, p_window_seconds: windowSeconds });
  return !error && data === true;
}

export function clientIp(req: Request): string {
  return (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('cf-connecting-ip') || 'desconocida';
}

export async function readJson(req: Request, maxBytes = 300_000): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError('La solicitud es demasiado grande.', 413);
  if (!text) return {};
  try { const v = JSON.parse(text); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { throw new HttpError('JSON inválido.', 400); }
}

export class HttpError extends Error { constructor(message: string, public status = 400) { super(message); } }

export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
    try { return await fn(req); } catch (e) {
      if (e instanceof HttpError) return fail(req, e.message, e.status);
      console.error(e);
      return fail(req, 'No se pudo completar la solicitud. Intenta de nuevo.', 500);
    }
  };
}

export async function sha256(v: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
