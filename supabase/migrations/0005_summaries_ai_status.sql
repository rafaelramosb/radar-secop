-- Radar SECOP · resúmenes por documento, estado del servicio de IA y tareas en dos fases.

-- Resumen práctico de cada documento cargado y su ajuste al perfil.
alter table public.case_documents
  add column if not exists summary jsonb not null default '{}'::jsonb check (pg_column_size(summary) < 30000),
  add column if not exists summary_status text not null default 'none' check (summary_status in ('none','ready','failed'));

-- Disyuntor de IA: si el proveedor rechaza por saldo o credenciales, se pausa y se informa en «Estado del servicio».
alter table public.app_settings
  add column if not exists ai_paused_until timestamptz,
  add column if not exists ai_status_note text check (char_length(ai_status_note) <= 300);

-- Invocación con cuerpo (permite separar fases pesadas en llamadas con su propio presupuesto de CPU).
-- Función nueva para no alterar la existente que usan otras tareas.
create or replace function private.invoke_function_with(p_name text, p_body jsonb, p_timeout_ms integer default 150000)
returns bigint language plpgsql security definer set search_path to '' as $$
declare rid bigint;
begin
  select net.http_post(
    url := 'https://dnjstdxcnnyettvsucxt.supabase.co/functions/v1/' || p_name,
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', (select value from private.app_secrets where name = 'cron')),
    body := coalesce(p_body, '{}'::jsonb),
    timeout_milliseconds := p_timeout_ms
  ) into rid;
  return rid;
end $$;
revoke all on function private.invoke_function_with(text, jsonb, integer) from public, anon, authenticated;

-- Sincronización (minuto 7) y revisión de alertas (minuto 10) en invocaciones separadas.
-- cron.schedule con un nombre existente actualiza la tarea.
select cron.schedule('radar-sync-secop', '7 * * * *', $$select private.invoke_function_with('sync-secop', '{"phase":"sync"}'::jsonb)$$);
select cron.schedule('radar-scan-alerts', '10 * * * *', $$select private.invoke_function_with('sync-secop', '{"phase":"scan"}'::jsonb)$$);
