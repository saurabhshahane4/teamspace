import { Hash, Lock } from "lucide-react";
import Link from "next/link";
import type { ChannelVisibility } from "@/lib/contracts/channels";

export interface SidebarChannel {
  id: string;
  name: string;
  visibility: ChannelVisibility;
}

interface ChannelSidebarProps {
  workspaceId: string;
  channels: SidebarChannel[];
  activeChannelId: string;
}

/**
 * SCR-02 sidebar, Slice 1 version (AC-12): every channel the caller belongs to, from
 * `sidebar_state` under RLS, so private channels they aren't in never appear (AC-07). Unread and
 * mention counts arrive with Slices 5 and 6; "+", Browse and Invite with Slices 3 and 4.
 */
export function ChannelList({ workspaceId, channels, activeChannelId }: ChannelSidebarProps) {
  return (
    <nav aria-label="Channels" className="flex flex-col gap-100 p-300">
      <h2 className="small px-200 text-sidebar-text">Channels</h2>
      {channels.length === 0 ? (
        <p className="small px-200 text-sidebar-text">You&apos;re not in any channels yet.</p>
      ) : (
        <ul className="flex flex-col">
          {channels.map((channel) => {
            const Icon = channel.visibility === "private" ? Lock : Hash;
            return (
              <li key={channel.id}>
                <Link
                  href={`/w/${workspaceId}/c/${channel.id}`}
                  aria-current={channel.id === activeChannelId ? "page" : undefined}
                  className="flex h-row items-center gap-150 rounded-sm px-200 body text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus aria-[current=page]:bg-accent aria-[current=page]:text-on-accent"
                >
                  <Icon aria-hidden size={14} className="shrink-0" />
                  <span className="truncate">{channel.name}</span>
                  {channel.visibility === "private" && <span className="sr-only">(private)</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

/**
 * The frame's sidebar: fixed at tablet width and up; behind a "Channels" disclosure on narrow
 * screens (handoff §4, responsive).
 */
export function ChannelSidebar(props: ChannelSidebarProps) {
  return (
    <aside className="hidden w-sidebar shrink-0 overflow-y-auto bg-sidebar tablet:block">
      <ChannelList {...props} />
    </aside>
  );
}

export function NarrowChannelMenu(props: ChannelSidebarProps) {
  return (
    <details className="bg-sidebar text-sidebar-text tablet:hidden">
      <summary className="cursor-pointer px-400 py-200 body-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus">
        Channels
      </summary>
      <ChannelList {...props} />
    </details>
  );
}
