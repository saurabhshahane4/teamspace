"use client";

import { ChevronDown, ChevronRight, FolderPlus, Settings2 } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useMentionCounts } from "@/lib/mentions/counts";
import {
  arrangeSidebar,
  sectionOf,
  type PersonalSidebar,
  type SidebarGroup,
  type SidebarItem,
} from "@/lib/sidebar/arrange";
import { usePersonalSidebar, type PersonalSidebarApi } from "@/lib/sidebar/store";
import { ChannelLink } from "./channel-link";
import { MenuButton, type MenuGroup } from "./conversation-menu";
import { DeleteSectionDialog, SectionNameDialog } from "./section-dialog";

type DialogRequest =
  | { kind: "create"; moveChannelId?: string }
  | { kind: "rename"; sectionId: string; name: string }
  | { kind: "delete"; sectionId: string; name: string };
/** `key` mounts each opening afresh. */
type Dialog = DialogRequest & { key: number };

interface SidebarSectionsProps {
  workspaceId: string;
  /** "channels": Starred, the personal sections and Channels; "dms": Direct messages. */
  part: "channels" | "dms";
  channels: SidebarItem[];
  dms: SidebarItem[];
  initial: PersonalSidebar;
  activeChannelId: string | null;
  /** Beside the Channels heading ("+", members and admins) or the Direct messages one (New message). */
  headingAction?: ReactNode;
  /** Shown when the person has no channels, or no direct messages, at all. */
  emptyText: string;
}

/**
 * SCR-02 sidebar sections (Slice 17, AC-83 to AC-85). Starred on top, then the person's own
 * sections, then Channels and Direct messages. Each heading collapses and expands its section; a
 * collapsed section still shows the open conversation and any with unread mentions, and the state
 * is stored per person, so it follows them to other tabs and devices (AC-83). Each row has "More
 * options": Star or Unstar (AC-84) and "Move to…" (AC-85). Both copies of the sidebar (wide and
 * narrow) and the header's star share one store (`usePersonalSidebar`).
 */
