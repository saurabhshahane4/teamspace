-- A deactivated member loses every access path, and their past messages stay attributed
-- (docs/plans/slice-14.md §5.1, Q-S14-6; AC-71, AC-15, AC-09, AC-14). Seed: data-model §9.
-- Every "before" check is the control: the same call as an active member gets an answer.
begin;
create extension if not exists pgtap with schema extensions;
select plan(104);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws,
       'c0000000-0000-4000-8000-000000000001'::uuid as general,
       'c0000000-0000-4000-8000-000000000002'::uuid as finance,
       'c0000000-0000-4000-8000-000000000003'::uuid as projx;
grant select on t to authenticated, service_role;

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- ---- Setup: Priya has things in every table that trusts membership ----------------------------
set local role service_role;
create temp table s on commit drop as
select public.post_message((select priya from t), (select projx from t), null, 'Priya in project-x', gen_random_uuid()) as projx_msg,
       public.post_message((select priya from t), (select general from t), null, 'hello from Priya', gen_random_uuid()) as general_msg,
       public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)], 'dm1') as dm;
grant select on s to authenticated, service_role;
create temp table ids on commit drop as
select (select general_msg -> 'message' ->> 'id' from s)::uuid as general_msg,
       (select projx_msg -> 'message' ->> 'id' from s)::uuid as projx_msg,
       (select dm -> 'channel' ->> 'id' from s)::uuid as dm;
grant select on ids to authenticated, service_role;
select public.post_message((select priya from t), (select dm from ids), null, 'a DM line', gen_random_uuid());
select public.post_message((select vikram from t), (select general from t), null, 'hey @Priya <@' || (select priya from t) || '>', gen_random_uuid());
select public.add_reaction((select priya from t), (select general_msg from ids), '👍', 'x');
select public.pin_message((select priya from t), (select general_msg from ids));
select public.save_message((select priya from t), (select general_msg from ids));
select public.set_channel_mute((select priya from t), (select general from t), true);
select public.set_status((select priya from t), '🌴', 'away', null);
select public.set_dnd((select priya from t), null);
reset role;

-- ---- Control: as an active member Priya reads and acts everywhere -----------------------------
select pg_temp.act_as((select priya from t));
set local role authenticated;
select cmp_ok((select count(*)::int from public.message), '>', 5, 'AC-71 c8 control · an active member reads messages');
select is((select count(*)::int from public.channel where id in ((select general from t), (select projx from t))), 2, 'AC-71 c8 control · and the channels');
select is(private.ws_role((select ws from t))::text, 'member', 'AC-71 c8 control · ws_role is member');
select is(private.can_read_channel((select projx from t)), true, 'AC-71 c8 control · can_read_channel (private, a member)');
select cmp_ok((select count(*)::int from public.sidebar_state((select ws from t))), '>', 0, 'AC-71 c8 control · sidebar_state has rows');
select cmp_ok((select count(*)::int from public.dm_state((select ws from t))), '>', 0, 'AC-71 c8 control · dm_state has rows');
select cmp_ok((select count(*)::int from public.search_messages((select ws from t), array['hello'], array[]::text[], null, null, null, null, null, 20)), '>', 0,
  'AC-71 c8 control · search finds a message');
select cmp_ok((select count(*)::int from public.profile), '>', 1, 'AC-71 c8 control · profiles of colleagues are readable');
select cmp_ok((select count(*)::int from public.saved_message), '>', 0, 'AC-71 c8 control · saved items are readable');
reset role;

-- ---- Deactivate Priya -------------------------------------------------------------------------
set local role service_role;
select is((public.set_member_status((select arjun from t), (select ws from t), (select priya from t), false, 'd1') ->> 'ok')::boolean, true,
  'AC-71 c8 · an admin deactivates Priya');
