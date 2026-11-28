-- Radar SECOP · modelo de datos principal
-- Todo dato de usuario queda aislado por RLS con (select auth.uid()).

create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ============ Utilidades ============
create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- ============ Perfil del proveedor ============
create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kind text not null default 'juridica' check (kind in ('natural','juridica')),
  name text not null default '' check (char_length(name) <= 300),
  keywords text not null default '' check (char_length(keywords) <= 4000),
  activity text not null default '' check (char_length(activity) <= 8000),
  experience text not null default '' check (char_length(experience) <= 8000),
  city text not null default '' check (char_length(city) <= 150),
  unspsc text not null default '' check (unspsc ~ '^(\d{2,8}(,\s*\d{2,8})*)?$'),
  tax_id text not null default '' check (char_length(tax_id) <= 40),
  legal_rep text not null default '' check (char_length(legal_rep) <= 300),
  website text not null default '' check (website = '' or website ~ '^https://'),
  capacity text not null default '' check (char_length(capacity) <= 8000),
  certifications text not null default '' check (char_length(certifications) <= 8000),
  financial_info text not null default '' check (char_length(financial_info) <= 8000),
  legal_info text not null default '' check (char_length(legal_info) <= 8000),
  experience_evidence text not null default '' check (char_length(experience_evidence) <= 8000),
  team_info text not null default '' check (char_length(team_info) <= 8000),
  has_rup boolean not null default false,
  auto_analysis boolean not null default true,
  departments text[] not null default '{}' check (cardinality(departments) <= 40),
  catalog jsonb not null default '[]'::jsonb check (jsonb_typeof(catalog) = 'array' and jsonb_array_length(catalog) <= 20 and pg_column_size(catalog) < 200000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated before update on public.profiles for each row execute function public.set_updated_at();

-- ============ Seguimiento personal ============
create table public.saved_processes (
  user_id uuid not null references auth.users(id) on delete cascade,
  process_id text not null check (process_id ~ '^CO1\.REQ\.\d+$'),
  snapshot jsonb not null default '{}'::jsonb check (pg_column_size(snapshot) < 40000),
  status text not null default 'por_revisar' check (status in ('por_revisar','preparando','presentada','descartado')),
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, process_id)
);
create trigger saved_updated before update on public.saved_processes for each row execute function public.set_updated_at();

-- ============ Reglas de alerta ============
create table public.alert_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  params jsonb not null default '{}'::jsonb check (jsonb_typeof(params) = 'object' and pg_column_size(params) < 8000),
  only_affinity boolean not null default false,
  enabled boolean not null default true,
  last_run_at timestamptz,
  last_count integer not null default 0,
  created_at timestamptz not null default now()
);
create index alert_rules_user on public.alert_rules(user_id);

-- ============ Bandeja de avisos ============
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('match','profile','analysis','deadline','system')),
  rule_id uuid references public.alert_rules(id) on delete set null,
  process_id text,
  title text not null check (char_length(title) <= 600),
  body text not null default '' check (char_length(body) <= 2000),
  payload jsonb not null default '{}'::jsonb check (pg_column_size(payload) < 40000),
  signature text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, signature)
);
create index notifications_user_created on public.notifications(user_id, created_at desc);
create index notifications_rule on public.notifications(rule_id);

-- ============ Espejo de procesos vigentes (fuente oficial, solo lectura) ============
create table public.secop_processes (
  id text primary key,
  ref text, entity text, entity_nit text, entity_code text, portfolio_id text,
  department text, city text, title text, description text, phase text, state text,
  modality text, contract_type text, unspsc text, budget numeric,
  duration text, published_at timestamptz, deadline timestamptz,
  url text, awarded text, norm text not null default '',
  synced_at timestamptz not null default now()
);
create index secop_norm_trgm on public.secop_processes using gin (norm extensions.gin_trgm_ops);
create index secop_deadline on public.secop_processes(deadline);
create index secop_published on public.secop_processes(published_at desc);

