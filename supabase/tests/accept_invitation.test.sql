-- accept_invitation and lookup_invitation (docs/data-model.md §4.10, §5; docs/api.md §3.6; ADR-0009;
-- docs/plans/slice-4.md PR 2 tasks 2.6, 2.7). Expired → invitation_expired; used, revoked or unknown →
-- invitation_not_found; the accepting user's email must be the invited one (AC-38: no second account).
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

select has_function('public', 'accept_invitation', array['uuid', 'bytea', 'text'],
  'accept_invitation(user, token_hash, request_id) exists');
select has_function('public', 'lookup_invitation', array['bytea'], 'lookup_invitation(token_hash) exists');

-- New accounts, made the way the accept route makes them (auth user, then profile)
insert into auth.users (id, aud, role, email) values
  ('d0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'ann-s4@example.test'),
  ('d0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'gus-s4@example.test'),
  ('d0000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'dana-s4@example.test'),
  ('d0000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'eve-s4@example.test'),
  ('d0000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'fay-s4@example.test');
insert into public.profile (id, display_name, avatar_color) values
  ('d0000000-0000-4000-8000-000000000001', 'Ann', 1),
  ('d0000000-0000-4000-8000-000000000002', 'Gus', 2),
  ('d0000000-0000-4000-8000-000000000003', 'Dana', 3),
  ('d0000000-0000-4000-8000-000000000004', 'Eve', 4),
  ('d0000000-0000-4000-8000-000000000005', 'Fay', 5);

-- Lookup before accepting (signed-out SCR-14)
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'ann-s4@example.test', 'member', null, sha256('acc-ann'::bytea), null);
select is(public.lookup_invitation(sha256('acc-ann'::bytea)),
  '{"ok": true, "workspaceName": "Acme", "role": "member", "email": "ann-s4@example.test", "accountExists": true}'::jsonb,
  'AC-28 · lookup returns the workspace, role and email');
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'nobody-yet-s4@example.test', 'member', null, sha256('acc-nobody'::bytea), null);
select is(public.lookup_invitation(sha256('acc-nobody'::bytea)) ->> 'accountExists', 'false',
  'AC-38 · lookup says no account exists for a new email');
select is(public.lookup_invitation(sha256('acc-unknown'::bytea)),
  '{"ok": false, "code": "invitation_not_found"}'::jsonb, 'AC-28 · lookup of an unknown token returns invitation_not_found');

-- Ann accepts a member invitation
create temp table a on commit drop as
select public.accept_invitation('d0000000-0000-4000-8000-000000000001', sha256('acc-ann'::bytea), 'req-acc') as res;
select is((select res ->> 'ok' from a), 'true', 'AC-28 · Ann accepts');
select is((select res ->> 'workspaceId' from a), 'b0000000-0000-4000-8000-000000000001',
  'AC-28 · the result names the workspace');
select is((select role::text from public.workspace_member
            where workspace_id = 'b0000000-0000-4000-8000-000000000001' and user_id = 'd0000000-0000-4000-8000-000000000001'),
  'member', 'AC-28 · accepting adds a member with the invited role');
select is((select status::text || ':' || (accepted_at is not null)::text from public.invitation
            where token_hash = sha256('acc-ann'::bytea)),
  'accepted:true', 'AC-28 · the invitation is marked accepted');
select is((select last_workspace_id from public.profile where id = 'd0000000-0000-4000-8000-000000000001'),
  'b0000000-0000-4000-8000-000000000001'::uuid, 'AC-03 · accepting sets last_workspace_id');
select is((select count(*)::int from public.audit_event
            where action = 'invitation.accepted' and actor_id = 'd0000000-0000-4000-8000-000000000001'
              and request_id = 'req-acc' and outcome = 'allowed'),
  1, 'AC-28 · accepting writes one invitation.accepted audit row');
select is(public.accept_invitation('d0000000-0000-4000-8000-000000000001', sha256('acc-ann'::bytea), null),
  '{"ok": false, "code": "invitation_not_found"}'::jsonb, 'AC-38 · a used token returns invitation_not_found');
select is(public.lookup_invitation(sha256('acc-ann'::bytea)),
  '{"ok": false, "code": "invitation_not_found"}'::jsonb, 'AC-38 · lookup of a used token returns invitation_not_found');

-- AC-09: an accepted guest is a member of the invited channels only
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'gus-s4@example.test', 'guest', array['c0000000-0000-4000-8000-000000000003'::uuid], sha256('acc-gus'::bytea), null);
select is(public.accept_invitation('d0000000-0000-4000-8000-000000000002', sha256('acc-gus'::bytea), null) ->> 'ok',
  'true', 'AC-09 · Gus accepts a guest invitation');
select is((select role::text from public.workspace_member
            where workspace_id = 'b0000000-0000-4000-8000-000000000001' and user_id = 'd0000000-0000-4000-8000-000000000002'),
  'guest', 'AC-09 · Gus is a guest');
select is((select array_agg(channel_id::text) from public.channel_member where user_id = 'd0000000-0000-4000-8000-000000000002'),
  array['c0000000-0000-4000-8000-000000000003'], 'AC-09 · Gus is a member of #project-x only');

-- The accepting user's email must match (AC-38)
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'carl-s4@example.test', 'member', null, sha256('acc-carl'::bytea), null);
select is(public.accept_invitation('d0000000-0000-4000-8000-000000000003', sha256('acc-carl'::bytea), null),
  '{"ok": false, "code": "forbidden_role"}'::jsonb, 'AC-38 · Dana can''t accept Carl''s invitation');
select is((select status::text from public.invitation where token_hash = sha256('acc-carl'::bytea)),
  'pending', 'AC-38 · Carl''s invitation stays pending');

-- AC-30: expired
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'eve-s4@example.test', 'member', null, sha256('acc-eve'::bytea), null);
update public.invitation set expires_at = now() - interval '1 minute' where token_hash = sha256('acc-eve'::bytea);
select is(public.lookup_invitation(sha256('acc-eve'::bytea)),
  '{"ok": false, "code": "invitation_expired"}'::jsonb, 'AC-30 · lookup of an expired invitation returns invitation_expired');
