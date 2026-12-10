-- Optional migration: run after deploying a client that understands nask_read_library
-- and nask_write_library. Keep nask_libraries intact for recovery.
begin;
create table if not exists public.nask_library_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  collection text not null check (collection in ('books', 'owned', 'shelves', 'goals')),
  item_key text not null,
  ordinal integer not null check (ordinal >= 0),
  value jsonb not null,
  primary key (user_id, collection, item_key)
);
alter table public.nask_library_items enable row level security;
revoke all on public.nask_library_items from public, anon, authenticated;
grant select, insert, update, delete on public.nask_library_items to authenticated;
drop policy if exists nask_own_items on public.nask_library_items;
create policy nask_own_items on public.nask_library_items for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- A separate revision head ensures atomic reads and compare-and-swap writes.
create table if not exists public.nask_library_heads (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null
);
alter table public.nask_library_heads enable row level security;
revoke all on public.nask_library_heads from public, anon, authenticated;
grant select, insert, update on public.nask_library_heads to authenticated;
drop policy if exists nask_own_head on public.nask_library_heads;
create policy nask_own_head on public.nask_library_heads for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Once a user is partitioned, legacy clients must not silently overwrite stale snapshots.
-- Their normal sync error path keeps local data intact until the application is updated.
drop policy if exists nask_read_own_library on public.nask_libraries;
create policy nask_read_own_library on public.nask_libraries for select to authenticated
using (user_id = (select auth.uid()) and not exists (
  select 1 from public.nask_library_heads h where h.user_id = nask_libraries.user_id));
drop policy if exists nask_insert_own_library on public.nask_libraries;
create policy nask_insert_own_library on public.nask_libraries for insert to authenticated
with check (user_id = (select auth.uid()) and not exists (
  select 1 from public.nask_library_heads h where h.user_id = nask_libraries.user_id));
drop policy if exists nask_update_own_library on public.nask_libraries;
create policy nask_update_own_library on public.nask_libraries for update to authenticated
using (user_id = (select auth.uid()) and not exists (
  select 1 from public.nask_library_heads h where h.user_id = nask_libraries.user_id))
with check (user_id = (select auth.uid()) and not exists (
  select 1 from public.nask_library_heads h where h.user_id = nask_libraries.user_id));

create or replace function public.nask_read_library()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('revision', h.revision, 'library',
      jsonb_build_object('version', 1,
        'books', coalesce((select jsonb_agg(i.value order by i.ordinal) from public.nask_library_items i where i.user_id=h.user_id and i.collection='books'), '[]'::jsonb),
        'owned', coalesce((select jsonb_agg(i.value order by i.ordinal) from public.nask_library_items i where i.user_id=h.user_id and i.collection='owned'), '[]'::jsonb),
        'shelves', coalesce((select jsonb_agg(i.value order by i.ordinal) from public.nask_library_items i where i.user_id=h.user_id and i.collection='shelves'), '[]'::jsonb),
        'goals', coalesce((select jsonb_object_agg(i.item_key,i.value) from public.nask_library_items i where i.user_id=h.user_id and i.collection='goals'), '{}'::jsonb)))
      from public.nask_library_heads h where h.user_id=(select auth.uid())),
    (select jsonb_build_object('revision', l.revision, 'library', l.library) from public.nask_libraries l where l.user_id=(select auth.uid()))
  );
$$;

create or replace function public.nask_write_library(expected uuid, next_revision uuid, snapshot jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  current_revision uuid;
  group_name text;
begin
  if uid is null or next_revision is null then raise exception 'Authentication required'; end if;
  if snapshot->'version' is distinct from '1'::jsonb
    or jsonb_typeof(snapshot->'books') is distinct from 'array'
    or jsonb_typeof(snapshot->'owned') is distinct from 'array'
    or jsonb_typeof(snapshot->'shelves') is distinct from 'array'
    or jsonb_typeof(snapshot->'goals') is distinct from 'object'
    or octet_length(snapshot::text) > 250000000 then
      raise exception 'Invalid library';
  end if;
  -- Serialize first-write migration and later writes for this user.
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select revision into current_revision from public.nask_library_heads where user_id=uid for update;
  if not found then
    select revision into current_revision from public.nask_libraries where user_id=uid for update;
  end if;
  if current_revision is distinct from expected then return false; end if;
  insert into public.nask_library_heads(user_id,revision) values(uid,next_revision)
    on conflict(user_id) do update set revision=excluded.revision;
  foreach group_name in array array['books','owned','shelves'] loop
    if jsonb_array_length(snapshot->group_name) > 10000 then raise exception 'Too many records'; end if;
    insert into public.nask_library_items(user_id,collection,item_key,ordinal,value)
      select uid, group_name, case when group_name='shelves' then v#>>'{}' else v->>'id' end, (n-1)::integer, v
      from jsonb_array_elements(snapshot->group_name) with ordinality as a(v,n)
      on conflict(user_id,collection,item_key) do update set ordinal=excluded.ordinal,value=excluded.value
        where (nask_library_items.ordinal,nask_library_items.value) is distinct from (excluded.ordinal,excluded.value);
    delete from public.nask_library_items i where i.user_id=uid and i.collection=group_name
      and not exists (select 1 from jsonb_array_elements(snapshot->group_name) v
        where i.item_key=case when group_name='shelves' then v#>>'{}' else v->>'id' end);
  end loop;
  insert into public.nask_library_items(user_id,collection,item_key,ordinal,value)
    select uid,'goals',g.key,0,g.value from jsonb_each(snapshot->'goals') as g(key,value)
    on conflict(user_id,collection,item_key) do update set value=excluded.value
      where nask_library_items.value is distinct from excluded.value;
  delete from public.nask_library_items i where i.user_id=uid and i.collection='goals' and not (snapshot->'goals' ? i.item_key);
  return true;
end;
$$;
revoke all on function public.nask_read_library() from public, anon;
revoke all on function public.nask_write_library(uuid,uuid,jsonb) from public, anon;
grant execute on function public.nask_read_library() to authenticated;
grant execute on function public.nask_write_library(uuid,uuid,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
