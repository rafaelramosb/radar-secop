// Cliente mínimo de la API de Claude (Anthropic). La clave vive solo en los secretos de Supabase.
import { admin } from './http.ts';

export const aiEnabled = () => !!Deno.env.get('ANTHROPIC_API_KEY');

// Disyuntor: si el proveedor rechaza por saldo, clave o permisos, se pausa la IA 30 minutos
// para no repetir llamadas que fallarán, y el motivo se muestra en «Estado del servicio».
let pausedCache: { until: number; at: number } | null = null;
export async function aiAvailable(): Promise<boolean> {
  if (!aiEnabled()) return false;
  if (!pausedCache || Date.now() - pausedCache.at > 60_000) {
    const { data } = await admin().from('app_settings').select('ai_paused_until').maybeSingle();
    pausedCache = { until: data?.ai_paused_until ? new Date(data.ai_paused_until).getTime() : 0, at: Date.now() };
  }
  return pausedCache.until < Date.now();
}
async function pauseAI(note: string, minutes = 30) {
  const until = new Date(Date.now() + minutes * 60_000);
  pausedCache = { until: until.getTime(), at: Date.now() };
  await admin().from('app_settings').update({ ai_paused_until: until.toISOString(), ai_status_note: note.slice(0, 300), updated_at: new Date().toISOString() }).eq('id', true);
}
async function clearPause() {
  if (pausedCache && pausedCache.until === 0) return;
  pausedCache = { until: 0, at: Date.now() };
  await admin().from('app_settings').update({ ai_paused_until: null, ai_status_note: null }).eq('id', true).not('ai_paused_until', 'is', null);
}
export class AIUnavailable extends Error {}

const MODELS = () => [Deno.env.get('ANTHROPIC_MODEL'), 'claude-sonnet-5-5', 'claude-sonnet-4-5'].filter((m, i, a): m is string => !!m && a.indexOf(m) === i);

export async function claudeJSON(system: string, user: string, maxTokens = 8000, timeoutMs = 110_000): Promise<{ data: Record<string, unknown>; model: string }> {
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) throw new Error('IA no configurada');
  let lastError = '';
  for (const model of MODELS()) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
    });
    if (res.status === 404 || res.status === 400) {
      const t = await res.text();
      lastError = res.status + ' ' + t.slice(0, 200);
      if (/credit balance|billing/i.test(t)) { await pauseAI('Sin saldo de créditos en la cuenta de Anthropic: recarga créditos para reactivar la IA.'); throw new AIUnavailable('Sin saldo de créditos de IA'); }
      if (/model/i.test(t)) continue; // modelo no disponible para esta clave: probar el siguiente
      throw new Error('Solicitud de IA rechazada: ' + lastError);
    }
    if (res.status === 401 || res.status === 403) { await pauseAI('La clave de IA fue rechazada (inválida o sin permisos): revisa ANTHROPIC_API_KEY.', 60); throw new AIUnavailable('Clave de IA rechazada'); }
    if (res.status === 429 || res.status === 529) { await pauseAI('El servicio de IA está saturado o limitado; se reintenta en unos minutos.', 5); throw new AIUnavailable('IA saturada'); }
    if (!res.ok) throw new Error('El servicio de IA respondió ' + res.status);
    clearPause().catch(() => {});
    const body = await res.json();
    const text = (body.content || []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
    return { data: parseJsonLoose(text), model };
  }
  throw new Error('Ningún modelo de IA disponible: ' + lastError);
}

export function parseJsonLoose(text: string): Record<string, unknown> {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text;
  const a = raw.indexOf('{'), b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('La IA no devolvió JSON.');
  return JSON.parse(raw.slice(a, b + 1));
}
