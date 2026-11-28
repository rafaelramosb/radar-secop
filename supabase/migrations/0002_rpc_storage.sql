-- Radar SECOP · operaciones controladas, almacenamiento y avisos

-- Decisiones del proveedor: un único punto que aplica las reglas del caso.
create or replace function public.record_decision(p_case uuid, p_action text, p_reason text)
returns public.cases
language plpgsql security definer set search_path = '' as $$
declare c public.cases; uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'Inicia sesión' using errcode = '42501'; end if;
  if p_action not in ('continue','pause','discard') then raise exception 'Acción no válida'; end if;
  if char_length(btrim(coalesce(p_reason,''))) not between 5 and 2000 then
    raise exception 'La justificación debe tener entre 5 y 2.000 caracteres.' using errcode = 'P0001';
  end if;
  select * into c from public.cases where id = p_case and user_id = uid for update;
  if not found then raise exception 'Caso no encontrado' using errcode = 'P0002'; end if;
  if c.status = 'discarded' then raise exception 'El caso ya fue cerrado como no viable por decisión empresarial.' using errcode = 'P0001'; end if;
  insert into public.decisions(case_id, user_id, action, reason) values (c.id, uid, p_action, btrim(p_reason));
  if p_action = 'pause' then
    update public.cases set status = 'paused', stage_note = 'Pausado por la empresa', last_activity_at = now() where id = c.id returning * into c;
  elsif p_action = 'discard' then
    update public.cases set status = 'discarded', stage_note = 'No viable por decisión empresarial', last_activity_at = now() where id = c.id returning * into c;
    insert into public.reports(case_id, user_id, verdict, viable, score, summary, engine, coverage)
    select c.id, uid, 'No viable por decisión empresarial', false, null,
      'La empresa decidió no continuar. Justificación: ' || btrim(p_reason) || '. Este dictamen corresponde a una decisión empresarial; no acredita una revisión documental completa ni un incumplimiento jurídico o técnico.',
      'decision', jsonb_build_object('complete', false)
    where not exists (select 1 from public.reports r where r.case_id = c.id);
  else
    update public.cases set
      status = case when exists (select 1 from public.case_documents d where d.case_id = c.id and d.kind = 'expediente' and d.text_chars > 0) then 'queued' else 'awaiting_documents' end,
      queued_at = now(), stage_note = 'Reanudado por la empresa', last_activity_at = now()
    where id = c.id returning * into c;
  end if;
  return c;
end $$;
revoke all on function public.record_decision(uuid, text, text) from public, anon;
grant execute on function public.record_decision(uuid, text, text) to authenticated;

-- Encolar un análisis cuando hay documentos legibles del expediente.
create or replace function public.request_analysis(p_case uuid)
returns public.cases
language plpgsql security definer set search_path = '' as $$
declare c public.cases; uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'Inicia sesión' using errcode = '42501'; end if;
  select * into c from public.cases where id = p_case and user_id = uid for update;
  if not found then raise exception 'Caso no encontrado' using errcode = 'P0002'; end if;
  if c.status in ('discarded') then raise exception 'El caso está cerrado.' using errcode = 'P0001'; end if;
  if c.status = 'paused' then raise exception 'El caso está pausado. Usa Continuar / actualizar con una justificación.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.case_documents d where d.case_id = c.id and d.kind = 'expediente' and d.text_chars > 0) then
    raise exception 'Carga al menos un documento legible del expediente (pliego, invitación o estudios previos).' using errcode = 'P0001';
  end if;
  if c.status in ('reading','comparing') and c.last_activity_at > now() - interval '10 minutes' then
    raise exception 'El análisis está en curso.' using errcode = 'P0001';
  end if;
  update public.cases set status = 'queued', queued_at = now(), stage_note = 'En cola para lectura', last_activity_at = now()
  where id = c.id returning * into c;
  return c;
end $$;
revoke all on function public.request_analysis(uuid) from public, anon;
grant execute on function public.request_analysis(uuid) to authenticated;

-- Límite de uso por ventana (solo lo llaman las funciones del servidor).
create or replace function public.rate_limit_hit(p_key text, p_bucket text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds); n integer;
begin
  insert into private.rate_limits(key, bucket, window_start, hits) values (p_key, p_bucket, w, 1)
  on conflict (key, bucket, window_start) do update set hits = private.rate_limits.hits + 1
  returning hits into n;
  delete from private.rate_limits where window_start < now() - interval '2 days';
  return n <= p_limit;
end $$;
revoke all on function public.rate_limit_hit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, text, integer, integer) to service_role;

-- Verificación del secreto de las tareas programadas.
create or replace function public.verify_cron_secret(p_secret text)
returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (select 1 from private.app_secrets where name = 'cron' and value = p_secret and char_length(p_secret) >= 32);
$$;
revoke all on function public.verify_cron_secret(text) from public, anon, authenticated;
grant execute on function public.verify_cron_secret(text) to service_role;

insert into private.app_secrets(name, value) values ('cron', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

-- La bandeja conserva los 200 avisos más recientes por cuenta.
create or replace function public.prune_notifications() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notifications n where n.user_id = new.user_id and n.id in (
    select id from public.notifications where user_id = new.user_id order by created_at desc offset 200);
  return null;
end $$;
create trigger notifications_prune after insert on public.notifications for each row execute function public.prune_notifications();

-- ============ Almacenamiento privado de expedientes y soportes ============
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expedientes', 'expedientes', false, 20971520, array[
  'application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv','text/plain','image/jpeg','image/png','application/zip','application/x-zip-compressed','application/json'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy expedientes_select on storage.objects for select to authenticated
  using (bucket_id = 'expedientes' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy expedientes_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'expedientes' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy expedientes_delete on storage.objects for delete to authenticated
  using (bucket_id = 'expedientes' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Perfil vacío al registrarse.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(user_id, name) values (new.id, coalesce(left(new.raw_user_meta_data->>'name', 300), ''))
  on conflict (user_id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Las funciones de disparador no se exponen como RPC.
revoke all on function public.prune_notifications() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.enforce_limits() from public, anon, authenticated;
revoke all on function public.guard_case_update() from public, anon, authenticated;
revoke all on function public.set_updated_at() from public, anon, authenticated;
