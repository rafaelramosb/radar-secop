-- Radar SECOP · resúmenes detallados (exigencias con literales) superan 30 KB en pliegos largos.
alter table public.case_documents drop constraint if exists case_documents_summary_check;
alter table public.case_documents add constraint case_documents_summary_check check (pg_column_size(summary) < 200000);
