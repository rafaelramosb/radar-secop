-- Radar SECOP · piloto automático, viabilidad estimada y flujo de oferta con aprobación.

-- Datos de contacto del proponente para diligenciar formatos.
alter table public.profiles
  add column if not exists address text not null default '' check (char_length(address) <= 300),
  add column if not exists phone text not null default '' check (char_length(phone) <= 60),
  add column if not exists contact_email text not null default '' check (char_length(contact_email) <= 200);

-- Casos: apertura automática, estimación previa al pliego y estado de la oferta.
alter table public.cases
  add column if not exists auto boolean not null default false,
  add column if not exists estimate jsonb not null default '{}'::jsonb check (pg_column_size(estimate) < 40000),
  add column if not exists estimate_status text not null default 'none' check (estimate_status in ('none','pending','ready','failed')),
  add column if not exists offer_status text not null default 'none' check (offer_status in ('none','pending_approval','approved','submitted')),
  add column if not exists offer jsonb not null default '{}'::jsonb check (pg_column_size(offer) < 20000),
  add column if not exists offer_approved_at timestamptz,
  add column if not exists offer_approved_by text check (char_length(offer_approved_by) <= 200),
  add column if not exists offer_submitted_at timestamptz;
create index if not exists cases_estimate_pending on public.cases(estimate_status) where estimate_status = 'pending';
create index if not exists cases_user_auto on public.cases(user_id, auto, status);

-- Bitácora de decisiones: incluye el ciclo de la oferta.
alter table public.decisions drop constraint if exists decisions_action_check;
alter table public.decisions add constraint decisions_action_check
  check (action in ('continue','pause','discard','prepare_offer','approve_offer','submit_offer','withdraw_offer'));

-- Más espacio de trabajo: hasta 30 casos activos (los automáticos se limitan a 15 desde el servidor).
create or replace function public.enforce_limits() returns trigger
language plpgsql set search_path = '' as $$
declare n integer;
begin
  if tg_table_name = 'saved_processes' then
    select count(*) into n from public.saved_processes where user_id = new.user_id;
    if n >= 100 then raise exception 'Puedes guardar hasta 100 procesos.' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'alert_rules' then
    select count(*) into n from public.alert_rules where user_id = new.user_id;
    if n >= 10 then raise exception 'Puedes tener hasta 10 alertas.' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'cases' then
    select count(*) into n from public.cases where user_id = new.user_id and status in ('awaiting_documents','queued','reading','comparing','attention');
    if n >= 30 then raise exception 'Tienes 30 análisis activos. Descarta o pausa alguno antes de abrir otro.' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'case_documents' then
    select count(*) into n from public.case_documents where case_id = new.case_id;
    if n >= 40 then raise exception 'Cada caso admite hasta 40 archivos.' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
revoke all on function public.enforce_limits() from public, anon, authenticated;

-- Descartar un caso retira la oferta que no se haya presentado.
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
  if c.offer_status = 'submitted' then raise exception 'La oferta ya fue presentada en SECOP II: el caso queda en seguimiento.' using errcode = 'P0001'; end if;
  insert into public.decisions(case_id, user_id, action, reason) values (c.id, uid, p_action, btrim(p_reason));
  if p_action = 'pause' then
    update public.cases set status = 'paused', stage_note = 'Pausado por la empresa', last_activity_at = now() where id = c.id returning * into c;
  elsif p_action = 'discard' then
    update public.cases set status = 'discarded', stage_note = 'No viable por decisión empresarial', last_activity_at = now(),
      offer_status = 'none'
    where id = c.id returning * into c;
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

