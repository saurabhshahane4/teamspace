-- create_invitation and resend_invitation (docs/data-model.md §4.10, §5; docs/api.md §3.6, §5; ADR-0009;
-- docs/plans/slice-4.md PR 2 tasks 2.1, 2.4, 2.5). Tokens are made by the route handler; only sha256 reaches SQL.
begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

select has_function('public', 'create_invitation', array['uuid', 'uuid', 'text', 'text', 'uuid[]', 'bytea', 'text'],
  'create_invitation(actor, ws, email, role, channel_ids, token_hash, request_id) exists');
select has_function('public', 'resend_invitation', array['uuid', 'uuid', 'bytea', 'text'],
  'resend_invitation(actor, invitation, token_hash, request_id) exists');

-- Arjun (admin) invites a member; the email is stored lowercase
create temp table i1 on commit drop as
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  ' New.Person-S4@Example.test ', 'member', null, sha256('inv-tok-1'::bytea), 'req-inv-1') as res;
select set_config('test.i1', (select res -> 'invitation' ->> 'id' from i1), true);

select is((select res ->> 'ok' from i1), 'true', 'AC-28 · Arjun invites a member');
select is((select res -> 'invitation' ->> 'email' from i1), 'new.person-s4@example.test',
  'AC-28 · the email is stored lowercase and trimmed');
select is((select res -> 'invitation' ->> 'role' from i1), 'member', 'AC-28 · the invitation is for a member');
select is((select res -> 'invitation' ->> 'status' from i1), 'pending', 'AC-28 · the invitation is pending');
select ok((select not (res -> 'invitation' ?| array['tokenHash', 'token_hash', 'token']) from i1),
  'AC-28 · the returned invitation carries no token or hash');
select is((select count(*)::int from public.invitation
            where workspace_id = 'b0000000-0000-4000-8000-000000000001'
              and email = 'new.person-s4@example.test' and status = 'pending'),
  1, 'AC-28 · one pending invitation row exists');
select is((select count(*)::int from public.audit_event
            where action = 'invitation.created' and actor_id = 'a0000000-0000-4000-8000-000000000001'
              and target_id = current_setting('test.i1')::uuid and outcome = 'allowed' and request_id = 'req-inv-1'),
  1, 'AC-28 · creating writes one invitation.created audit row');
select is((select expires_at - created_at from public.invitation where id = current_setting('test.i1')::uuid),
  interval '7 days', 'AC-30 · expires_at is 7 days after creation');

-- Who may invite (RULE-2: admins only)
select is(public.create_invitation('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'p-s4@example.test', 'member', null, sha256('inv-tok-p'::bytea), null),
  '{"ok": false, "code": "forbidden_role"}'::jsonb, 'AC-28 · Priya (member) gets forbidden_role');
select is(public.create_invitation('a0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001',
  'm-s4@example.test', 'member', null, sha256('inv-tok-m'::bytea), null),
  '{"ok": false, "code": "forbidden_role"}'::jsonb, 'AC-28 · Meera (guest) gets forbidden_role');
select is(public.create_invitation(gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001',
  'o-s4@example.test', 'member', null, sha256('inv-tok-o'::bytea), null),
  '{"ok": false, "code": "forbidden_role"}'::jsonb, 'AC-28 · someone outside the workspace gets forbidden_role');

-- Validation
select is(public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'Priya@acme.test', 'member', null, sha256('inv-tok-a'::bytea), null),
  '{"ok": false, "code": "already_member"}'::jsonb, 'AC-28 · inviting Priya, already a member, returns already_member');
select is(public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'boss-s4@example.test', 'admin', null, sha256('inv-tok-b'::bytea), null),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-28 · an admin invitation returns validation_failed');
select is(public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'not-an-email', 'member', null, sha256('inv-tok-c'::bytea), null),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-28 · a malformed email returns validation_failed');

-- AC-29: a guest invitation names at least one channel of this workspace
select is(public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'guest-s4@example.test', 'guest', null, sha256('inv-tok-g0'::bytea), null),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-29 · a guest invitation with no channel returns validation_failed');
select is(public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'guest-s4@example.test', 'guest', array[]::uuid[], sha256('inv-tok-g1'::bytea), null),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-29 · a guest invitation with an empty channel list returns validation_failed');
select is(public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'guest-s4@example.test', 'guest', array[gen_random_uuid()], sha256('inv-tok-g2'::bytea), null),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-29 · a guest invitation naming an unknown channel returns validation_failed');

create temp table g on commit drop as
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'guest-s4@example.test', 'guest', array['c0000000-0000-4000-8000-000000000003'::uuid],
  sha256('inv-tok-g3'::bytea), null) as res;