select is((select count(*)::int from public.workspace_member where user_id = (select priya from t)), 0, 'AC-71 c8 · her workspace_member row left the live table');
select is((select count(*)::int from public.channel_member where user_id = (select priya from t)), 0, 'AC-71 c8 · and so did her channel_member rows');
select is((select count(*)::int from public.workspace_member_deactivated where user_id = (select priya from t) and role = 'member'), 1,
  'AC-71 c8 · the row waits in workspace_member_deactivated with her role');
select cmp_ok((select count(*)::int from public.channel_member_dormant where user_id = (select priya from t)), '>=', 3, 'AC-71 c8 · her channel memberships wait in channel_member_dormant');
select is((select count(*)::int from public.channel_mute where user_id = (select priya from t)), 0, 'AC-71 c8 · her mutes are dropped');
select is((select last_workspace_id from public.profile where id = (select priya from t)), null, 'AC-71 c8 · her last workspace is cleared');
select is((select count(*)::int from public.audit_event where action = 'member.deactivated' and target_id = (select priya from t) and actor_id = (select arjun from t)), 1,
  'AC-71 c10 · the deactivation is audited');
select is((select count(*)::int from realtime.messages where topic = 'user:' || (select priya from t) and event = 'access.changed'
            and payload ->> 'workspaceId' = (select ws from t)::text and payload ->> 'change' = 'deactivated'
            and not (payload::text like '%hello%')), 1,
  'AC-71 c9 · her open tabs are told (ids only) on her own topic');
reset role;

-- ---- Reads as the deactivated person: every table is empty ------------------------------------
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.workspace), 0, 'AC-71 c8 · workspace: 0 rows');
select is((select count(*)::int from public.workspace_member), 0, 'AC-71 c8 · workspace_member: 0 rows');
select is((select count(*)::int from public.channel), 0, 'AC-71 c8 · channel: 0 rows (public and private, and the DM)');
select is((select count(*)::int from public.channel_member), 0, 'AC-71 c8 · channel_member: 0 rows');
select is((select count(*)::int from public.message), 0, 'AC-71 c8 · message: 0 rows, including her own');
select is((select count(*)::int from public.message_mention), 0, 'AC-71 c8 · message_mention: 0 rows');
select is((select count(*)::int from public.reaction), 0, 'AC-71 c8 · reaction: 0 rows');
select is((select count(*)::int from public.message_pin), 0, 'AC-71 c8 · message_pin: 0 rows');
select is((select count(*)::int from public.saved_message), 0, 'AC-71 c8 · saved_message: 0 rows (her saved item drops out)');
select is((select count(*)::int from public.channel_mute), 0, 'AC-71 c8 · channel_mute: 0 rows');
select is((select count(*)::int from public.attachment), 0, 'AC-71 c8 · attachment: 0 rows');
select is((select count(*)::int from public.join_request), 0, 'AC-71 c8 · join_request: 0 rows');
select is((select count(*)::int from public.invitation), 0, 'AC-71 c8 · invitation: 0 rows');
select is((select count(*)::int from public.activity_read), 0, 'AC-71 c8 · activity_read: 0 rows');
select is((select count(*)::int from public.channel_member_dormant), 0, 'AC-71 c8 · channel_member_dormant: never readable');
select is((select count(*)::int from public.profile), 1, 'AC-71 c8 · profile: only her own row');
select is((select count(*)::int from public.user_status), 1, 'AC-71 c8 · user_status: only her own');
select is((select count(*)::int from public.do_not_disturb), 1, 'AC-71 c8 · do_not_disturb: only her own');
select is((select count(*)::int from public.workspace_member_deactivated), 1, 'AC-71 c8 · she can read her own deactivated row (to see why)');
select is(private.ws_role((select ws from t)), null, 'AC-71 c8 · ws_role is null');
select is(private.can_read_channel((select general from t)), false, 'AC-71 c8 · can_read_channel: a public channel');
select is(private.can_read_channel((select projx from t)), false, 'AC-71 c8 · can_read_channel: a private channel she was in');
select is(private.can_read_channel((select dm from ids)), false, 'AC-71 c8 · can_read_channel: her direct message');
select is(private.is_channel_member((select projx from t)), false, 'AC-71 c8 · is_channel_member');
select is(private.shares_channel((select vikram from t)), false, 'AC-71 c8 · shares_channel');
select is(private.shares_workspace((select vikram from t)), false, 'AC-71 c8 · shares_workspace');
select is((select count(*)::int from public.sidebar_state((select ws from t))), 0, 'AC-71 c8 · sidebar_state: 0 rows');
select is((select count(*)::int from public.dm_state((select ws from t))), 0, 'AC-71 c8 · dm_state: 0 rows');
select is((select count(*)::int from public.search_messages((select ws from t), array['hello'], array[]::text[], null, null, null, null, null, 20)), 0,
  'AC-71 c8 · search_messages: nothing, not even her own message');
