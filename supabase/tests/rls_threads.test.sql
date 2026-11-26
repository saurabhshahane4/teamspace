-- AC-21: thread replies are visible only to people who can see the parent channel
-- (docs/data-model.md §6: the message policy covers replies; docs/trd.md §5.3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

create temp table ids on commit drop as
select 'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'c0000000-0000-4000-8000-000000000001'::uuid as general,
       'c0000000-0000-4000-8000-000000000002'::uuid as finance,
       'c0000000-0000-4000-8000-000000000003'::uuid as project_x;
grant select on ids to authenticated;

-- A parent and a reply in each channel, posted through post_message.
create temp table parents on commit drop as
select 'general' as ch, ((public.post_message((select priya from ids), (select general from ids), null, 'g parent', gen_random_uuid())) -> 'message' ->> 'id')::uuid as id
union all
select 'finance', ((public.post_message((select vikram from ids), (select finance from ids), null, 'f parent', gen_random_uuid())) -> 'message' ->> 'id')::uuid
union all
select 'project-x', ((public.post_message((select priya from ids), (select project_x from ids), null, 'p parent', gen_random_uuid())) -> 'message' ->> 'id')::uuid;
grant select on parents to authenticated;

select public.post_message((select vikram from ids), (select general from ids), (select id from parents where ch = 'general'), 'g reply', gen_random_uuid());
select public.post_message((select vikram from ids), (select finance from ids), (select id from parents where ch = 'finance'), 'f reply', gen_random_uuid());
select public.post_message((select priya from ids), (select project_x from ids), (select id from parents where ch = 'project-x'), 'p reply', gen_random_uuid());

select is((select count(*)::int from public.message where parent_id is not null and body in ('g reply', 'f reply', 'p reply')), 3,
  'three replies exist');

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Priya (member): #general and #project-x replies, none of #finance
select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select count(*)::int from public.message where parent_id = (select id from parents where ch = 'finance')), 0,
  'AC-21 · Priya reads 0 replies in #finance');
select is((select count(*)::int from public.message where parent_id = (select id from parents where ch = 'general')), 1,
  'AC-21 · Priya reads the reply in #general');
reset role;

-- Arjun (admin, not joined to #finance): no replies there
select pg_temp.act_as('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*)::int from public.message where parent_id = (select id from parents where ch = 'finance')), 0,
  'AC-21 · Arjun (not joined) reads 0 replies in #finance');
reset role;

-- Meera (guest in #project-x): no replies in #general, reads #project-x
select pg_temp.act_as('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select count(*)::int from public.message where parent_id = (select id from parents where ch = 'general')), 0,
  'AC-21 · Meera (guest) reads 0 replies in #general');
select is((select count(*)::int from public.message where parent_id = (select id from parents where ch = 'project-x')), 1,
  'AC-21 · Meera reads the reply in #project-x');
reset role;

-- Vikram (member of #finance): reads the #finance reply
select pg_temp.act_as('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select is((select count(*)::int from public.message where parent_id = (select id from parents where ch = 'finance')), 1,
  'AC-21 · Vikram reads the reply in #finance');
reset role;

-- Anonymous: nothing
set local role anon;
select throws_ok($$ select count(*) from public.message $$, '42501', null, 'AC-21 · anon reads no replies');
reset role;

select * from finish();
rollback;
