-- Slice 19 · timers.changed names the row `timerId`, not `id` (docs/data-model.md §7.2; AC-93,
-- AC-94). realtime.send uses a payload's `id` as the broadcast's own delivery id (it adds one when
-- absent), and the app treats `id` as that delivery field (src/lib/contracts/activity.ts), so the
-- row's id gets a name of its own. Replaces private.timers_broadcast() from
-- 20261203300000_slice19_timers.sql only; the triggers keep using it.

create or replace function private.timers_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_id uuid;
begin
  if tg_table_name = 'scheduled_message' then
    v_owner := case when tg_op = 'DELETE' then old.author_id else new.author_id end;
  else
    v_owner := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  end if;
  v_id := case when tg_op = 'DELETE' then old.id else new.id end;
  perform realtime.send(
    jsonb_build_object(
      'type', 'timers.changed',
      'kind', case when tg_table_name = 'scheduled_message' then 'scheduled' else 'reminder' end,
      'timerId', v_id,
      'v', 1
    ),
    'timers.changed',
    'user:' || v_owner::text,
    true
  );
  return null;
end;
$$;

revoke all on function private.timers_broadcast() from public, anon, authenticated;
