import type { SupabaseClient } from "@supabase/supabase-js";
import { loadChannelFacts, type ChannelFacts, type Decision } from "@/lib/authz/authorize";
import { authorizeWorkspaceMember } from "@/lib/authz/workspace-admin";
import type { ErrorCode } from "@/lib/contracts/errors";
import type { Database } from "@/lib/supabase/database.types";

// Slice 17 · authorize() for the sidebar routes (docs/api.md §3.5c; PRD §2.2 "Star conversations,
// arrange personal sidebar sections": every role, private to them; AC-83 to AC-85). The write
// functions check the same rules again inside their transaction (ADR-0004).

type Db = SupabaseClient<Database>;

/**
 * Starring a conversation or moving it to a section: anyone in it, whatever their role, as for
 * mute (AC-53). A direct message exists only for its participants (AC-45); a guest outside a
 * channel, and anyone who can't read a private one, get the answer for an unknown id (AC-37); a
 * public channel the caller can read without being in it gives `not_a_member`.
 */
export function decideSidebarConversation(facts: ChannelFacts): Decision {
  if (!facts.channel) return { allowed: false, code: "channel_not_found", workspaceId: null };
  const { workspaceId, visibility, kind = "channel" } = facts.channel;
  const deny = (code: ErrorCode): Decision => ({ allowed: false, code, workspaceId });
  if (facts.role === null) return { allowed: false, code: "channel_not_found", workspaceId: null };
  if (facts.isChannelMember) return { allowed: true, workspaceId };
  if (kind !== "channel" || visibility === "private" || facts.role === "guest")
    return deny("channel_not_found");
  return deny("not_a_member");
}

export async function authorizeSidebarConversation(
  db: Db,
  actorId: string,
  resource: { channelId: string },
): Promise<Decision> {
  return decideSidebarConversation(await loadChannelFacts(db, actorId, resource.channelId));
}

/** What is known about a personal section, from the service client. */
export interface SectionFacts {
  /** null when no section has the id. */
  section: { ownerId: string; workspaceId: string } | null;
  /** `authorizeWorkspaceMember` for the actor in the section's workspace. */
  standing: Decision | null;
}

/**
 * Renaming, deleting or collapsing a personal section: the owner's own, while they are still in its
 * workspace. Anyone else's section looks like an unknown one (`section_not_found`); the denial is
 * audited against the workspace only when the actor is a member of it. A deactivated owner is told
 * why (`member_deactivated`), as on every other workspace route.
 */
export function decideSection(actorId: string, facts: SectionFacts): Decision {
  const { section, standing } = facts;
  if (!section || !standing)
    return { allowed: false, code: "section_not_found", workspaceId: null };
  const audited = standing.allowed || standing.code === "member_deactivated";
  const deny = (code: ErrorCode): Decision => ({
    allowed: false,
    code,
    workspaceId: audited ? section.workspaceId : null,
  });
  if (section.ownerId !== actorId) return deny("section_not_found");
  if (!standing.allowed)
    return standing.code === "member_deactivated"
      ? deny("member_deactivated")
      : deny("section_not_found");
  return { allowed: true, workspaceId: section.workspaceId };
}

export async function authorizeSection(
  db: Db,
  actorId: string,
  resource: { sectionId: string },
): Promise<Decision> {
  const { data, error } = await db
    .from("sidebar_section")
    .select("user_id, workspace_id")
    .eq("id", resource.sectionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return decideSection(actorId, { section: null, standing: null });
  const standing = await authorizeWorkspaceMember(db, actorId, { workspaceId: data.workspace_id });
  return decideSection(actorId, {
    section: { ownerId: data.user_id, workspaceId: data.workspace_id },
    standing,
  });
}
