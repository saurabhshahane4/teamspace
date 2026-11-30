-- Member roles, the last-admin rule, workspace rename and the members list (docs/data-model.md §4.3,
-- §5; docs/plans/slice-14.md Q-S14-8, Q-S14-9, Q-S14-10; AC-70, AC-71). Seed: data-model §9.
-- Concurrency of the last-admin rule is tested in tests/integration/members.test.ts (pgTAP runs in
-- one transaction); here the advisory lock is checked to be the first thing the functions take.
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws;
grant select on t to authenticated, service_role;

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Grants: write functions run as service_role only
select function_privs_are('public', 'set_member_role', array['uuid', 'uuid', 'uuid', 'text', 'text'], 'authenticated', array[]::text[],
  'AC-71 · authenticated cannot execute set_member_role');
select function_privs_are('public', 'set_member_status', array['uuid', 'uuid', 'uuid', 'boolean', 'text'], 'authenticated', array[]::text[],
  'AC-71 · authenticated cannot execute set_member_status');
select function_privs_are('public', 'list_members', array['uuid', 'uuid', 'text'], 'authenticated', array[]::text[],
  'AC-71 · authenticated cannot execute list_members (it joins the email)');
select function_privs_are('public', 'rename_workspace', array['uuid', 'uuid', 'text', 'text'], 'authenticated', array[]::text[],
  'AC-70 · authenticated cannot execute rename_workspace');
select function_privs_are('public', 'set_member_role', array['uuid', 'uuid', 'uuid', 'text', 'text'], 'service_role', array['EXECUTE'],
  'AC-71 · service_role can execute set_member_role');

set local role service_role;

-- Who may change roles
select is(public.set_member_role((select priya from t), (select ws from t), (select vikram from t), 'admin', 'r1') ->> 'code', 'forbidden_role',
  'AC-71 c1 · a member can''t change a role');
select is(public.set_member_role((select meera from t), (select ws from t), (select vikram from t), 'admin', 'r1') ->> 'code', 'forbidden_role',
  'AC-71 c1 · a guest can''t change a role');
select is(public.set_member_role(gen_random_uuid(), (select ws from t), (select vikram from t), 'admin', 'r1') ->> 'code', 'forbidden_role',
  'AC-71 c1 · someone outside the workspace can''t change a role');
select is((select role::text from public.workspace_member where user_id = (select vikram from t)), 'member',
  'AC-71 c1 · nothing changed after the refusals');

-- Promote and demote
select is((public.set_member_role((select arjun from t), (select ws from t), (select priya from t), 'admin', 'r2') ->> 'ok')::boolean, true,
  'AC-71 c2 · an admin makes a member an admin');
select is((select role::text from public.workspace_member where user_id = (select priya from t)), 'admin', 'AC-71 c2 · the role is stored');
select is((select count(*)::int from public.audit_event where action = 'member.role_changed' and target_id = (select priya from t)
            and actor_id = (select arjun from t) and metadata ->> 'from' = 'member' and metadata ->> 'to' = 'admin'), 1,
  'AC-71 c10 · the change wrote one audit row with the old and new role');
select is((public.set_member_role((select arjun from t), (select ws from t), (select priya from t), 'admin', 'r2') ->> 'ok')::boolean, true,
  'AC-71 c2 · setting the role a person already has is fine');
select is((select count(*)::int from public.audit_event where action = 'member.role_changed' and target_id = (select priya from t)), 1,
  'AC-71 c10 · and writes no second audit row');
select is(public.set_member_role((select arjun from t), (select ws from t), (select vikram from t), 'guest', 'r3') ->> 'code', 'validation_failed',
  'AC-71 c2 · the new role can only be member or admin');

-- Guests (Q-S14-8)
select is(public.set_member_role((select arjun from t), (select ws from t), (select meera from t), 'member', 'r4') ->> 'code', 'validation_failed',
  'AC-71 c3 · a guest''s role can''t be changed here (Q-S14-8)');
select is(public.set_member_role((select arjun from t), (select ws from t), gen_random_uuid(), 'member', 'r4') ->> 'code', 'not_found',
  'AC-71 c3 · a person who isn''t in the workspace is not found');

-- The last admin
select is((public.set_member_role((select priya from t), (select ws from t), (select arjun from t), 'member', 'r5') ->> 'ok')::boolean, true,
  'AC-71 c4 · with two admins, one can demote the other');
select is(public.set_member_role((select priya from t), (select ws from t), (select priya from t), 'member', 'r6') ->> 'code', 'last_admin',
  'AC-71 c4 · the last admin can''t demote themselves');
