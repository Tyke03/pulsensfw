-- 0012_search_events_clicks.sql
-- DEC-20261206-01 - search_events click and rank capture.
--
-- One row per served search, keyed by a server-generated search_id. A click is
-- attached by updating that row once (first click wins). `surface` separates
-- the header suggestion feed from the /search results page; `rank` is the
-- 1-based index in the returned hits array.
--
-- Additive and nullable-by-default: old rows get a fresh uuid and the 'suggest'
-- surface (they came from /api/search), and code that does not know the new
-- columns keeps inserting and reading the old five.

alter table public.search_events
  add column if not exists search_id uuid not null default gen_random_uuid(),
  add column if not exists surface text not null default 'suggest',
  add column if not exists clicked_slug text,
  add column if not exists rank integer;

create unique index if not exists uq_search_events_search_id
  on public.search_events (search_id);

do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'search_events_surface_check'
  ) then
    alter table public.search_events
      add constraint search_events_surface_check
      check (surface in ('suggest', 'results'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'search_events_rank_check'
  ) then
    alter table public.search_events
      add constraint search_events_rank_check
      check (rank is null or rank between 1 and 100);
  end if;
end $$;

comment on column public.search_events.search_id is
  'DEC-20261206-01: opaque per-search key returned to the client; clicks update this row.';
comment on column public.search_events.surface is
  'DEC-20261206-01: suggest (header feed) or results (/search page).';
comment on column public.search_events.clicked_slug is
  'DEC-20261206-01: first clicked result slug, null when nothing was clicked.';
comment on column public.search_events.rank is
  'DEC-20261206-01: 1-based index of the clicked result in the returned hits array.';
