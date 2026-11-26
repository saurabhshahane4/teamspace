-- mention_candidates (docs/data-model.md §5 read helpers; AC-21, AC-22): channel members whose name
-- starts with the prefix, at most 8, read as the caller (security invoker, so RLS applies).
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select has_function('public', 'mention_candidates', array['uuid', 'text'], 'mention_candidates exists');

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Ten extra members of #general, all named "Zed …", to check the limit
insert into auth.users (id, aud, role, email)
select gen_random_uuid(), 'authenticated', 'authenticated', format('zed%s-s5@example.test', i)
  from generate_series(1, 10) i;
insert into public.profile (id, display_name, avatar_color)
select id, 'Zed ' || split_part(email, '@', 1), 1 from auth.users where email like 'zed%-s5@example.test';
insert into public.workspace_member (workspace_id, user_id, role)
select 'b0000000-0000-4000-8000-000000000001', id, 'member' from auth.users where email like 'zed%-s5@example.test';
insert into public.channel_member (channel_id, user_id, workspace_id)
select 'c0000000-0000-4000-8000-000000000001', id, 'b0000000-0000-4000-8000-000000000001' from auth.users where email like 'zed%-s5@example.test';

-- Vikram in #general
select pg_temp.act_as('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select results_eq(
  $$ select display_name from public.mention_candidates('c0000000-0000-4000-8000-000000000001', 'pr') $$,
  array['Priya'], 'AC-22 · "pr" in #general returns Priya');
select results_eq(
  $$ select display_name from public.mention_candidates('c0000000-0000-4000-8000-000000000001', 'PR') $$,
  array['Priya'], 'AC-22 · the prefix match ignores case');
select is_empty(
  $$ select 1 from public.mention_candidates('c0000000-0000-4000-8000-000000000001', 'me') $$,
  'AC-21 · Meera (guest, not in #general) is never a candidate there');
select is(
  (select count(*)::int from public.mention_candidates('c0000000-0000-4000-8000-000000000001', 'z')), 8,
  'AC-22 · at most 8 candidates');
select is_empty(
  $$ select 1 from public.mention_candidates('c0000000-0000-4000-8000-000000000001', '%') $$,
  'AC-22 · % in the prefix is matched literally');
reset role;

-- Priya can't read #finance: no candidates there, Vikram included
select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is_empty(
  $$ select 1 from public.mention_candidates('c0000000-0000-4000-8000-000000000002', '') $$,
  'AC-21 · a caller who can''t read the channel gets 0 candidates');
reset role;

-- Meera in #project-x sees Priya
select pg_temp.act_as('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select results_eq(
  $$ select display_name from public.mention_candidates('c0000000-0000-4000-8000-000000000003', 'p') $$,
  array['Priya'], 'AC-22 · Meera (guest) can mention Priya in #project-x');
reset role;

select * from finish();
rollback;
