-- Search (docs/trd.md §5.3 "Search"; docs/data-model.md §5, §6; ADR-0018; AC-48): search_messages is
-- a definer function, so what it returns is proven against what each caller's own `select` on
-- `message` returns, role by role, plus the cases one by one: no admin override, no direct message
-- the caller isn't in, nothing deleted, only an edited message's current text, nothing after a leave.
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'd0000000-0000-4000-8000-0000000000a1'::uuid as gus,
       'd0000000-0000-4000-8000-0000000000a2'::uuid as dana,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws,
       (select id from public.channel where name = 'general') as general,
       (select id from public.channel where name = 'finance') as finance,
       (select id from public.channel where name = 'project-x') as project_x;
grant select on t to authenticated, anon, service_role;

-- Gus: a guest invited to nothing. Dana: a member whose name has a second word.
create function pg_temp.add_user(p_id uuid, p_email text, p_name text, p_role public.workspace_role) returns void
language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', p_email, '', now(),
    '{"provider": "email", "providers": ["email"]}', jsonb_build_object('display_name', p_name), now(), now(), '', '', '', '');
  insert into public.profile (id, display_name, avatar_color) values (p_id, p_name, 1);
  insert into public.workspace_member (workspace_id, user_id, role)
  values ('b0000000-0000-4000-8000-000000000001', p_id, p_role);
$$;
select pg_temp.add_user((select gus from t), 'gus-search@acme.test', 'Gus', 'guest');
select pg_temp.add_user((select dana from t), 'dana-search@acme.test', 'Dana Kovacs', 'member');

-- Two conversations: Priya and Vikram; Priya and Meera (they share #project-x). Arjun is in neither.
create temp table c on commit drop as
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)]) -> 'channel' ->> 'id')::uuid as pv,
       (public.start_dm((select priya from t), (select ws from t), array[(select meera from t)]) -> 'channel' ->> 'id')::uuid as pm;
grant select on c to authenticated, anon, service_role;

-- Every message has the word "needle" so one search covers them all. Times are set below so the
-- order is known: newest first is pm, pv, gen_new, edited, reply, fin, px, gen_old.
create function pg_temp.post(p_who uuid, p_channel uuid, p_parent uuid, p_body text) returns uuid language sql as $$
  select ((public.post_message(p_who, p_channel, p_parent, p_body, gen_random_uuid())) -> 'message' ->> 'id')::uuid;
$$;
create temp table m on commit drop as
select pg_temp.post((select priya from t), (select general from t), null, 'needle alpha old') as gen_old,
       pg_temp.post((select vikram from t), (select general from t), null, 'needle alpha new') as gen_new,
       pg_temp.post((select vikram from t), (select finance from t), null, 'needle finance secret') as fin,
       pg_temp.post((select priya from t), (select project_x from t), null, 'needle projectx note') as px,
       pg_temp.post((select priya from t), (select pv from c), null, 'needle dm priya vikram') as pv,
       pg_temp.post((select priya from t), (select pm from c), null, 'needle dm priya meera') as pm,
       pg_temp.post((select vikram from t), (select general from t), null, 'needle deleted words') as del,
       pg_temp.post((select vikram from t), (select general from t), null, 'needle before zebra') as edited;
grant select on m to authenticated, anon, service_role;
-- the thread reply of Arjun's under the old message
create temp table r on commit drop as
select pg_temp.post((select arjun from t), (select general from t), (select gen_old from m), 'needle alpha reply') as reply;
grant select on r to authenticated, anon, service_role;

select public.delete_message((select vikram from t), (select del from m));
select public.edit_message((select vikram from t), (select edited from m), 'needle after edit');

update public.message x set created_at = now() - v.ago
  from (values ((select pm from m), interval '20 minutes'), ((select pv from m), interval '30 minutes'),
               ((select gen_new from m), interval '1 hour'), ((select edited from m), interval '90 minutes'),
               ((select reply from r), interval '2 hours'), ((select fin from m), interval '3 hours'),
               ((select px from m), interval '4 hours'), ((select gen_old from m), interval '5 hours'),
               ((select del from m), interval '6 hours')) as v(id, ago)
 where x.id = v.id;