-- Ciclo de la oferta: preparar (por excepción), aprobar, marcar presentada o retirar.
-- La presentación en SECOP II la hace el proponente con su cuenta; aquí solo se registra.
create or replace function public.offer_action(p_case uuid, p_action text, p_note text)
returns public.cases
language plpgsql security definer set search_path = '' as $$
declare c public.cases; uid uuid := (select auth.uid()); r public.reports; note text := btrim(coalesce(p_note,''));
begin
  if uid is null then raise exception 'Inicia sesión' using errcode = '42501'; end if;
  if p_action not in ('prepare','approve','submit','withdraw') then raise exception 'Acción no válida'; end if;
  if char_length(note) not between 5 and 500 then
    raise exception 'Escribe entre 5 y 500 caracteres.' using errcode = 'P0001';
  end if;
  select * into c from public.cases where id = p_case and user_id = uid for update;
  if not found then raise exception 'Caso no encontrado' using errcode = 'P0002'; end if;
  if c.status = 'discarded' then raise exception 'El caso está cerrado.' using errcode = 'P0001'; end if;
  select * into r from public.reports where case_id = c.id order by created_at desc limit 1;

  if p_action = 'prepare' then
    if c.offer_status <> 'none' then raise exception 'La oferta ya está en preparación.' using errcode = 'P0001'; end if;
    if r.id is null or r.engine = 'decision' then
      raise exception 'Primero carga el pliego y obtén el dictamen documental.' using errcode = 'P0001';
    end if;
    update public.cases set offer_status = 'pending_approval',
      offer = jsonb_build_object('prepared_at', now(), 'basis', case when r.viable then 'viable' else 'override' end, 'report_id', r.id, 'score', r.identified_score),
      last_activity_at = now()
    where id = c.id returning * into c;
    insert into public.decisions(case_id, user_id, action, reason) values (c.id, uid, 'prepare_offer', note);
  elsif p_action = 'approve' then
    if c.offer_status <> 'pending_approval' then raise exception 'No hay borradores pendientes de aprobación.' using errcode = 'P0001'; end if;
    update public.cases set offer_status = 'approved', offer_approved_at = now(), offer_approved_by = left(note, 200), last_activity_at = now()
    where id = c.id returning * into c;
    insert into public.decisions(case_id, user_id, action, reason) values (c.id, uid, 'approve_offer', 'Aprobada por ' || note);
  elsif p_action = 'submit' then
    if c.offer_status <> 'approved' then raise exception 'Aprueba la oferta antes de registrarla como presentada.' using errcode = 'P0001'; end if;
    update public.cases set offer_status = 'submitted', offer_submitted_at = now(),
      offer = offer || jsonb_build_object('receipt', note),
      attestations = attestations || jsonb_build_object('receipt', true, 'company', true),
      last_activity_at = now()
    where id = c.id returning * into c;
    insert into public.saved_processes(user_id, process_id, snapshot, status, note)
    values (uid, c.process_id, c.snapshot, 'presentada', left('Comprobante: ' || note, 1000))
    on conflict (user_id, process_id) do update set status = 'presentada';
    insert into public.decisions(case_id, user_id, action, reason) values (c.id, uid, 'submit_offer', note);
  else
    if c.offer_status not in ('pending_approval','approved') then raise exception 'No hay oferta para retirar.' using errcode = 'P0001'; end if;
    update public.cases set offer_status = 'none', offer_approved_at = null, offer_approved_by = null, last_activity_at = now()
    where id = c.id returning * into c;
    insert into public.decisions(case_id, user_id, action, reason) values (c.id, uid, 'withdraw_offer', note);
  end if;
  return c;
end $$;
revoke all on function public.offer_action(uuid, text, text) from public, anon;
grant execute on function public.offer_action(uuid, text, text) to authenticated;

-- Piloto automático cada 15 minutos (abre casos afines y completa estimaciones).
select cron.schedule('radar-autopilot', '12,27,42,57 * * * *', $$select private.invoke_function('autopilot')$$);

-- Revisión con IA de candidatos que solo coinciden por palabra clave (evita repetir la consulta).
create table if not exists public.ai_screenings (
  user_id uuid not null references auth.users(id) on delete cascade,
  process_id text not null check (process_id ~ '^CO1\.REQ\.\d+$'),
  profile_hash text not null,
  relevant boolean not null default false,
  confidence numeric not null default 0,
  product text not null default '' check (char_length(product) <= 200),
  reason text not null default '' check (char_length(reason) <= 600),
  created_at timestamptz not null default now(),
  primary key (user_id, process_id)
);
alter table public.ai_screenings enable row level security;
create policy ai_screenings_owner_read on public.ai_screenings for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.ai_screenings from authenticated, anon;
revoke all on public.ai_screenings from anon;
