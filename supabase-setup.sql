create table public.games (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  data jsonb not null,
  primary key (user_id, id)
);
alter table public.games enable row level security;
grant select, insert, update, delete on public.games to authenticated;
create policy "Users manage their own games" on public.games
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