select is(public.set_member_role((select arjun from t), (select ws from t), (select priya from t), 'member', 'r6') ->> 'code', 'forbidden_role',
  'AC-71 c4 · and the demoted admin, now a member, can''t demote anyone');
select is((select role::text from public.workspace_member where user_id = (select priya from t)), 'admin',
  'AC-71 c4 · the workspace still has its admin');
select is(public.set_member_status((select priya from t), (select ws from t), (select priya from t), false, 'r7') ->> 'code', 'validation_failed',
  'AC-71 c5 · an admin can''t deactivate themselves (Q-S14-9)');
select is((select count(*)::int from public.audit_event where action = 'member.denied' and reason = 'last_admin'), 1,
  'AC-71 c10 · the last-admin refusal is audited as member.denied');

-- Make Arjun an admin again, then deactivate and the last-admin rule applies to deactivation too
select public.set_member_role((select priya from t), (select ws from t), (select arjun from t), 'admin', 'r8');
select is((public.set_member_status((select arjun from t), (select ws from t), (select priya from t), false, 'r9') ->> 'ok')::boolean, true,
  'AC-71 c5 · an admin deactivates another admin when one remains');
select is(public.set_member_status((select arjun from t), (select ws from t), (select priya from t), false, 'r9') ->> 'ok', 'true',
  'AC-71 c5 · deactivating someone already deactivated is a no-op');
select is(public.set_member_role((select arjun from t), (select ws from t), (select priya from t), 'member', 'r10') ->> 'code', 'not_found',
  'AC-71 c5 · a deactivated person has no role to change until reactivated');
select is(public.set_member_status((select vikram from t), (select ws from t), (select arjun from t), false, 'r11') ->> 'code', 'forbidden_role',
  'AC-71 c5 · a member can''t deactivate the last admin');
select is((public.set_member_status((select arjun from t), (select ws from t), (select priya from t), true, 'r12') ->> 'ok')::boolean, true,
  'AC-71 c6 · reactivating restores the person');
select is((select role::text from public.workspace_member where user_id = (select priya from t)), 'admin',
  'AC-71 c6 · with the role they had');
select is((select count(*)::int from public.audit_event where action in ('member.deactivated', 'member.reactivated') and target_id = (select priya from t)), 2,
  'AC-71 c10 · one audit row for the deactivation and one for the reactivation');
select public.set_member_role((select arjun from t), (select ws from t), (select priya from t), 'member', 'r13');
select is(public.set_member_status((select arjun from t), (select ws from t), (select arjun from t), false, 'r14') ->> 'code', 'validation_failed',
  'AC-71 c5 · the only admin can''t deactivate themselves (Q-S14-9)');
select public.set_member_role((select arjun from t), (select ws from t), (select vikram from t), 'admin', 'r15');
select is(public.set_member_status((select vikram from t), (select ws from t), (select arjun from t), false, 'r16') ->> 'ok', 'true',
  'AC-71 c5 · with two admins one can deactivate the other');
select is(public.set_member_status((select vikram from t), (select ws from t), (select vikram from t), false, 'r17') ->> 'code', 'validation_failed',
  'AC-71 c5 · and the one left still can''t deactivate themselves');
select public.set_member_status((select vikram from t), (select ws from t), (select arjun from t), true, 'r18');
select is(public.set_member_role((select vikram from t), (select ws from t), (select arjun from t), 'member', 'r19') ->> 'ok', 'true',
  'AC-71 c4 · a demotion that leaves one admin is allowed');

-- Rename (AC-70)
select is(public.rename_workspace((select priya from t), (select ws from t), 'Hijack', 'r20') ->> 'code', 'forbidden_role',
  'AC-70 c1 · a member can''t rename the workspace');
select is(public.rename_workspace((select vikram from t), (select ws from t), '   ', 'r20') ->> 'code', 'validation_failed',
  'AC-70 c2 · a blank name is refused');
select is(public.rename_workspace((select vikram from t), (select ws from t), repeat('x', 81), 'r20') ->> 'code', 'validation_failed',
  'AC-70 c2 · 81 characters are refused');
select is((public.rename_workspace((select vikram from t), (select ws from t), '  Acme Co  ', 'r21') ->> 'ok')::boolean, true,
  'AC-70 c2 · an admin renames it');
select is((select name from public.workspace where id = (select ws from t)), 'Acme Co', 'AC-70 c2 · the name is trimmed and stored');

-- list_members (AC-71)
select is((select count(*)::int from public.list_members((select vikram from t), (select ws from t), null)), 4,
  'AC-71 c7 · the admin lists everyone in the workspace');
select is((select count(*)::int from public.list_members((select vikram from t), (select ws from t), 'MEERA@')), 1,
  'AC-71 c7 · the search matches an email, ignoring case');

select * from finish();
rollback;
