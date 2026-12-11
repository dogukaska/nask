-- Independent from all book records.
create table if not exists public.nask_media_archives (
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision uuid not null,
 archive jsonb not null check (jsonb_typeof(archive)='object' and archive->>'version'='1' and jsonb_typeof(archive->'items')='array')
);
alter table public.nask_media_archives enable row level security;
revoke all on public.nask_media_archives from public, anon, authenticated;
grant select, insert, update on public.nask_media_archives to authenticated;
create policy nask_media_select on public.nask_media_archives for select to authenticated using (user_id=(select auth.uid()));
create policy nask_media_insert on public.nask_media_archives for insert to authenticated with check (user_id=(select auth.uid()));
create policy nask_media_update on public.nask_media_archives for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