select set_config('test.g', (select res -> 'invitation' ->> 'id' from g), true);
select is((select res ->> 'ok' from g), 'true', 'AC-29 · a guest invitation naming #project-x is created');
select is((select array_agg(channel_id::text) from public.invitation_channel
            where invitation_id = current_setting('test.g')::uuid),
  array['c0000000-0000-4000-8000-000000000003'], 'AC-29 · the guest invitation stores its channel');
select is((select res -> 'invitation' -> 'channelIds' from g),
  '["c0000000-0000-4000-8000-000000000003"]'::jsonb, 'AC-29 · the returned invitation lists its channels');

-- Inviting an email that already has a pending invitation replaces it (Q-S4-7)
select is(public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'new.person-s4@example.test', 'member', null, sha256('inv-tok-1b'::bytea), null) ->> 'ok',
  'true', 'AC-28 · inviting the same email again succeeds');
select is((select status::text from public.invitation where id = current_setting('test.i1')::uuid),
  'revoked', 'AC-28 · the earlier pending invitation is revoked');
select is((select count(*)::int from public.invitation
            where workspace_id = 'b0000000-0000-4000-8000-000000000001'
              and email = 'new.person-s4@example.test' and status = 'pending'),
  1, 'AC-28 · there is still one pending invitation for that email');

-- AC-30: resend revokes the old token and issues a new one with a fresh 7 days
update public.invitation set expires_at = now() - interval '1 minute', created_at = now() - interval '8 days'
 where id = current_setting('test.g')::uuid;
create temp table r on commit drop as
select public.resend_invitation('a0000000-0000-4000-8000-000000000001', current_setting('test.g')::uuid,
  sha256('inv-tok-g4'::bytea), 'req-resend') as res;
select set_config('test.r', (select res -> 'invitation' ->> 'id' from r), true);
select is((select res ->> 'ok' from r), 'true', 'AC-30 · Arjun resends an expired guest invitation');
select is((select status::text from public.invitation where id = current_setting('test.g')::uuid),
  'revoked', 'AC-30 · the old invitation is revoked');
select is((select email || ':' || role::text || ':' || status::text from public.invitation
            where id = current_setting('test.r')::uuid),
  'guest-s4@example.test:guest:pending', 'AC-30 · the new invitation keeps the email and role and is pending');
select is((select array_agg(channel_id::text) from public.invitation_channel
            where invitation_id = current_setting('test.r')::uuid),
  array['c0000000-0000-4000-8000-000000000003'], 'AC-30 · the new invitation keeps the channels');
select ok((select expires_at >= now() + interval '7 days' - interval '1 second' from public.invitation
            where id = current_setting('test.r')::uuid), 'AC-30 · the new invitation expires 7 days from now');
select is((select count(*)::int from public.audit_event
            where action = 'invitation.resent' and actor_id = 'a0000000-0000-4000-8000-000000000001'
              and request_id = 'req-resend' and outcome = 'allowed'),
  1, 'AC-30 · resending writes one invitation.resent audit row');

select is(public.resend_invitation('a0000000-0000-4000-8000-000000000002', current_setting('test.r')::uuid,
  sha256('inv-tok-g5'::bytea), null),
  '{"ok": false, "code": "forbidden_role"}'::jsonb, 'AC-30 · Priya (member) can''t resend');
select is(public.resend_invitation('a0000000-0000-4000-8000-000000000001', gen_random_uuid(),
  sha256('inv-tok-g6'::bytea), null),
  '{"ok": false, "code": "invitation_not_found"}'::jsonb, 'AC-30 · resending an unknown invitation returns invitation_not_found');
select is(public.resend_invitation('a0000000-0000-4000-8000-000000000001', current_setting('test.g')::uuid,
  sha256('inv-tok-g7'::bytea), null),
  '{"ok": false, "code": "invitation_not_found"}'::jsonb, 'AC-30 · resending a revoked invitation returns invitation_not_found');

-- api.md §5: 100 invitations per workspace per hour
select set_config('test.rl',
  public.create_workspace('a0000000-0000-4000-8000-000000000004', 'Rate S4') -> 'workspace' ->> 'id', true);
insert into public.invitation (workspace_id, email, role, invited_by, token_hash, status)
select current_setting('test.rl')::uuid, format('rl-%s-s4@example.test', n), 'member',
       'a0000000-0000-4000-8000-000000000004', sha256(('rl-' || n)::bytea), 'revoked'
  from generate_series(1, 100) as n;
select is(public.create_invitation('a0000000-0000-4000-8000-000000000004', current_setting('test.rl')::uuid,
  'rl-101-s4@example.test', 'member', null, sha256('rl-101'::bytea), null),
  '{"ok": false, "code": "rate_limited"}'::jsonb, 'AC-28 · the 101st invitation in an hour returns rate_limited');

select * from finish();
rollback;
