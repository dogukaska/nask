begin;

create table if not exists public.nask_libraries (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null,
  library jsonb not null,
  constraint nask_library_format check ((
    jsonb_typeof(library) = 'object'
    and library -> 'version' = '1'::jsonb
    and jsonb_typeof(library -> 'books') = 'array'
    and jsonb_typeof(library -> 'goals') = 'object'
    and octet_length(library::text) <= 15000000
  ) is true)
);

alter table public.nask_libraries enable row level security;
revoke all on public.nask_libraries from public, anon, authenticated;
grant select, insert, update on public.nask_libraries to authenticated;

drop policy if exists nask_read_own_library on public.nask_libraries;
create policy nask_read_own_library on public.nask_libraries
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists nask_insert_own_library on public.nask_libraries;
create policy nask_insert_own_library on public.nask_libraries
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists nask_update_own_library on public.nask_libraries;
create policy nask_update_own_library on public.nask_libraries
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

notify pgrst, 'reload schema';

commit;
