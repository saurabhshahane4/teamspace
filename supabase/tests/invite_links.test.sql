-- Channel invite links (docs/data-model.md §4.10a, §5, §6; docs/api.md §3.6a; ADR-0022;
-- docs/plans/slice-15.md §3.4). Seed: Arjun admin, Priya member, Meera guest in #project-x, Vikram
-- member; #general public, #finance private (Vikram only), #project-x private (Priya, Meera).
-- Two people racing for the last use is an integration test (two real connections).
begin;
create extension if not exists pgtap with schema extensions;
select plan(75);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Short names for the seed
create temp table ids on commit drop as select
  'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
  'a0000000-0000-4000-8000-000000000002'::uuid as priya,
  'a0000000-0000-4000-8000-000000000003'::uuid as meera,
  'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
  'b0000000-0000-4000-8000-000000000001'::uuid as acme,
  'c0000000-0000-4000-8000-000000000001'::uuid as general,
  'c0000000-0000-4000-8000-000000000002'::uuid as finance,
  'c0000000-0000-4000-8000-000000000003'::uuid as project_x;
grant select on ids to authenticated;

select has_table('public', 'channel_invite_link', 'channel_invite_link exists');
select has_function('public', 'create_invite_link', array['uuid', 'uuid', 'text', 'integer', 'integer', 'bytea', 'text'],
  'create_invite_link(actor, channel, role, expires_in_days, max_uses, token_hash, request_id) exists');
select has_function('public', 'revoke_invite_link', array['uuid', 'uuid', 'text'], 'revoke_invite_link exists');
select has_function('public', 'invite_link_lookup', array['bytea', 'uuid'], 'invite_link_lookup exists');
select has_function('public', 'redeem_invite_link', array['uuid', 'bytea', 'text'], 'redeem_invite_link exists');
select has_function('public', 'request_link_invitation', array['bytea', 'text', 'bytea', 'text'],
  'request_link_invitation exists');

-- ── create (AC-73) ────────────────────────────────────────────────────────────────────────────
create temp table made on commit drop as
select public.create_invite_link((select arjun from ids), (select finance from ids), 'guest', 7, null,
  sha256('il-finance'::bytea), 'req-il-1') as res;
select is((select res ->> 'ok' from made), 'true', 'AC-73 c1 · Arjun creates a link to #finance');
select is((select res -> 'link' ->> 'role' from made), 'guest', 'AC-73 c1 · the link keeps its role');
select ok((select (res -> 'link' ->> 'expiresAt')::timestamptz between now() + interval '7 days' - interval '1 minute'
                                                                    and now() + interval '7 days' + interval '1 minute'
             from made), 'AC-73 c1 · it expires in 7 days');
select ok((select not (res -> 'link' ? 'tokenHash') from made), 'AC-73 c1 · the result never carries the hash');
select is((select count(*)::int from public.audit_event
            where action = 'invite_link.created' and request_id = 'req-il-1' and outcome = 'allowed'
              and channel_id = (select finance from ids)),
  1, 'AC-74 c3 · creating writes one invite_link.created audit row');

select is(public.create_invite_link((select priya from ids), (select general from ids), 'guest', 7, null,
  sha256('il-x1'::bytea), null) ->> 'code', 'forbidden_role', 'AC-73 c1 · Priya (member) gets forbidden_role');
select is(public.create_invite_link((select meera from ids), (select project_x from ids), 'guest', 7, null,
  sha256('il-x2'::bytea), null) ->> 'code', 'forbidden_role', 'AC-73 c1 · Meera (guest) gets forbidden_role');
select is(public.create_invite_link((select arjun from ids), 'c0000000-0000-4000-8000-00000000dead', 'guest', 7, null,
  sha256('il-x3'::bytea), null) ->> 'code', 'channel_not_found', 'AC-73 c2 · an unknown channel gives channel_not_found');

-- A direct message between Arjun and Priya can't have a link
select set_config('test.dm',
  public.start_dm((select arjun from ids), (select acme from ids), array[(select priya from ids)], null) -> 'channel' ->> 'id', true);
select is(public.create_invite_link((select arjun from ids), current_setting('test.dm')::uuid, 'guest', 7, null,
  sha256('il-x4'::bytea), null) ->> 'code', 'channel_not_found', 'AC-73 c2 · a direct message gives channel_not_found');

