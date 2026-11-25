-- channel_preview (docs/data-model.md §5; ADR-0004 A12; ChannelView in docs/api.md §3.3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

-- Seed ids (supabase/seed.sql): Arjun admin …01, Priya member …02, Meera guest …03, Vikram member …04;
-- #general c…01 (public), #finance c…02 (private, Vikram), #project-x c…03 (private, Priya + Meera).
create temp table pv on commit drop as
select public.channel_preview('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002') as priya_finance,
       public.channel_preview('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002') as arjun_finance,
       public.channel_preview('a0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002') as meera_finance,
       public.channel_preview('a0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001') as meera_general,
       public.channel_preview('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002') as vikram_finance,
       public.channel_preview('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001') as priya_general,
       public.channel_preview('a0000000-0000-4000-8000-000000000002', gen_random_uuid()) as priya_unknown;

-- Priya, a workspace member, opens #finance: name and lock only (AC-07)
select is((select priya_finance ->> 'ok' from pv), 'true', 'AC-07 · Priya gets a preview of #finance');
select is((select priya_finance -> 'channel' ->> 'name' from pv), 'finance', 'AC-07 · Priya sees the name of #finance');
select is((select priya_finance -> 'channel' ->> 'visibility' from pv), 'private', 'AC-07 · Priya sees #finance is private (lock)');
select is((select priya_finance -> 'channel' ->> 'membership' from pv), 'none', 'AC-07 · Priya is shown as not a member');
select ok((select not (priya_finance -> 'channel' ?| array['topic', 'memberCount', 'lastSeq', 'lastReadSeq']) from pv),
  'AC-07 · the preview has no topic, member count or sequence numbers');
select is((select priya_finance -> 'channel' ->> 'canJoin' from pv), 'false', 'AC-07 · a member may not join a private channel directly');

-- Arjun, an admin not in #finance: name, lock, Join; no content (AC-14 (6), Q2)
select is((select arjun_finance -> 'channel' ->> 'membership' from pv), 'none', 'AC-14 c6 · Arjun is not a member of #finance before joining');
select is((select arjun_finance -> 'channel' ->> 'canJoin' from pv), 'true', 'AC-14 c6 · Arjun is offered Join channel');
select ok((select not (arjun_finance -> 'channel' ?| array['topic', 'memberCount', 'lastSeq', 'lastReadSeq']) from pv),
  'AC-14 c6 · Arjun''s preview of #finance carries no content');

-- Meera, a guest: channels she isn't in don't exist (AC-37)
select is((select meera_finance from pv), '{"ok": false, "code": "channel_not_found"}'::jsonb,
  'AC-07 · Meera (guest) gets channel_not_found for #finance');
select is((select meera_general from pv), '{"ok": false, "code": "channel_not_found"}'::jsonb,
  'AC-37 · Meera (guest) gets channel_not_found for #general');

-- Vikram, a member of #finance: the full view
select is((select vikram_finance -> 'channel' ->> 'membership' from pv), 'member', 'Vikram is a member of #finance');
select is((select (vikram_finance -> 'channel' ->> 'memberCount')::int from pv), 1, 'the member view has the member count');

-- Priya on #general, where she is a member
select is((select priya_general -> 'channel' ->> 'membership' from pv), 'member', 'Priya is a member of #general');
select is((select priya_unknown from pv), '{"ok": false, "code": "channel_not_found"}'::jsonb,
  'AC-37 · an unknown channel id gets channel_not_found');

-- Deleted channel and an outsider
update public.channel set deleted_at = now() where id = 'c0000000-0000-4000-8000-000000000003';
select is(public.channel_preview('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000003'),
  '{"ok": false, "code": "channel_not_found"}'::jsonb, 'AC-37 · a deleted channel gets channel_not_found');
delete from public.workspace_member where user_id = 'a0000000-0000-4000-8000-000000000004';
delete from public.channel_member where user_id = 'a0000000-0000-4000-8000-000000000004';
select is(public.channel_preview('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001'),
  '{"ok": false, "code": "channel_not_found"}'::jsonb, 'someone outside the workspace gets channel_not_found');

select * from finish();
rollback;
