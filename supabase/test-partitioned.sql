\set ON_ERROR_STOP on
create schema auth;
create role anon;
create role authenticated;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
insert into auth.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
\ir nask-libraries.sql
\ir nask-partitioned.sql
\ir nask-media.sql
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
insert into public.nask_media_archives values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','{"version":1,"items":[]}');
insert into public.nask_libraries values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003',
  '{"version":1,"books":[{"id":"old"}],"goals":{},"owned":[],"shelves":[]}');
do $$
declare
  snapshot jsonb := '{"version":1,"books":[{"id":"new"}],"goals":{"2026":10},"owned":[],"shelves":["A"]}';
begin
  if public.nask_read_library()->'library'->'books'->0->>'id' <> 'old' then raise exception 'Legacy read failed'; end if;
  if not public.nask_write_library('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004',snapshot) then raise exception 'Migration failed'; end if;
  if public.nask_read_library()->'library' is distinct from snapshot then raise exception 'Snapshot mismatch'; end if;
  if exists(select 1 from public.nask_libraries) then raise exception 'Legacy client can read stale snapshot'; end if;
  update public.nask_libraries set library = snapshot;
  if found then raise exception 'Legacy client can overwrite snapshot'; end if;
  if public.nask_write_library('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000005',snapshot) then raise exception 'Stale write accepted'; end if;
  if not public.nask_write_library('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000005','{"version":1,"books":[],"goals":{},"owned":[],"shelves":[]}') then raise exception 'Delete failed'; end if;
  if jsonb_array_length(public.nask_read_library()->'library'->'books') <> 0 then raise exception 'Delete not reflected'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ begin
  if public.nask_read_library() is not null or exists(select 1 from public.nask_library_items) or exists(select 1 from public.nask_library_heads) then raise exception 'RLS leak'; end if;
  if exists(select 1 from public.nask_media_archives) then raise exception 'Media RLS leak'; end if;
  update public.nask_media_archives set archive='{"version":1,"items":[{"id":"unauthorized"}]}';
  if found then raise exception 'Media cross-account write accepted'; end if;
  begin
    insert into public.nask_media_archives values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','{"version":1,"items":[]}');
    raise exception 'Media cross-account insert accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