select is(public.create_invite_link((select arjun from ids), (select general from ids), 'admin', 7, null,
  sha256('il-x5'::bytea), null) ->> 'code', 'validation_failed', 'AC-73 c3 · role admin is refused');
select is(public.create_invite_link((select arjun from ids), (select general from ids), 'guest', 3, null,
  sha256('il-x6'::bytea), null) ->> 'code', 'validation_failed', 'AC-73 c3 · an expiry of 3 days is refused');
select is(public.create_invite_link((select arjun from ids), (select general from ids), 'guest', 7, 0,
  sha256('il-x7'::bytea), null) ->> 'code', 'validation_failed', 'AC-73 c3 · max uses 0 is refused');
select is(public.create_invite_link((select arjun from ids), (select general from ids), 'guest', 7, 501,
  sha256('il-x8'::bytea), null) ->> 'code', 'validation_failed', 'AC-73 c3 · max uses 501 is refused');

-- ── RLS: admins only, never the hash (AC-74) ────────────────────────────────────────────────────
select pg_temp.act_as((select arjun from ids));
set local role authenticated;
select is((select count(*)::int from public.channel_invite_link where channel_id = (select finance from ids)),
  1, 'AC-74 c1 · Arjun (admin) reads the link');
select throws_ok('select token_hash from public.channel_invite_link', '42501', null,
  'AC-74 c1 · Arjun can''t select token_hash');
reset role;
select pg_temp.act_as((select vikram from ids));
set local role authenticated;
select is((select count(*)::int from public.channel_invite_link), 0,
  'AC-74 c1 · Vikram (member, in #finance) reads no links');
reset role;
select pg_temp.act_as((select meera from ids));
set local role authenticated;
select is((select count(*)::int from public.channel_invite_link), 0, 'AC-74 c1 · Meera (guest) reads no links');
reset role;

-- ── lookup (AC-75, AC-77) ──────────────────────────────────────────────────────────────────────
select is(public.invite_link_lookup(sha256('il-finance'::bytea), null) - 'workspaceId' - 'channelId',
  '{"ok": true, "workspaceName": "Acme", "channelName": "finance", "visibility": "private", "role": "guest",
    "inWorkspace": false, "inChannel": false}'::jsonb,
  'AC-75 c1 · a signed-out lookup shows the workspace, channel and role');
select is(public.invite_link_lookup(sha256('il-finance'::bytea), (select vikram from ids)) ->> 'inChannel', 'true',
  'AC-75 c2 · lookup tells Vikram he is already in #finance');
select is(public.invite_link_lookup(sha256('il-nope'::bytea), null),
  '{"ok": false, "code": "invite_link_not_found"}'::jsonb, 'AC-77 c1 · an unknown token gives invite_link_not_found and no names');

-- ── redeem by people in the workspace (AC-75) ─────────────────────────────────────────────────
create temp table p on commit drop as
select public.redeem_invite_link((select priya from ids), sha256('il-finance'::bytea), 'req-il-2') as res;
select is((select res ->> 'ok' from p), 'true', 'AC-75 c1 · Priya redeems the #finance link');
select is((select res ->> 'channelId' from p), (select finance::text from ids), 'AC-75 c1 · the result names the channel');
select ok(exists (select 1 from public.channel_member where channel_id = (select finance from ids) and user_id = (select priya from ids)),
  'AC-75 c1 · Priya is now in private #finance, with no join request');
select is((select count(*)::int from public.join_request where requester_id = (select priya from ids) and channel_id = (select finance from ids)),
  0, 'AC-75 c1 · no join request was made');
select is((select role::text from public.workspace_member where workspace_id = (select acme from ids) and user_id = (select priya from ids)),
  'member', 'AC-75 c1 · Priya''s role is unchanged by a guest link');
select is((select use_count from public.channel_invite_link where token_hash = sha256('il-finance'::bytea)), 1,
  'AC-75 c1 · one use is counted');
select is((select count(*)::int from public.audit_event
            where action = 'invite_link.redeemed' and request_id = 'req-il-2' and metadata ->> 'via' = 'direct'),
  1, 'AC-74 c3 · redeeming writes invite_link.redeemed (via direct)');