select is((select count(*)::int from public.activity_feed((select ws from t), null, null, 20, false)), 0, 'AC-71 c8 · activity_feed: 0 rows');
select is(public.activity_unread_count((select ws from t)), 0, 'AC-71 c8 · activity_unread_count: 0');
select is((select count(*)::int from public.mention_candidates((select general from t), '')), 0, 'AC-71 c8 · mention_candidates: 0 rows');
select is((select count(*)::int from public.find_people((select ws from t), '')), 0, 'AC-71 c8 · find_people: 0 rows');
select is((select count(*)::int from public.dm_candidates((select ws from t), '')), 0, 'AC-71 c8 · dm_candidates: 0 rows');
reset role;

-- ---- Realtime topics --------------------------------------------------------------------------
insert into realtime.messages (topic, extension, event, payload, private)
values ('channel:' || (select general from t), 'broadcast', 'message.created', '{}'::jsonb, true),
       ('workspace:' || (select ws from t), 'broadcast', 'status.changed', '{}'::jsonb, true),
       ('typing:' || (select general from t), 'broadcast', 'typing', '{}'::jsonb, true);
select pg_temp.act_as((select priya from t));
select set_config('realtime.topic', 'channel:' || (select general from t), true);
set local role authenticated;
select is((select count(*)::int from realtime.messages where extension = 'broadcast'), 0, 'AC-71 c9 · she can''t listen on channel:{id}');
reset role;
select set_config('realtime.topic', 'workspace:' || (select ws from t), true);
set local role authenticated;
select is((select count(*)::int from realtime.messages where extension = 'broadcast'), 0, 'AC-71 c9 · she can''t listen on workspace:{id}');
reset role;
select set_config('realtime.topic', 'typing:' || (select general from t), true);
set local role authenticated;
select is((select count(*)::int from realtime.messages where extension = 'broadcast'), 0, 'AC-71 c9 · she can''t listen on typing:{id}');
reset role;

