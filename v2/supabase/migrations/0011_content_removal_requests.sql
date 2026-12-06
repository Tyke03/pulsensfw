-- 0011_content_removal_requests.sql
-- Content removal & DMCA intake (Priority 1, /content-removal lane).
-- One row per submitted request (tracks: copyright / performer / brand).
-- Server-only writes through SUPABASE_SERVICE_ROLE_KEY: RLS enabled with
-- zero policies and no anon/authenticated grants (same posture as
-- search_events in 0010). The ticket id is returned on screen immediately;
-- no outbound email is required. PII is limited to what the statutory
-- notice fields need; the request IP is stored only as a truncated SHA-256
-- hash for abuse control, never in plaintext.

create table if not exists public.content_removal_requests (
  id bigint generated always as identity primary key,
  ticket_id text not null unique,
  track text not null check (track in ('copyright', 'performer', 'brand')),
  contact_name text not null,
  contact_email text not null,
  site_urls text[] not null default '{}',
  payload jsonb not null,
  ip_hash text,
  status text not null default 'open',
  created_at timestamptz not null default now()
);

create index if not exists idx_content_removal_requests_created_at
  on public.content_removal_requests (created_at desc);
create index if not exists idx_content_removal_requests_track
  on public.content_removal_requests (track);

alter table public.content_removal_requests enable row level security;

revoke all on public.content_removal_requests from anon, authenticated;

do $$ begin
  if not exists (
    select 1 from pg_tables
    where schemaname = 'public' and tablename = 'content_removal_requests'
  ) then
    raise notice 'content_removal_requests missing after create — aborting';
  end if;
end $$;