select is(public.redeem_invite_link((select vikram from ids), sha256('il-finance'::bytea), null) ->> 'ok', 'true',
  'AC-75 c2 · Vikram, already in #finance, gets ok');
select is((select use_count from public.channel_invite_link where token_hash = sha256('il-finance'::bytea)), 1,
  'AC-75 c2 · and uses nothing');

-- A guest who joins by link reads that channel and nothing else new
select public.create_invite_link((select arjun from ids), (select general from ids), 'member', 1, null, sha256('il-general'::bytea), null);
select is(public.redeem_invite_link((select meera from ids), sha256('il-general'::bytea), null) ->> 'ok', 'true',
  'AC-75 c3 · Meera (guest) redeems a #general link');
select is((select role::text from public.workspace_member where workspace_id = (select acme from ids) and user_id = (select meera from ids)),
  'guest', 'AC-75 c3 · a member link doesn''t change Meera''s guest role');
select pg_temp.act_as((select meera from ids));
set local role authenticated;
select is((select array_agg(c.name order by c.name) from public.channel c where c.kind = 'channel'),
  array['general', 'project-x'], 'AC-75 c3 · Meera sees #general and #project-x, not #finance');
reset role;

-- ── a signed-in outsider joins the workspace (AC-76) ─────────────────────────────────────────────
insert into auth.users (id, aud, role, email) values
  ('d0000000-0000-4000-8000-000000001501', 'authenticated', 'authenticated', 'olga-s15@example.test'),
  ('d0000000-0000-4000-8000-000000001502', 'authenticated', 'authenticated', 'nate-s15@example.test'),
  ('d0000000-0000-4000-8000-000000001503', 'authenticated', 'authenticated', 'mia-s15@example.test');
insert into public.profile (id, display_name, avatar_color) values
  ('d0000000-0000-4000-8000-000000001501', 'Olga', 1),
  ('d0000000-0000-4000-8000-000000001502', 'Nate', 2),
  ('d0000000-0000-4000-8000-000000001503', 'Mia', 3);

create temp table o on commit drop as
select public.redeem_invite_link('d0000000-0000-4000-8000-000000001501', sha256('il-finance'::bytea), 'req-il-3') as res;
select is((select res ->> 'ok' from o), 'true', 'AC-76 c1 · Olga, signed in and outside Acme, redeems the link');
select is((select role::text from public.workspace_member
            where workspace_id = (select acme from ids) and user_id = 'd0000000-0000-4000-8000-000000001501'),
  'guest', 'AC-76 c1 · Olga joins Acme with the link''s role (guest)');
select ok(exists (select 1 from public.channel_member
                   where channel_id = (select finance from ids) and user_id = 'd0000000-0000-4000-8000-000000001501'),
  'AC-76 c1 · and #finance');
select is((select metadata ->> 'joinedWorkspace' from public.audit_event where request_id = 'req-il-3' and action = 'invite_link.redeemed'),
  'true', 'AC-74 c3 · the audit row says she joined the workspace');

-- ── invitation emails through a link (AC-76) ────────────────────────────────────────────────────
create temp table r1 on commit drop as
select public.request_link_invitation(sha256('il-finance'::bytea), ' New-S15@Example.test ', sha256('inv-new'::bytea), 'req-il-4') as res;
select is((select res ->> 'send' from r1), 'true', 'AC-76 c2 · a fresh email gets an invitation');
select is((select role::text || ':' || (invite_link_id is not null)::text from public.invitation where token_hash = sha256('inv-new'::bytea)),
  'guest:true', 'AC-76 c2 · the invitation carries the link''s role and the link');
select is((select array_agg(channel_id) from public.invitation_channel ic join public.invitation i on i.id = ic.invitation_id
            where i.token_hash = sha256('inv-new'::bytea)),
  array[(select finance from ids)], 'AC-76 c2 · and names the link''s channel');
select is((select invited_by from public.invitation where token_hash = sha256('inv-new'::bytea)), (select arjun from ids),
  'AC-76 c2 · invited_by is the link''s creator');
select is((select count(*)::int from public.audit_event where request_id = 'req-il-4' and action = 'invitation.created'
              and metadata ? 'inviteLinkId'),
  1, 'AC-74 c3 · invitation.created names the link');