-- ---- Writes as the deactivated person (what a still-valid session could attempt) --------------
set local role service_role;
create function pg_temp.refused(r jsonb) returns boolean language sql as $$ select coalesce((r ->> 'ok')::boolean, false) = false $$;
select ok(pg_temp.refused(public.post_message((select priya from t), (select general from t), null, 'still here', gen_random_uuid())), 'AC-71 c8 · post_message to a public channel is refused');
select ok(pg_temp.refused(public.post_message((select priya from t), (select projx from t), null, 'still here', gen_random_uuid())), 'AC-71 c8 · post_message to a private channel she was in is refused');
select ok(pg_temp.refused(public.post_message((select priya from t), (select dm from ids), null, 'still here', gen_random_uuid())), 'AC-71 c8 · post_message to her DM is refused');
select ok(pg_temp.refused(public.edit_message((select priya from t), (select general_msg from ids), 'edited')), 'AC-71 c8 · edit_message on her own old message is refused');
select ok(pg_temp.refused(public.delete_message((select priya from t), (select general_msg from ids))), 'AC-71 c8 · delete_message on her own old message is refused');
select ok(pg_temp.refused(public.add_reaction((select priya from t), (select general_msg from ids), '🎉', 'x')), 'AC-71 c8 · add_reaction is refused');
select ok(pg_temp.refused(public.pin_message((select priya from t), (select general_msg from ids))), 'AC-71 c8 · pin_message is refused');
select ok(pg_temp.refused(public.save_message((select priya from t), (select general_msg from ids))), 'AC-71 c8 · save_message is refused');
select ok(pg_temp.refused(public.mark_read((select priya from t), (select general from t), 5)), 'AC-71 c8 · mark_read is refused');
select ok(pg_temp.refused(public.set_channel_mute((select priya from t), (select general from t), true)), 'AC-71 c8 · set_channel_mute is refused');
select ok(pg_temp.refused(public.leave_channel((select priya from t), (select projx from t), 'x')), 'AC-71 c8 · leave_channel is refused');
select ok(pg_temp.refused(public.join_channel((select priya from t), (select general from t), 'x')), 'AC-71 c8 · join_channel (a public channel) is refused');
select ok(pg_temp.refused(public.request_join((select priya from t), (select finance from t), 'x')), 'AC-71 c8 · request_join is refused');
select ok(pg_temp.refused(public.create_channel((select priya from t), (select ws from t), 'sneaky', 'public', null, 'x')), 'AC-71 c8 · create_channel is refused');
select ok(pg_temp.refused(public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)], 'x')), 'AC-71 c8 · start_dm is refused');
select ok(pg_temp.refused(public.update_channel_topic((select priya from t), (select general from t), 'new topic')), 'AC-71 c8 · update_channel_topic is refused');
select ok(pg_temp.refused(public.create_attachment((select priya from t), (select general from t), 'a.png', 10, 'image/png')), 'AC-71 c8 · create_attachment is refused');
select ok(pg_temp.refused(public.open_workspace((select priya from t), (select ws from t))), 'AC-71 c8 · open_workspace is refused');
select ok(pg_temp.refused(public.touch_member((select priya from t), (select ws from t))), 'AC-71 c8 · touch_member (the heartbeat) is refused');
select is(public.touch_member((select priya from t), (select ws from t)) ->> 'code', 'member_deactivated', 'AC-71 c9 · and says why, so the tab can show the notice');
select ok(pg_temp.refused(public.add_channel_member((select priya from t), (select general from t), (select priya from t), 'x')), 'AC-71 c8 · she can''t add herself back to a channel');
select ok(pg_temp.refused(public.rename_workspace((select priya from t), (select ws from t), 'Mine', 'x')), 'AC-71 c8 · rename_workspace is refused');
select is(public.set_member_role((select priya from t), (select ws from t), (select vikram from t), 'admin', 'x') ->> 'code', 'forbidden_role', 'AC-71 c8 · and so is set_member_role');
select is(public.set_member_status((select priya from t), (select ws from t), (select priya from t), true, 'x') ->> 'code', 'forbidden_role', 'AC-71 c8 · she can''t reactivate herself');

-- ---- A deactivated admin has no admin powers --------------------------------------------------
select public.set_member_status((select arjun from t), (select ws from t), (select priya from t), true, 'd2');
select public.set_member_role((select arjun from t), (select ws from t), (select priya from t), 'admin', 'd3');
select public.set_member_status((select arjun from t), (select ws from t), (select priya from t), false, 'd4');
select is(public.rename_workspace((select priya from t), (select ws from t), 'Mine', 'x') ->> 'code', 'forbidden_role', 'AC-71 c8 · a deactivated admin can''t rename the workspace');
select is(public.set_member_status((select priya from t), (select ws from t), (select vikram from t), false, 'x') ->> 'code', 'forbidden_role', 'AC-71 c8 · or deactivate anyone');
select is(public.create_invitation((select priya from t), (select ws from t), 'new@acme.test', 'member', null, 'abc'::bytea, 'x') ->> 'code', 'forbidden_role', 'AC-71 c8 · or invite anyone');