export function SidebarSections({
  workspaceId,
  part,
  channels,
  dms,
  initial,
  activeChannelId,
  headingAction,
  emptyText,
}: SidebarSectionsProps) {
  const sidebar = usePersonalSidebar(initial);
  const live = useMentionCounts();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const personal = sidebar?.state ?? initial;
  const groups = arrangeSidebar(channels, dms, personal, {
    activeId: activeChannelId,
    mentionsOf: (id) => live?.counts[id],
  }).filter((group) => (part === "dms" ? group.kind === "dms" : group.kind !== "dms"));

  const report = (ok: boolean) => setError(ok ? null : "Couldn't change the sidebar. Try again.");

  return (
    <>
      {error && (
        <p role="alert" className="small px-200 text-danger">
          {error}
        </p>
      )}
      {groups.map((group) => (
        <Section
          key={group.key}
          group={group}
          workspaceId={workspaceId}
          sidebar={sidebar}
          personal={personal}
          activeChannelId={activeChannelId}
          headingAction={
            group.kind === "channels" || group.kind === "dms" ? headingAction : undefined
          }
          emptyText={
            (group.kind === "channels" && channels.length === 0) ||
            (group.kind === "dms" && dms.length === 0)
              ? emptyText
              : null
          }
          report={report}
          openDialog={(next) => setDialog({ ...next, key: Date.now() })}
        />
      ))}
      {part === "channels" && sidebar && (
        <button
          type="button"
          onClick={() => setDialog({ kind: "create", key: Date.now() })}
          className="flex h-row items-center gap-150 rounded-md px-200 body text-sidebar-text hover:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus"
        >
          <FolderPlus aria-hidden size={14} className="shrink-0" />
          New section
        </button>
      )}
      {sidebar && dialog?.kind === "create" && (
        <SectionNameDialog
          key={dialog.key}
          open
          title="New section"
          action="Create"
          submit={async (name) => {
            const result = await sidebar.createSection(name);
            // "Move to… › New section…": the conversation goes into the new section.
            if (result.ok && result.sectionId && dialog.moveChannelId)
              report((await sidebar.move(dialog.moveChannelId, result.sectionId)).ok);
            return result;
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {sidebar && dialog?.kind === "rename" && (
        <SectionNameDialog
          key={dialog.key}
          open
          title="Rename section"
          action="Save"
          initialName={dialog.name}
          submit={(name) => sidebar.renameSection(dialog.sectionId, name)}
          onClose={() => setDialog(null)}
        />
      )}
      {sidebar && dialog?.kind === "delete" && (
        <DeleteSectionDialog
          key={dialog.key}
          open
          name={dialog.name}
          confirm={() => sidebar.deleteSection(dialog.sectionId)}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

function Section({
  group,
  workspaceId,
  sidebar,
  personal,
  activeChannelId,
  headingAction,
  emptyText,
  report,
  openDialog,
}: {
  group: SidebarGroup;
  workspaceId: string;
  sidebar: PersonalSidebarApi | null;
  personal: PersonalSidebar;
  activeChannelId: string | null;
  headingAction?: ReactNode;
  emptyText: string | null;
  report: (ok: boolean) => void;
  openDialog: (dialog: DialogRequest) => void;
}) {
  const listId = useId();
  const hidden = group.items.length - group.shown.length;
  const Chevron = group.collapsed ? ChevronRight : ChevronDown;
  return (
    <section
      data-sidebar-section={group.kind}
      data-collapsed={group.collapsed || undefined}
      aria-labelledby={`${listId}-heading`}
      className="flex flex-col gap-100"
    >
      <div className="flex items-center justify-between gap-100 pl-100">
        <h2 id={`${listId}-heading`} className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={!group.collapsed}
            aria-controls={listId}
            disabled={!sidebar}
            onClick={async () => {
              if (sidebar) report((await sidebar.setCollapsed(group.key, !group.collapsed)).ok);
            }}
            className="flex h-row w-full min-w-0 items-center gap-100 rounded-sm px-100 small text-sidebar-text hover:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus"
          >
            <Chevron aria-hidden size={14} className="shrink-0" />
            <span className="truncate">{group.title}</span>
          </button>
        </h2>
        {headingAction}
        {group.kind === "section" && sidebar && (
          <MenuButton
            label={`Options for section ${group.title}`}
            icon={<Settings2 aria-hidden size={14} />}
            groups={[
              {
                choices: [
                  {
                    label: "Rename section",
                    onSelect: () =>
                      openDialog({ kind: "rename", sectionId: group.key, name: group.title }),
                  },
                  {
                    label: "Delete section",
                    onSelect: () =>
                      openDialog({ kind: "delete", sectionId: group.key, name: group.title }),
                  },
                ],
              },
            ]}
          />
        )}
      </div>
      {emptyText && !group.collapsed && (
        <p className="small px-200 text-sidebar-text">{emptyText}</p>
      )}
      <ul id={listId} className="flex flex-col">
        {group.shown.map((item) => (
          <li key={item.id} className="group/row relative flex items-center">
            <div className="min-w-0 flex-1">
              <ChannelLink
                href={`/w/${workspaceId}/c/${item.id}`}
                name={item.name}
                visibility={item.visibility}
                kind={item.kind}
                channelId={item.id}
                active={item.id === activeChannelId}
                unreadCount={item.unreadCount}
                mentionCount={item.mentionCount}
              />
            </div>
            {sidebar && (
              <MenuButton
                label={`More options for ${item.name}`}
                className="opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
                groups={rowMenu(item, sidebar, personal, report, openDialog)}
              />
            )}
          </li>
        ))}
      </ul>
      {group.collapsed && hidden > 0 && (
        <p className="sr-only">
          {hidden} more in {group.title}, collapsed
        </p>
      )}
    </section>
  );
}

/** A row's "More options": Star or Unstar (AC-84), then "Move to…" (AC-85). */
function rowMenu(
  item: SidebarItem,
  sidebar: PersonalSidebarApi,
  personal: PersonalSidebar,
  report: (ok: boolean) => void,
  openDialog: (dialog: DialogRequest) => void,
): MenuGroup[] {
  const starred = sidebar.isStarred(item.id);
  const placed = personal.placements[item.id];
  const current = sectionOf(item, { ...personal, stars: [] });
  const home = item.kind === "channel" ? "Channels" : "Direct messages";
  const moves = [
    ...personal.sections
      .filter((section) => section.id !== current)
      .map((section) => ({
        label: section.name,
        onSelect: async () => report((await sidebar.move(item.id, section.id)).ok),
      })),
    ...(placed && current !== "channels" && current !== "dms"
      ? [{ label: home, onSelect: async () => report((await sidebar.move(item.id, null)).ok) }]
      : []),
    {
      label: "New section…",
      onSelect: () => openDialog({ kind: "create", moveChannelId: item.id }),
    },
  ];
  return [
    {
      choices: [
        {
          label: starred ? "Unstar" : "Star",
          onSelect: async () => report((await sidebar.setStarred(item.id, !starred)).ok),
        },
      ],
    },
    { label: "Move to…", choices: moves },
  ];
}