select is(public.accept_invitation('d0000000-0000-4000-8000-000000000004', sha256('acc-eve'::bytea), null),
  '{"ok": false, "code": "invitation_expired"}'::jsonb, 'AC-30 · accepting an expired invitation returns invitation_expired');

-- AC-30: after a resend the old token is dead and the new one works
select set_config('test.fay', public.create_invitation('a0000000-0000-4000-8000-000000000001',
  'b0000000-0000-4000-8000-000000000001', 'fay-s4@example.test', 'member', null, sha256('acc-fay-old'::bytea), null)
  -> 'invitation' ->> 'id', true);
select public.resend_invitation('a0000000-0000-4000-8000-000000000001', current_setting('test.fay')::uuid,
  sha256('acc-fay-new'::bytea), null);
select is(public.accept_invitation('d0000000-0000-4000-8000-000000000005', sha256('acc-fay-old'::bytea), null),
  '{"ok": false, "code": "invitation_not_found"}'::jsonb, 'AC-30 · a revoked (resent) token returns invitation_not_found');
select is(public.accept_invitation('d0000000-0000-4000-8000-000000000005', sha256('acc-fay-new'::bytea), null) ->> 'ok',
  'true', 'AC-30 · the resent token is accepted');

-- AC-38: Vikram, who already has an account, accepts an invitation to a second workspace
select set_config('test.ws2',
  public.create_workspace('a0000000-0000-4000-8000-000000000001', 'Second S4') -> 'workspace' ->> 'id', true);
select public.create_invitation('a0000000-0000-4000-8000-000000000001', current_setting('test.ws2')::uuid,
  'Vikram@Acme.test', 'member', null, sha256('acc-vikram'::bytea), null);
select is(public.lookup_invitation(sha256('acc-vikram'::bytea)) ->> 'accountExists', 'true',
  'AC-38 · lookup says Vikram already has an account');
select is(public.accept_invitation('a0000000-0000-4000-8000-000000000004', sha256('acc-vikram'::bytea), null) ->> 'ok',
  'true', 'AC-38 · Vikram accepts while signed in as himself');
select is((select count(*)::int from public.workspace_member where user_id = 'a0000000-0000-4000-8000-000000000004'),
  2, 'AC-38 · Vikram is now in both workspaces');
select is((select count(*)::int from auth.users where lower(email) = 'vikram@acme.test'),
  1, 'AC-38 · Vikram still has one account');

select * from finish();
rollback;
