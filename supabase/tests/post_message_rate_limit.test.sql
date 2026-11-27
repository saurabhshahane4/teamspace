-- post_message rate limit: 10 messages per user per 10 s (docs/api.md §5, ADR-0007). The UI keeps a
-- rate-limited message as "Not sent" (AC-31). Meera posts in #project-x, where she has no seed messages.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'c0000000-0000-4000-8000-000000000003'::uuid as project_x;
grant select on t to service_role;
set local role service_role;

create temp table firsts on commit drop as
select public.post_message((select meera from t), (select project_x from t), null, 'one', '00000000-0000-4000-8000-0000000000a1') as res;
select public.post_message((select meera from t), (select project_x from t), null, 'msg ' || i, gen_random_uuid())
  from generate_series(2, 10) as i;

select is((select count(*)::int from public.message
            where author_id = (select meera from t) and channel_id = (select project_x from t)), 10,
  'AC-31 · ten messages in 10 s are accepted');

create temp table eleventh on commit drop as
select public.post_message((select meera from t), (select project_x from t), null, 'eleven', gen_random_uuid()) as res;
select is((select res ->> 'code' from eleventh), 'rate_limited', 'AC-31 · the 11th message in 10 s returns rate_limited');
select ok((select (res ->> 'retryAfter')::int between 1 and 10 from eleventh),
  'AC-31 · rate_limited carries retryAfter in seconds');
select is((select count(*)::int from public.message where body = 'eleven'), 0, 'AC-31 · nothing is inserted when rate limited');

select is(
  (select res -> 'message' ->> 'id'
     from (select public.post_message((select meera from t), (select project_x from t), null, 'one',
             '00000000-0000-4000-8000-0000000000a1') as res) as again),
  (select res -> 'message' ->> 'id' from firsts),
  'AC-31 · a retry with a known clientMsgId returns the existing message, not rate_limited');

reset role;
select * from finish();
rollback;