-- What a search returns for someone, as bodies in the order returned
create function pg_temp.found(p_who uuid, p_words text[] default array['needle'], p_in text default null,
                              p_authors uuid[] default null, p_prefix text default null,
                              p_phrases text[] default '{}', p_limit int default 51) returns text[]
language plpgsql as $$
declare r text[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_who, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select coalesce(array_agg(s.body order by s.created_at desc, s.message_id desc), '{}') into r
    from public.search_messages('b0000000-0000-4000-8000-000000000001', p_words, p_phrases, p_prefix, p_in,
                                p_authors, null, null, p_limit) s;
  reset role;
  return r;
end;
$$;
grant execute on function pg_temp.found(uuid, text[], text, uuid[], text, text[], int) to authenticated;

-- ---- a member (Priya: #general, #project-x, her two conversations; not #finance) ----
select is(pg_temp.found((select priya from t)),
  array['needle dm priya meera', 'needle dm priya vikram', 'needle alpha new', 'needle after edit',
        'needle alpha reply', 'needle projectx note', 'needle alpha old'],
  'AC-48 c1 · a member finds, newest first, what she can read: channels, a thread reply and her conversations');
select ok('needle alpha reply' = any (pg_temp.found((select priya from t))),
  'AC-48 c2 · a thread reply is found');
select is(pg_temp.found((select priya from t), array['finance']), '{}'::text[],
  'AC-07 · a private channel she is not in never matches');
select is(pg_temp.found((select priya from t), array['needle'], 'finance'), '{}'::text[],
  'AC-07 · in:#finance finds nothing for a non-member, as for a channel that doesn''t exist');
select is(pg_temp.found((select priya from t), array['needle'], 'no-such-channel'), '{}'::text[],
  'AC-48 · in: a channel that doesn''t exist finds nothing');
select is(pg_temp.found((select priya from t), array['needle'], 'general'),
  array['needle alpha new', 'needle after edit', 'needle alpha reply', 'needle alpha old'],
  'AC-48 c3 · in:#general narrows to that channel');
select is(pg_temp.found((select priya from t), array['needle'], null, array[(select vikram from t)]),
  array['needle alpha new', 'needle after edit'],
  'AC-48 c4 · from: narrows to those authors (Vikram''s #finance message stays hidden)');
select is(pg_temp.found((select priya from t), array['needle'], null, array[]::uuid[]), '{}'::text[],
  'AC-48 · from: a person who matches no one finds nothing');

-- ---- an admin who is not a member of the private channel or the conversations ----
select is(pg_temp.found((select arjun from t)),
  array['needle alpha new', 'needle after edit', 'needle alpha reply', 'needle alpha old'],
  'AC-07 · an admin gets only #general: no private channel, no override');
select is(pg_temp.found((select arjun from t), array['dm']), '{}'::text[],
  'AC-45 · an admin finds no conversation he isn''t part of');
select is(pg_temp.found((select arjun from t), array['needle'], 'finance'), '{}'::text[],
  'AC-07 · an admin''s in:#finance finds nothing');

-- ---- Vikram: #general and #finance and the conversation with Priya ----
select is(pg_temp.found((select vikram from t)),
  array['needle dm priya vikram', 'needle alpha new', 'needle after edit', 'needle alpha reply',
        'needle finance secret', 'needle alpha old'],
  'AC-48 c1 · a member of the private channel finds its messages');
select is(pg_temp.found((select vikram from t), array['needle'], 'finance'), array['needle finance secret'],
  'AC-48 c3 · in:#finance for a member of it');
select is(pg_temp.found((select vikram from t), array['projectx']), '{}'::text[],
  'AC-07 · he finds nothing of #project-x, nor of Priya and Meera''s conversation');

-- ---- guests ----
select is(pg_temp.found((select meera from t)),
  array['needle dm priya meera', 'needle projectx note'],
  'AC-09 · an invited guest finds #project-x and her own conversation, not #general');
select is(pg_temp.found((select gus from t)), '{}'::text[], 'AC-09 · an uninvited guest finds nothing');

-- ---- direct messages ----
select ok('needle dm priya vikram' = any (pg_temp.found((select priya from t))) and
          'needle dm priya vikram' = any (pg_temp.found((select vikram from t))),
  'AC-45 · both participants find a message of their conversation');
select ok(not ('needle dm priya vikram' = any (pg_temp.found((select meera from t))))
      and not ('needle dm priya vikram' = any (pg_temp.found((select arjun from t))))
      and not ('needle dm priya meera' = any (pg_temp.found((select vikram from t))))
      and not ('needle dm priya meera' = any (pg_temp.found((select dana from t)))),
  'AC-45 · a guest, an admin and a member outside a conversation never find its messages');

-- ---- deleted and edited ----
select is(pg_temp.found((select vikram from t), array['deleted']), '{}'::text[],
  'AC-18 · a deleted message never matches, even for its author');
select is(pg_temp.found((select vikram from t), array['zebra']), '{}'::text[],
  'AC-48 c5 · the old text of an edited message doesn''t match');
select is(pg_temp.found((select vikram from t), array['after', 'edit']), array['needle after edit'],
  'AC-48 c5 · the new text of an edited message does');

-- ---- words, phrases, prefix ----
select is(pg_temp.found((select priya from t), array['alpha', 'new']), array['needle alpha new'],
  'AC-48 · every word must appear');
select is(pg_temp.found((select priya from t), array['alpha', 'zzzz']), '{}'::text[], 'AC-48 · all words, or nothing');
select is(pg_temp.found((select priya from t), '{}', null, null, null, array['alpha new']), array['needle alpha new'],
  'AC-48 · a phrase matches the words next to each other');
select is(pg_temp.found((select priya from t), '{}', null, null, null, array['new alpha']), '{}'::text[],
  'AC-48 · a phrase keeps the order');
select is(pg_temp.found((select priya from t), '{}', null, null, 'alph'),
  array['needle alpha new', 'needle alpha reply', 'needle alpha old'],
  'AC-48 · the word being typed matches by prefix');
select is(pg_temp.found((select priya from t), '{}', null, null, 'a'), '{}'::text[],
  'AC-48 · a one-letter prefix is a whole word, not a wildcard');
select is(pg_temp.found((select priya from t), array['NEEDLE']), pg_temp.found((select priya from t)),
  'AC-48 · case doesn''t matter');

-- ---- paging and both ways of finding the newest ----
select is(pg_temp.found((select priya from t), array['needle'], null, null, null, '{}', 2),
  (pg_temp.found((select priya from t)))[1:2],
  'AC-48 · a short page is the start of the long one (newest-first scan and index agree)');
create function pg_temp.page_two(p_who uuid) returns text[] language plpgsql as $$
declare r text[]; last_at timestamptz; last_id uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_who, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select s.created_at, s.message_id into last_at, last_id
    from public.search_messages('b0000000-0000-4000-8000-000000000001', array['needle'], '{}', null, null, null, null, null, 3) s
   order by s.created_at asc, s.message_id asc limit 1;
  select coalesce(array_agg(s.body order by s.created_at desc, s.message_id desc), '{}') into r
    from public.search_messages('b0000000-0000-4000-8000-000000000001', array['needle'], '{}', null, null, null,
                                last_at, last_id, 3) s;
  reset role;
  return r;
end;
$$;
grant execute on function pg_temp.page_two(uuid) to authenticated;
select is(pg_temp.page_two((select priya from t)),
  array['needle after edit', 'needle alpha reply', 'needle projectx note'],
  'AC-48 · the cursor continues after the last row of the previous page');

-- ---- hostile input never raises and never widens the result ----
select lives_ok($$
  select pg_temp.found((select priya from t),
    array[$q$'; drop table public.message; --$q$, '&', '|', '!', ':*', '(', ')', '<->', '\', '%', '_', 'a:b', 'needle:*'],
    $q$' or 1=1 --$q$, null, $q$'$q$, array[$q$"$q$, '& |', '!!', '\'])
  $$, 'AC-48 · punctuation, quotes and tsquery operators are text, never a syntax error');
select is(pg_temp.found((select priya from t), array['&', '|', '!', ':*', '(', ')', '<->', '\', '%']), '{}'::text[],
  'AC-48 · only punctuation searches for nothing');
select is(pg_temp.found((select priya from t), array['needle:*', 'alpha&new']), array['needle alpha new'],
  'AC-48 · operators inside a word are stripped, so it is still a plain word search');
select is(pg_temp.found((select priya from t), '{}'), '{}'::text[], 'AC-48 · no words, no results');
select ok(private.search_tsquery(null, null, null) is null, 'AC-48 · nothing to search gives no query');

-- ---- someone who leaves a private channel stops finding it at once ----
select public.add_channel_member((select vikram from t), (select finance from t), (select priya from t));
select ok('needle finance secret' = any (pg_temp.found((select priya from t))),
  'AC-14 · once added to #finance she finds its messages');
select public.leave_channel((select priya from t), (select finance from t));
select ok(not ('needle finance secret' = any (pg_temp.found((select priya from t)))),
  'AC-15 · after she leaves, #finance no longer matches');

-- ---- equivalence: exactly what the caller's own select on message returns ----
create function pg_temp.own_select(p_who uuid) returns text[] language plpgsql as $$
declare r text[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_who, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select coalesce(array_agg(x.body order by x.body), '{}') into r
    from public.message x
   where x.deleted_at is null and to_tsvector('simple', x.body) @@ to_tsquery('simple', 'needle');
  reset role;
  return r;
end;
$$;
grant execute on function pg_temp.own_select(uuid) to authenticated;
create function pg_temp.sorted(p text[]) returns text[] language sql as $$ select coalesce(array_agg(b order by b), '{}') from unnest(p) b $$;

select is(pg_temp.sorted(pg_temp.found((select priya from t))), pg_temp.own_select((select priya from t)),
  'AC-48 · member: search = her own select on message');
select is(pg_temp.sorted(pg_temp.found((select arjun from t))), pg_temp.own_select((select arjun from t)),
  'AC-07 · admin who isn''t a member: search = his own select on message');
select is(pg_temp.sorted(pg_temp.found((select vikram from t))), pg_temp.own_select((select vikram from t)),
  'AC-48 · member of the private channel: search = his own select on message');
select is(pg_temp.sorted(pg_temp.found((select meera from t))), pg_temp.own_select((select meera from t)),
  'AC-09 · invited guest: search = her own select on message');
select is(pg_temp.sorted(pg_temp.found((select gus from t))), pg_temp.own_select((select gus from t)),
  'AC-09 · uninvited guest: search = his own select on message');
select is(pg_temp.sorted(pg_temp.found((select dana from t))), pg_temp.own_select((select dana from t)),
  'AC-45 · member outside every private place: search = her own select on message');

-- ---- grants ----
set local role anon;
select throws_ok($$ select * from public.search_messages('b0000000-0000-4000-8000-000000000001', array['needle']) $$,
  '42501', null, 'AC-48 · anon cannot search');
reset role;
set local role service_role;
select throws_ok($$ select * from public.search_messages('b0000000-0000-4000-8000-000000000001', array['needle']) $$,
  '42501', null, 'AC-48 · service_role cannot search (the caller must be a signed-in person)');
reset role;
select ok(not has_function_privilege('anon', 'public.find_people(uuid, text)', 'execute')
      and has_function_privilege('authenticated', 'public.find_people(uuid, text)', 'execute'),
  'AC-50 · find_people is for authenticated only');

-- ---- find_people ----
create function pg_temp.people(p_who uuid, p_q text) returns text[] language plpgsql as $$
declare r text[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_who, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select coalesce(array_agg(f.display_name order by f.display_name), '{}') into r
    from public.find_people('b0000000-0000-4000-8000-000000000001', p_q) f;
  reset role;
  return r;
end;
$$;
grant execute on function pg_temp.people(uuid, text) to authenticated;
select is(pg_temp.people((select priya from t), 'v'), array['Vikram'], 'AC-50 · a name starts with the text');
select is(pg_temp.people((select priya from t), 'kov'), array['Dana Kovacs'], 'AC-50 · any word of a name starts with the text');
select is(pg_temp.people((select priya from t), 'priya'), '{}'::text[], 'AC-50 · never the caller');
select is(pg_temp.people((select priya from t), '%'), '{}'::text[], 'AC-50 · % is a character, not a wildcard');
select is(pg_temp.people((select priya from t), ''),
  array['Arjun', 'Dana Kovacs', 'Meera', 'Vikram'],
  'AC-44 · a member may message members, admins and a guest she shares a channel with (not Gus)');
select is(pg_temp.people((select meera from t), ''), array['Priya'],
  'AC-44 · a guest finds only the people she shares a channel with');

select * from finish();
rollback;