select is(public.request_link_invitation(sha256('il-finance'::bytea), 'new-s15@example.test', sha256('inv-new-2'::bytea), null) ->> 'send',
  'false', 'AC-76 c2 · asking again within 10 minutes sends nothing');
select is(public.request_link_invitation(sha256('il-finance'::bytea), 'priya@acme.test', sha256('inv-priya'::bytea), null),
  '{"ok": true, "send": false}'::jsonb, 'AC-76 c2 · a member''s email sends nothing, with the same answer shape');
select is((select count(*)::int from public.invitation where token_hash in (sha256('inv-new-2'::bytea), sha256('inv-priya'::bytea))),
  0, 'AC-76 c2 · and creates no invitation');

-- An admin's own pending invitation is left alone (Q-S15-2)
select public.create_invitation((select arjun from ids), (select acme from ids), 'admin-inv-s15@example.test', 'member', null,
  sha256('inv-admin'::bytea), null);
select is(public.request_link_invitation(sha256('il-finance'::bytea), 'admin-inv-s15@example.test', sha256('inv-admin-2'::bytea), null) ->> 'send',
  'false', 'AC-76 c2 · an email with a pending admin invitation gets nothing new');
select is((select status::text from public.invitation where token_hash = sha256('inv-admin'::bytea)), 'pending',
  'AC-76 c2 · and the admin''s invitation stays pending');

-- Nate accepts a member-role link invitation: the channel is added for a member too
select public.create_invite_link((select arjun from ids), (select project_x from ids), 'member', 30, 2, sha256('il-px'::bytea), null);
select is(public.request_link_invitation(sha256('il-px'::bytea), 'nate-s15@example.test', sha256('inv-nate'::bytea), null) ->> 'send',
  'true', 'AC-76 c3 · Nate is sent an invitation through the #project-x link');
create temp table n on commit drop as
select public.accept_invitation('d0000000-0000-4000-8000-000000001502', sha256('inv-nate'::bytea), 'req-il-5') as res;
select is((select res ->> 'ok' from n), 'true', 'AC-76 c3 · Nate accepts');
select is((select res ->> 'channelId' from n), (select project_x::text from ids), 'AC-76 c3 · accepting names the channel to open');
select is((select role::text from public.workspace_member
            where workspace_id = (select acme from ids) and user_id = 'd0000000-0000-4000-8000-000000001502'),
  'member', 'AC-76 c3 · Nate joins as a member');
select ok(exists (select 1 from public.channel_member
                   where channel_id = (select project_x from ids) and user_id = 'd0000000-0000-4000-8000-000000001502'),
  'AC-76 c3 · and #project-x, though his role is member');
select is((select use_count from public.channel_invite_link where token_hash = sha256('il-px'::bytea)), 1,
  'AC-76 c3 · accepting counts one use');
select is((select count(*)::int from public.audit_event where request_id = 'req-il-5' and action = 'invite_link.redeemed'
              and metadata ->> 'via' = 'invitation'),
  1, 'AC-74 c3 · accepting writes invite_link.redeemed (via invitation)');

-- ── used up, expired, revoked (AC-77) ─────────────────────────────────────────────────────────
select is(public.redeem_invite_link('d0000000-0000-4000-8000-000000001503', sha256('il-px'::bytea), null) ->> 'ok', 'true',
  'AC-77 c1 · Mia takes the last use of the 2-use link');
select is(public.redeem_invite_link((select vikram from ids), sha256('il-px'::bytea), null),
  '{"ok": false, "code": "invite_link_expired"}'::jsonb, 'AC-77 c1 · a used-up link gives invite_link_expired');
select is(public.invite_link_lookup(sha256('il-px'::bytea), null),
  '{"ok": false, "code": "invite_link_expired"}'::jsonb, 'AC-77 c1 · lookup of a used-up link gives no names');

select public.create_invite_link((select arjun from ids), (select general from ids), 'guest', 1, null, sha256('il-old'::bytea), null);
update public.channel_invite_link set expires_at = now() - interval '1 minute' where token_hash = sha256('il-old'::bytea);
select is(public.redeem_invite_link((select vikram from ids), sha256('il-old'::bytea), null) ->> 'code', 'invite_link_expired',
  'AC-77 c1 · an expired link gives invite_link_expired');
