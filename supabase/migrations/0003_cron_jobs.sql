-- Tareas programadas: sincronización horaria del espejo SECOP II, cola de análisis y limpieza.
-- Requiere que 0002 haya creado private.app_secrets('cron'). Ajusta la URL del proyecto si despliegas en otro.
create extension if not exists pg_net;
create extension if not exists pg_cron;

create or replace function private.invoke_function(p_name text, p_timeout_ms integer default 150000)
returns bigint language plpgsql security definer set search_path to '' as $$
declare rid bigint;
begin
  select net.http_post(
    url := 'https://dnjstdxcnnyettvsucxt.supabase.co/functions/v1/' || p_name,
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', (select value from private.app_secrets where name = 'cron')),
    body := '{}'::jsonb,
    timeout_milliseconds := p_timeout_ms
  ) into rid;
  return rid;
end $$;
revoke all on function private.invoke_function(text, integer) from public, anon, authenticated;

select cron.schedule('radar-sync-secop', '7 * * * *', $$select private.invoke_function('sync-secop')$$);
select cron.schedule('radar-analyze-queue', '*/5 * * * *', $$select private.invoke_function('analyze')$$);
select cron.schedule('radar-clean-net', '30 3 * * *', $$delete from net._http_response where created < now() - interval '3 days'$$);
