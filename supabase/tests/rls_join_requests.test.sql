-- RLS on join_request (docs/data-model.md §6; docs/plans/slice-7.md Q-S7-1): the requester, or a member of the
-- channel whose workspace role isn't guest.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Vikram asks to join #project-x (Priya and Meera, a guest)
create temp table t on commit drop as
select (public.request_join('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000003')
          -> 'joinRequest' ->> 'id')::uuid as req;
grant select on t to authenticated;

create function pg_temp.visible() returns int language sql as $$
  select count(*)::int from public.join_request where id = (select req from t);
$$;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is(pg_temp.visible(), 1, 'AC-33 · Priya, a channel member, reads the channel''s request');
select throws_ok($$ update public.join_request set status = 'approved' where id = (select req from t) $$, '42501', null,
  'AC-33 · a channel member can''t update a request directly (writes go through /api)');
reset role;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select is(pg_temp.visible(), 1, 'AC-32 · Vikram reads his own request');
select throws_ok($$ insert into public.join_request (channel_id, workspace_id, requester_id)
                   values ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
                           'a0000000-0000-4000-8000-000000000004') $$, '42501', null,
  'AC-32 · a member can''t insert a request directly');
reset role;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is(pg_temp.visible(), 0, 'AC-33 · Arjun, an admin outside the channel, reads none');
reset role;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is(pg_temp.visible(), 0, 'AC-33 · Meera, a guest in the channel, reads none (Q-S7-1, AC-09)');
reset role;

select pg_temp.act_as(gen_random_uuid());
set local role authenticated;
select is(pg_temp.visible(), 0, 'AC-33 · someone outside the workspace reads none');
reset role;

select * from finish();
rollback;