-- ============ Casos de análisis ============
create table public.cases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  process_id text not null check (process_id ~ '^CO1\.REQ\.\d+$'),
  snapshot jsonb not null default '{}'::jsonb check (pg_column_size(snapshot) < 40000),
  status text not null default 'awaiting_documents' check (status in ('awaiting_documents','queued','reading','comparing','ready','attention','paused','discarded')),
  stage_note text not null default '' check (char_length(stage_note) <= 1000),
  origin text not null default 'manual' check (origin in ('manual','profile','alert')),
  affinity jsonb not null default '{}'::jsonb,
  initial_review jsonb not null default '{}'::jsonb,
  official_documents jsonb not null default '[]'::jsonb check (pg_column_size(official_documents) < 200000),
  attestations jsonb not null default '{}'::jsonb check (pg_column_size(attestations) < 4000),
  attempts integer not null default 0,
  queued_at timestamptz,
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, process_id)
);
create index cases_status on public.cases(status, queued_at);
create trigger cases_updated before update on public.cases for each row execute function public.set_updated_at();

create table public.case_documents (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('expediente','soporte')),
  doc_type text not null default 'other' check (doc_type in ('pliego','technical','study','schedule','format','adenda','questionnaire','other','support')),
  requirement_key text check (char_length(requirement_key) <= 200),
  filename text not null check (char_length(filename) between 1 and 255),
  mime text not null check (char_length(mime) <= 150),
  size_bytes integer not null check (size_bytes between 1 and 20971520),
  storage_path text not null,
  text_path text,
  pages integer,
  text_chars integer not null default 0,
  read_status text not null default 'read' check (read_status in ('read','partial','blocked')),
  created_at timestamptz not null default now()
);
create index case_documents_case on public.case_documents(case_id);
create index case_documents_user on public.case_documents(user_id);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  verdict text not null,
  viable boolean not null default false,
  score numeric,
  identified_score numeric,
  pending_pct numeric,
  coverage jsonb not null default '{}'::jsonb,
  summary text not null default '',
  requirements jsonb not null default '[]'::jsonb,
  sources jsonb not null default '[]'::jsonb,
  category_reviews jsonb not null default '[]'::jsonb,
  preparation jsonb not null default '[]'::jsonb,
  favorable jsonb not null default '[]'::jsonb,
  gaps jsonb not null default '[]'::jsonb,
  engine text not null default 'heuristic' check (engine in ('ai','heuristic','decision')),
  model text,
  profile_hash text,
  created_at timestamptz not null default now()
);
create index reports_case_created on public.reports(case_id, created_at desc);
create index reports_user on public.reports(user_id);

create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('continue','pause','discard')),
  reason text not null check (char_length(btrim(reason)) between 5 and 2000),
  created_at timestamptz not null default now()
);
create index decisions_case on public.decisions(case_id, created_at desc);
create index decisions_user on public.decisions(user_id);

-- ============ Configuración y límites (privado) ============
create table private.app_secrets (name text primary key, value text not null);
create table private.rate_limits (
  key text not null, bucket text not null, window_start timestamptz not null, hits integer not null default 0,
  primary key (key, bucket, window_start)
);
create table public.app_settings (id boolean primary key default true check (id), signup_open boolean not null default true, updated_at timestamptz not null default now());
insert into public.app_settings default values;
create table public.sync_runs (
  id bigint generated always as identity primary key,
  kind text not null, started_at timestamptz not null default now(), finished_at timestamptz,
  ok boolean, detail jsonb not null default '{}'::jsonb
);

-- ============ Límites por cuenta (no se pueden saltar desde el cliente) ============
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
    if n >= 10 then raise exception 'Tienes 10 análisis activos. Cierra o pausa alguno antes de abrir otro.' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'case_documents' then
    select count(*) into n from public.case_documents where case_id = new.case_id;
    if n >= 40 then raise exception 'Cada caso admite hasta 40 archivos.' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