select is(public.request_link_invitation(sha256('il-old'::bytea), 'late-s15@example.test', sha256('inv-late'::bytea), null) ->> 'code',
  'invite_link_expired', 'AC-77 c1 · and sends no invitation');

-- Revoke: the link and its pending invitations stop working
select is(public.revoke_invite_link((select priya from ids),
  (select id from public.channel_invite_link where token_hash = sha256('il-finance'::bytea)), null) ->> 'code',
  'forbidden_role', 'AC-74 c2 · Priya can''t revoke');
create temp table rv on commit drop as
select public.revoke_invite_link((select arjun from ids),
  (select id from public.channel_invite_link where token_hash = sha256('il-finance'::bytea)), 'req-il-6') as res;
select is((select res ->> 'ok' from rv), 'true', 'AC-74 c2 · Arjun revokes the #finance link');
select is(public.redeem_invite_link((select vikram from ids), sha256('il-finance'::bytea), null),
  '{"ok": false, "code": "invite_link_not_found"}'::jsonb, 'AC-77 c1 · a revoked link gives invite_link_not_found');
select is((select status::text from public.invitation where token_hash = sha256('inv-new'::bytea)), 'revoked',
  'AC-74 c2 · its pending invitation is revoked too');
select is((select count(*)::int from public.audit_event where request_id = 'req-il-6' and action = 'invite_link.revoked'
              and (metadata ->> 'invitationsRevoked')::int = 1),
  1, 'AC-74 c3 · revoking writes invite_link.revoked with the count of invitations revoked');
select is(public.revoke_invite_link((select arjun from ids),
  (select id from public.channel_invite_link where token_hash = sha256('il-finance'::bytea)), null) ->> 'ok',
  'true', 'AC-74 c2 · revoking again is a no-op success');

-- A link invitation whose link is revoked after the email was sent can't be accepted
select public.create_invite_link((select arjun from ids), (select general from ids), 'guest', 7, null, sha256('il-gen2'::bytea), null);
select public.request_link_invitation(sha256('il-gen2'::bytea), 'olga2-s15@example.test', sha256('inv-olga2'::bytea), null);
update public.channel_invite_link set max_uses = 1, use_count = 1 where token_hash = sha256('il-gen2'::bytea);
insert into auth.users (id, aud, role, email) values
  ('d0000000-0000-4000-8000-000000001504', 'authenticated', 'authenticated', 'olga2-s15@example.test');
insert into public.profile (id, display_name, avatar_color) values ('d0000000-0000-4000-8000-000000001504', 'Olga Two', 4);
select is(public.accept_invitation('d0000000-0000-4000-8000-000000001504', sha256('inv-olga2'::bytea), null) ->> 'code',
  'invite_link_expired', 'AC-77 c1 · accepting a link invitation after the link is used up gives invite_link_expired');

-- ── deactivated people (AC-77) ────────────────────────────────────────────────────────────────
select public.create_invite_link((select arjun from ids), (select general from ids), 'guest', 7, null, sha256('il-gen3'::bytea), null);
select public.set_member_status((select arjun from ids), (select acme from ids), (select vikram from ids), false, null);
select is(public.redeem_invite_link((select vikram from ids), sha256('il-gen3'::bytea), null),
  '{"ok": false, "code": "member_deactivated"}'::jsonb, 'AC-77 c3 · deactivated Vikram is refused');
select is(public.request_link_invitation(sha256('il-gen3'::bytea), 'vikram@acme.test', sha256('inv-vik'::bytea), null) ->> 'send',
  'false', 'AC-77 c3 · and is sent no invitation');

-- ── grants ────────────────────────────────────────────────────────────────────────────────────
select ok(not has_function_privilege('authenticated', 'public.redeem_invite_link(uuid, bytea, text)', 'execute'),
  'data-model §5 · authenticated can''t execute redeem_invite_link');
select ok(not has_function_privilege('anon', 'public.invite_link_lookup(bytea, uuid)', 'execute'),
  'data-model §5 · anon can''t execute invite_link_lookup');

select * from finish();
rollback;
