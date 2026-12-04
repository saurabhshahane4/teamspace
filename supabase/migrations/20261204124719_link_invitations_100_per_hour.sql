-- ADR-0030 (supersedes ADR-0022's per-link limit): an invite link may send 100 invitation emails per
-- hour instead of 20, so one link can bring in a 100-person group. The workspace's 100 invitations
-- per hour (api.md §5) and the 10-minute repeat guard per address are unchanged. AC-76.
-- Same signature, so the existing grants (service_role only) carry over.

create or replace function public.request_link_invitation(
  p_token_hash bytea,
  p_email text,
  p_invitation_token_hash bytea,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.channel_invite_link%rowtype;
  v_problem text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
  v_quiet constant jsonb := jsonb_build_object('ok', true, 'send', false);
begin
  select * into v_link from public.channel_invite_link where token_hash = p_token_hash for update;
  v_problem := private.invite_link_problem(v_link);
  if v_problem is not null then
    return jsonb_build_object('ok', false, 'code', v_problem);
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 254
     or p_invitation_token_hash is null or octet_length(p_invitation_token_hash) <> 32 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- Serialise per workspace, as create_invitation does, so the limits and pending checks can't race.
  perform 1 from public.workspace where id = v_link.workspace_id for update;

  -- api.md §5: 100 per link per hour (ADR-0030), and the workspace's 100 invitations per hour.
  if (select count(*) from public.invitation
       where invite_link_id = v_link.id and created_at > now() - interval '1 hour') >= 100
     or (select count(*) from public.invitation
          where workspace_id = v_link.workspace_id and created_at > now() - interval '1 hour') >= 100 then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;

  -- Quiet cases: already in the workspace, deactivated there, holding an admin's pending invitation
  -- (Q-S15-2), or sent one through this link in the last 10 minutes.
  if exists (
       select 1 from public.workspace_member wm join auth.users u on u.id = wm.user_id
        where wm.workspace_id = v_link.workspace_id and lower(u.email) = v_email)
     or exists (
       select 1 from public.workspace_member_deactivated wd join auth.users u on u.id = wd.user_id
        where wd.workspace_id = v_link.workspace_id and lower(u.email) = v_email)
     or exists (
       select 1 from public.invitation
        where workspace_id = v_link.workspace_id and email = v_email and status = 'pending'
          and invite_link_id is null and expires_at > now())
     or exists (
       select 1 from public.invitation
        where invite_link_id = v_link.id and email = v_email and created_at > now() - interval '10 minutes') then
    return v_quiet;
  end if;

  -- An earlier pending invitation (from a link, or an expired one) is replaced, as Q-S4-7.
  update public.invitation set status = 'revoked'
   where workspace_id = v_link.workspace_id and email = v_email and status = 'pending';

  insert into public.invitation (workspace_id, email, role, invited_by, token_hash, invite_link_id)
  values (v_link.workspace_id, v_email, v_link.role, v_link.created_by, p_invitation_token_hash, v_link.id)
  returning id into v_id;
  insert into public.invitation_channel (invitation_id, channel_id) values (v_id, v_link.channel_id);

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id, metadata)
  values (v_link.workspace_id, null, 'invitation.created', 'allowed', 'invitation', v_id, v_link.channel_id, p_request_id,
          jsonb_build_object('role', v_link.role, 'inviteLinkId', v_link.id));

  return jsonb_build_object(
    'ok', true,
    'send', true,
    'email', v_email,
    'role', v_link.role,
    'workspaceName', (select name from public.workspace where id = v_link.workspace_id)
  );
end;
$$;