create trigger saved_limit before insert on public.saved_processes for each row execute function public.enforce_limits();
create trigger rules_limit before insert on public.alert_rules for each row execute function public.enforce_limits();
create trigger cases_limit before insert on public.cases for each row execute function public.enforce_limits();
create trigger docs_limit before insert on public.case_documents for each row execute function public.enforce_limits();

-- Los campos que solo el servidor controla no se pueden alterar desde el cliente.
create or replace function public.guard_case_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select auth.role()) = 'authenticated' then
    if new.user_id <> old.user_id or new.process_id <> old.process_id or new.affinity <> old.affinity
       or new.initial_review <> old.initial_review or new.attempts <> old.attempts then
      raise exception 'Cambio no permitido' using errcode = '42501';
    end if;
    -- El usuario solo puede pedir cola, pausar o descartar; los estados de trabajo los pone el analizador.
    if new.status <> old.status and new.status not in ('queued','paused','discarded','awaiting_documents') then
      raise exception 'Estado no permitido' using errcode = '42501';
    end if;
    if old.status = 'discarded' and new.status <> 'discarded' then
      raise exception 'El caso fue cerrado como no viable por decisión empresarial.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger cases_guard before update on public.cases for each row execute function public.guard_case_update();

-- ============ RLS ============
alter table public.profiles enable row level security;
alter table public.saved_processes enable row level security;
alter table public.alert_rules enable row level security;
alter table public.notifications enable row level security;
alter table public.secop_processes enable row level security;
alter table public.cases enable row level security;
alter table public.case_documents enable row level security;
alter table public.reports enable row level security;
alter table public.decisions enable row level security;
alter table public.app_settings enable row level security;
alter table public.sync_runs enable row level security;

create policy own_profile_select on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy own_profile_insert on public.profiles for insert to authenticated with check (user_id = (select auth.uid()));
create policy own_profile_update on public.profiles for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy own_saved_all on public.saved_processes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rules_all on public.alert_rules for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy own_notif_select on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy own_notif_update on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_notif_delete on public.notifications for delete to authenticated using (user_id = (select auth.uid()));

create policy secop_read on public.secop_processes for select to authenticated using (true);

create policy own_cases_select on public.cases for select to authenticated using (user_id = (select auth.uid()));
create policy own_cases_update on public.cases for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy own_docs_select on public.case_documents for select to authenticated using (user_id = (select auth.uid()));
create policy own_docs_insert on public.case_documents for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.cases c where c.id = case_id and c.user_id = (select auth.uid()) and c.status <> 'discarded')
              and storage_path like ((select auth.uid())::text || '/%') and (text_path is null or text_path like ((select auth.uid())::text || '/%')));
create policy own_docs_delete on public.case_documents for delete to authenticated using (user_id = (select auth.uid()));

create policy own_reports_select on public.reports for select to authenticated using (user_id = (select auth.uid()));

create policy own_decisions_select on public.decisions for select to authenticated using (user_id = (select auth.uid()));
create policy settings_read on public.app_settings for select to anon, authenticated using (true);
create policy sync_runs_read on public.sync_runs for select to authenticated using (true);

-- Privilegios mínimos por tabla
revoke all on all tables in schema public from anon;
grant select on public.app_settings to anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke insert, update, delete on public.secop_processes, public.reports, public.sync_runs, public.app_settings from authenticated;
revoke insert on public.notifications from authenticated;
revoke delete on public.cases, public.decisions, public.profiles from authenticated;

-- Columnas que el cliente puede escribir. Lo demás solo lo cambian el servidor o las RPC.
revoke insert, update on public.cases from authenticated;
grant update (attestations) on public.cases to authenticated;
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
revoke update on public.case_documents from authenticated;
revoke insert on public.decisions from authenticated;
