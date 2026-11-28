-- RLS on reaction (docs/data-model.md §6; docs/plans/slice-8.md §3.1): whoever can read the channel
-- reads who reacted; nobody writes directly.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'c0000000-0000-4000-8000-000000000001'::uuid as general,
       'c0000000-0000-4000-8000-000000000002'::uuid as finance,
       'c0000000-0000-4000-8000-000000000003'::uuid as project_x;
grant select on t to authenticated, service_role;

-- A reaction in each of #general (public), #finance (private, Vikram) and #project-x (private, Priya and guest Meera)
set local role service_role;
create temp table m on commit drop as
select ((public.post_message((select priya from t), (select general from t), null, 'g', gen_random_uuid())) -> 'message' ->> 'id')::uuid as g,
       ((public.post_message((select vikram from t), (select finance from t), null, 'f', gen_random_uuid())) -> 'message' ->> 'id')::uuid as f,
       ((public.post_message((select priya from t), (select project_x from t), null, 'p', gen_random_uuid())) -> 'message' ->> 'id')::uuid as p;
grant select on m to authenticated;
select public.add_reaction((select vikram from t), (select g from m), '👍');
select public.add_reaction((select vikram from t), (select f from m), '👍');
select public.add_reaction((select priya from t), (select p from m), '👍');
reset role;

create function pg_temp.seen(p_message uuid) returns int language sql as $$
  select count(*)::int from public.reaction where message_id = p_message;
$$;
grant execute on function pg_temp.seen(uuid) to authenticated;

-- a channel member reads
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.seen((select g from m)), 1, 'AC-46 · a member of a public channel reads its reactions');
select is(pg_temp.seen((select p from m)), 1, 'AC-46 · a member of a private channel reads its reactions');
select is(pg_temp.seen((select f from m)), 0, 'AC-46 · a non-member of a private channel reads none');
reset role;

-- an admin outside the private channel
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is(pg_temp.seen((select g from m)), 1, 'AC-46 · an admin reads reactions in a public channel');
select is(pg_temp.seen((select f from m)), 0, 'AC-46 · an admin outside a private channel reads none');
reset role;

-- the invited guest, and a guest outside the channel
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is(pg_temp.seen((select p from m)), 1, 'AC-46 · an invited guest reads reactions in their channel');
select is(pg_temp.seen((select g from m)), 0, 'AC-46 · a guest reads none in a channel they aren''t in (AC-09, AC-37)');
select throws_ok($$ insert into public.reaction (message_id, user_id, emoji, channel_id)
                   values ((select p from m), (select meera from t), '🎉', (select project_x from t)) $$, '42501', null,
  'AC-46 · a member can''t insert a reaction directly (writes go through /api)');
reset role;

select pg_temp.act_as(gen_random_uuid());
set local role authenticated;
select is(pg_temp.seen((select g from m)), 0, 'AC-46 · someone outside the workspace reads none');
reset role;

select * from finish();
rollback;