-- ---- Re-entry paths ---------------------------------------------------------------------------
select public.create_invitation((select arjun from t), (select ws from t), 'priya@acme.test', 'member', null, '\x0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20'::bytea, 'x');
select is(public.accept_invitation((select priya from t), '\x0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20'::bytea, 'x') ->> 'code', 'member_deactivated',
  'AC-71 c9 · an invitation to her own address can''t bring her back in; an admin must reactivate');
select is((select count(*)::int from public.workspace_member where user_id = (select priya from t)), 0, 'AC-71 c9 · still no live row');
reset role;

-- ---- Everyone else: attribution, labels, candidates -------------------------------------------
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select count(*)::int from public.message where author_id = (select priya from t) and channel_id = (select general from t)), 3,
  'AC-71 c11 · her past messages stay readable by colleagues');
select is((select display_name from public.profile where id = (select priya from t)), 'Priya', 'AC-71 c11 · and attributed to her name (profile_select_deactivated)');
select is((select count(*)::int from public.workspace_member_deactivated where user_id = (select priya from t)), 1, 'AC-71 c11 · colleagues can tell she is deactivated (the label)');
select is((select count(*)::int from public.workspace_member where user_id = (select priya from t)), 0, 'AC-71 c11 · she is not in the member list');
select is((select count(*)::int from public.mention_candidates((select general from t), 'Pri')), 0, 'AC-71 c11 · she drops out of mentions');
select is((select count(*)::int from public.find_people((select ws from t), 'Pri')), 0, 'AC-71 c11 · out of the quick switcher''s people');
select is((select count(*)::int from public.dm_candidates((select ws from t), 'Pri')), 0, 'AC-71 c11 · out of DM candidates');
select is((select count(*)::int from public.channel_member where user_id = (select priya from t)), 0, 'AC-71 c11 · out of every channel member list');
select is((select count(*)::int from public.message where id = (select dm_line from (select id as dm_line from public.message where channel_id = (select dm from ids) limit 1) q)), 1,
  'AC-71 c11 · the other participant still reads the old direct message');
select is((select count(*)::int from public.user_status where user_id = (select priya from t)), 0, 'AC-71 c11 · her status no longer shows');
select is((select count(*)::int from public.do_not_disturb where user_id = (select priya from t)), 0, 'AC-71 c11 · nor her do-not-disturb mark');
reset role;
set local role service_role;
select ok(pg_temp.refused(public.start_dm((select vikram from t), (select ws from t), array[(select priya from t)], 'x')), 'AC-71 c11 · no one can start a direct message with her');
select ok(pg_temp.refused(public.add_channel_member((select vikram from t), (select general from t), (select priya from t), 'x')), 'AC-71 c11 · or add her to a channel');
reset role;
select is(private.may_message((select vikram from t), (select priya from t), (select ws from t)), false, 'AC-71 c11 · may_message is false');

-- A guest who shared a channel with her still sees her name on her old messages (AC-09 view)
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select count(*)::int from public.profile where id = (select priya from t)), 1, 'AC-71 c11 · a guest who shared #project-x with her still reads her name');
select is((select count(*)::int from public.message where id = (select projx_msg from ids)), 1, 'AC-71 c11 · and her message');
reset role;

-- ---- Reactivation brings everything back as it was -------------------------------------------
set local role service_role;
select is((public.set_member_status((select arjun from t), (select ws from t), (select priya from t), true, 'd5') ->> 'ok')::boolean, true, 'AC-71 c6 · reactivation succeeds');
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(private.can_read_channel((select projx from t)), true, 'AC-71 c6 · she reads her private channel again');
select is(private.can_read_channel((select dm from ids)), true, 'AC-71 c6 · and her direct message');
select is((select count(*)::int from public.workspace_member_deactivated), 0, 'AC-71 c6 · the deactivated row is gone');
reset role;

select * from finish();
rollback;
