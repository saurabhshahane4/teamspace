-- update_channel_topic (docs/data-model.md §5; docs/plans/slice-3.md PR 2). Seed: data-model §9.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

select has_function('public', 'update_channel_topic', array['uuid', 'uuid', 'text'],
  'update_channel_topic(actor, channel, topic) exists');

-- Vikram (member of #finance) sets the topic
create temp table r on commit drop as
select public.update_channel_topic('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002',
  'Budgets and invoices') as res;
select is((select res ->> 'ok' from r), 'true', 'AC-11 · Vikram sets the #finance topic');
select is((select res -> 'channel' ->> 'topic' from r), 'Budgets and invoices', 'AC-11 · the returned channel shows the topic');
select is((select topic from public.channel where id = 'c0000000-0000-4000-8000-000000000002'),
  'Budgets and invoices', 'AC-11 · the topic is stored');

-- An empty topic clears it
select public.update_channel_topic('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002', '');
select is((select topic from public.channel where id = 'c0000000-0000-4000-8000-000000000002'), null,
  'AC-11 · an empty topic clears it');

-- Who may not
select is(public.update_channel_topic('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', 'x'),
  '{"ok": false, "code": "not_a_member"}'::jsonb, 'AC-11 · Priya (not in #finance) gets not_a_member');
select is(public.update_channel_topic('a0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'x'),
  '{"ok": false, "code": "channel_not_found"}'::jsonb, 'AC-37 · Meera gets channel_not_found for #general');
select is(public.update_channel_topic('a0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000003', 'x'),
  '{"ok": false, "code": "forbidden_role"}'::jsonb, 'AC-11 · Meera (guest) can''t change the #project-x topic (Q-S3-2)');
select is(public.update_channel_topic('a0000000-0000-4000-8000-000000000002', gen_random_uuid(), 'x'),
  '{"ok": false, "code": "channel_not_found"}'::jsonb, 'AC-37 · an unknown channel gets channel_not_found');

-- Length
select is(public.update_channel_topic('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001',
  repeat('t', 251)),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-11 · a 251-character topic returns validation_failed');

select * from finish();
rollback;
