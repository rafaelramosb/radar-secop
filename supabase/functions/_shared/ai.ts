// Cliente mínimo de la API de Claude (Anthropic). La clave vive solo en los secretos de Supabase.
export const aiEnabled = () => !!Deno.env.get('ANTHROPIC_API_KEY');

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
      if (/model/i.test(t)) continue; // modelo no disponible para esta clave: probar el siguiente
      throw new Error('Solicitud de IA rechazada: ' + lastError);
    }
    if (!res.ok) throw new Error('El servicio de IA respondió ' + res.status);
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
