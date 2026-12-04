-- Wavo Recap: immutable annual snapshots plus a single shared configuration row.
-- The recap tables are self-contained. Cloud listening data additionally needs
-- the earlier Wavo Cloud migration (wavo_play_events); without it, recaps fall
-- back to locally stored listening history.

begin;

do $$
begin
  if to_regclass('public.wavo_play_events') is null then
    raise notice 'wavo_play_events is missing; recap snapshots will use local listening history until the Wavo Cloud migration is applied';
  end if;
end;
$$;

create table if not exists public.wavo_recap_snapshots (
  user_id uuid not null references auth.users(id) on delete cascade,
  year integer not null check (year between 2000 and 2100),
  snapshot jsonb not null,
  generated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, year),
  constraint wavo_recap_snapshot_size check (octet_length(snapshot::text) <= 200000)
);
create index if not exists wavo_recap_snapshots_user_year
  on public.wavo_recap_snapshots (user_id, year desc);

alter table public.wavo_recap_snapshots enable row level security;
revoke all on public.wavo_recap_snapshots from anon;
drop policy if exists "Owners read recap snapshots" on public.wavo_recap_snapshots;
create policy "Owners read recap snapshots" on public.wavo_recap_snapshots
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Owners insert recap snapshots" on public.wavo_recap_snapshots;
create policy "Owners insert recap snapshots" on public.wavo_recap_snapshots
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "Owners update recap snapshots" on public.wavo_recap_snapshots;
create policy "Owners update recap snapshots" on public.wavo_recap_snapshots
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists "Owners delete recap snapshots" on public.wavo_recap_snapshots;
create policy "Owners delete recap snapshots" on public.wavo_recap_snapshots
  for delete to authenticated using (user_id = (select auth.uid()));
grant select, insert, update, delete on public.wavo_recap_snapshots to authenticated;

create table if not exists public.wavo_recap_config (
  id text primary key default 'global' check (id = 'global'),
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  constraint wavo_recap_config_size check (octet_length(config::text) <= 50000)
);

alter table public.wavo_recap_config enable row level security;
revoke all on public.wavo_recap_config from anon;
drop policy if exists "Everyone reads recap configuration" on public.wavo_recap_config;
create policy "Everyone reads recap configuration" on public.wavo_recap_config
  for select to anon, authenticated using (true);
drop policy if exists "Admins insert recap configuration" on public.wavo_recap_config;
create policy "Admins insert recap configuration" on public.wavo_recap_config
  for insert to authenticated with check (
    coalesce((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
    or coalesce(((select auth.jwt() -> 'app_metadata' ->> 'recap_admin'))::boolean, false)
  );
drop policy if exists "Admins update recap configuration" on public.wavo_recap_config;
create policy "Admins update recap configuration" on public.wavo_recap_config
  for update to authenticated
  using (
    coalesce((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
    or coalesce(((select auth.jwt() -> 'app_metadata' ->> 'recap_admin'))::boolean, false)
  )
  with check (
    coalesce((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
    or coalesce(((select auth.jwt() -> 'app_metadata' ->> 'recap_admin'))::boolean, false)
  );
grant select on public.wavo_recap_config to anon, authenticated;
grant insert, update on public.wavo_recap_config to authenticated;

insert into public.wavo_recap_config (id, config)
values ('global', '{}'::jsonb)
on conflict (id) do nothing;

commit;
