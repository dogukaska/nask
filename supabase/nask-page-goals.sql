-- Apply after nask-partitioned.sql. Older app versions keep using the original RPCs.
begin;

alter table public.nask_library_items drop constraint if exists nask_library_items_collection_check;
alter table public.nask_library_items add constraint nask_library_items_collection_check
  check (collection in ('books', 'owned', 'shelves', 'goals', 'page_goals'));

create or replace function public.nask_read_library_with_page_goals()
returns jsonb language sql stable security invoker set search_path = '' as $$
  with snapshot as (select public.nask_read_library() as value)
  select value || jsonb_build_object('library', (value->'library') || jsonb_build_object(
    'pageGoals', coalesce(
      (select jsonb_object_agg(item_key, i.value) from public.nask_library_items i
        where user_id=(select auth.uid()) and collection='page_goals'), '{}'::jsonb)
  )) from snapshot where value is not null;
$$;

create or replace function public.nask_write_library_with_page_goals(expected uuid, next_revision uuid, snapshot jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  targets jsonb := coalesce(snapshot->'pageGoals', '{}'::jsonb);
begin
  if jsonb_typeof(targets) is distinct from 'object' then raise exception 'Invalid page goals'; end if;
  if exists (select 1 from jsonb_each(targets) as g(key, value)
    where g.key !~ '^[0-9]{4}$' or g.value::text !~ '^[1-9][0-9]{0,6}$') then
    raise exception 'Invalid page goal';
  end if;

  if not public.nask_write_library(expected, next_revision, snapshot) then return false; end if;
  insert into public.nask_library_items(user_id, collection, item_key, ordinal, value)
    select uid, 'page_goals', g.key, 0, g.value from jsonb_each(targets) as g(key, value)
    on conflict(user_id, collection, item_key) do update set value=excluded.value
      where nask_library_items.value is distinct from excluded.value;
  delete from public.nask_library_items i
    where i.user_id=uid and i.collection='page_goals' and not (targets ? i.item_key);
  return true;
end;
$$;

revoke all on function public.nask_read_library_with_page_goals() from public, anon;
revoke all on function public.nask_write_library_with_page_goals(uuid,uuid,jsonb) from public, anon;
grant execute on function public.nask_read_library_with_page_goals() to authenticated;
grant execute on function public.nask_write_library_with_page_goals(uuid,uuid,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
