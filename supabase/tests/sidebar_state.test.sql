-- sidebar_state (docs/data-model.md §5, read helpers; AC-12): the caller's channels, under RLS.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select results_eq($$ select name from public.sidebar_state('b0000000-0000-4000-8000-000000000001') order by name $$,
  array['general', 'project-x'], 'AC-12 · Priya''s sidebar lists #general and #project-x, not #finance');
select is((select visibility::text from public.sidebar_state('b0000000-0000-4000-8000-000000000001') where name = 'project-x'),
  'private', 'AC-12 · the sidebar marks #project-x private');
reset role;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select results_eq($$ select name from public.sidebar_state('b0000000-0000-4000-8000-000000000001') $$,
  array['project-x'], 'AC-12 · Meera''s sidebar lists #project-x only');
reset role;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select results_eq($$ select name from public.sidebar_state('b0000000-0000-4000-8000-000000000001') order by name $$,
  array['finance', 'general'], 'AC-12 · Vikram''s sidebar lists #finance and #general');
reset role;

-- Not callable signed out
set local role anon;
select throws_ok($$ select * from public.sidebar_state('b0000000-0000-4000-8000-000000000001') $$, '42501', null,
  'anon cannot call sidebar_state');
reset role;

select * from finish();
rollback;
