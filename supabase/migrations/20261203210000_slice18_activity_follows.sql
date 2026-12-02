-- Slice 18 · Activity's thread replies follow thread follows (AC-51 as reworded in PRD v1.5, AC-90,
-- FF-5; docs/plans/slice-18.md §3.1, Q-S18-6). Kept apart from 20261203200000_slice18_thread_follows.sql
-- so that Slice 19's Activity change (a "Reminder" item) can be reconciled against exactly this file.
--
-- Replaces two functions, with the same signatures, grants and triggers:
--   public.activity_feed(uuid, timestamptz, uuid, integer, boolean)  (from Slice 11)
--   private.activity_created_broadcast()                              (from Slice 11)
-- The only change in each is who is "in" a thread: the people with a `thread_follow` row that is
-- following, instead of the thread's author and everyone who replied. Mentions and conversation
-- items are unchanged; `activity_unread_count` calls `activity_feed` and so follows on its own.

-- AC-51: the caller's activity items in a workspace. `security invoker`: `message`, `channel`,
-- `message_mention`, `channel_member` and now `thread_follow` are read under the caller's RLS, so a
-- person removed from a private channel, an admin who isn't a participant, or a guest outside a
-- channel gets nothing of it. Three branches: the caller's mentions, the messages of conversations
-- they're in, and replies in threads they follow (AC-90). An unfollowed thread's replies are no
-- items; a mention in it still is (branch 1).
create or replace function public.activity_feed(
  ws uuid,
  p_before_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 21,
  p_unread_only boolean default false
)
returns table (
  message_id uuid,
  channel_id uuid,
  parent_id uuid,
  kind text,
  body text,
  author_id uuid,
  created_at timestamptz,
  channel_name text,
  channel_kind public.channel_kind,
  channel_visibility public.channel_visibility,
  muted boolean,
  unread boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with threads as (
    select tf.message_id as id
      from public.thread_follow tf
     where tf.user_id = (select auth.uid()) and tf.following
  ),
  cand as (
    select m.id, 1 as prio
      from public.message_mention mm
      join public.message m on m.id = mm.message_id
      join public.channel c on c.id = m.channel_id and c.workspace_id = ws
     where mm.user_id = (select auth.uid())
       and m.deleted_at is null
       and m.author_id <> (select auth.uid())
       and m.created_at > now() - interval '30 days'
    union all
    select m.id, 2
      from public.channel_member cm
      join public.channel c on c.id = cm.channel_id and c.workspace_id = ws and c.kind <> 'channel'
      join public.message m on m.channel_id = c.id and m.parent_id is null
     where cm.user_id = (select auth.uid())
       and m.deleted_at is null
       and m.author_id <> (select auth.uid())
       and m.created_at > now() - interval '30 days'
       and m.created_at >= cm.joined_at
    union all
    select m.id, 3
      from threads t
      join public.message m on m.parent_id = t.id
      join public.channel c on c.id = m.channel_id and c.workspace_id = ws
     where m.deleted_at is null
       and m.author_id <> (select auth.uid())
       and m.created_at > now() - interval '30 days'
  ),
  best as (
    select id, min(prio) as prio from cand group by id
  ),
  items as (
    select m.id as message_id,
           m.channel_id,
           m.parent_id,
           case b.prio when 1 then 'mention' when 2 then 'dm' else 'reply' end as kind,
           m.body,
           m.author_id,
           m.created_at,
           case when c.kind = 'channel' then c.name end as channel_name,
           c.kind as channel_kind,
           c.visibility as channel_visibility,
           (mu.user_id is not null) as muted,
           (
             ar.message_id is null
             and case b.prio
                   when 1 then mm.seen_at is null
                   when 2 then mu.user_id is null and m.seq > coalesce(cm.last_read_seq, 0)
                   else mu.user_id is null
                 end
           ) as unread
      from best b
      join public.message m on m.id = b.id
      join public.channel c on c.id = m.channel_id
      left join public.message_mention mm
        on mm.message_id = m.id and mm.user_id = (select auth.uid())
      left join public.channel_member cm
        on cm.channel_id = m.channel_id and cm.user_id = (select auth.uid())
      left join public.channel_mute mu
        on mu.channel_id = m.channel_id and mu.user_id = (select auth.uid())
      left join public.activity_read ar
        on ar.message_id = m.id and ar.user_id = (select auth.uid())
  )
  select i.message_id, i.channel_id, i.parent_id, i.kind, i.body, i.author_id, i.created_at,
         i.channel_name, i.channel_kind, i.channel_visibility, i.muted, i.unread
    from items i
   where (not p_unread_only or i.unread)
     and (p_before_at is null or (i.created_at, i.message_id) < (p_before_at, p_before_id))
   order by i.created_at desc, i.message_id desc
   limit greatest(least(coalesce(p_limit, 21), 100), 0);
$$;

-- AC-51, AC-52, AC-90: a reply tells everyone following the thread except the replier; the browser
-- notification for a thread reply (AC-52, `notify_replies`) rides on this event, so an unfollow stops
-- both. The thread's author is told unless they unfollowed it: on a thread's first reply the
-- follow trigger (`thread_follow_on_reply`) may run after this one (triggers fire in name order),
-- so the author's follow is implied here rather than read. A person who can no longer read the
-- channel gets an id they can do nothing with; the feed re-reads under RLS.
create or replace function private.activity_created_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person uuid;
begin
  if new.parent_id is null then
    return null;
  end if;
  for v_person in
    select tf.user_id
      from public.thread_follow tf
     where tf.message_id = new.parent_id and tf.following
    union
    select p.author_id
      from public.message p
     where p.id = new.parent_id
       and p.kind = 'user'
       and not exists (
         select 1 from public.thread_follow tf
          where tf.message_id = p.id and tf.user_id = p.author_id and not tf.following
       )
  loop
    if v_person = new.author_id then
      continue;
    end if;
    perform realtime.send(
      jsonb_build_object(
        'type', 'activity.created',
        'messageId', new.id,
        'channelId', new.channel_id,
        'v', 1
      ),
      'activity.created',
      'user:' || v_person::text,
      true
    );
  end loop;
  return null;
end;
$$;
