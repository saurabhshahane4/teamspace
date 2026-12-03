"use client";

import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { formatCount } from "@/lib/activity/href";
import { BELOW_DESKTOP_QUERY } from "@/lib/device/pointer";
import { RailLinks } from "./app-rail";
import { useMenuMark } from "./rail-marks";

// AC-103, AC-104 (ADR-0028, SCR-22) · below `desktop` the channel sidebar lives in a drawer: a
// modal <dialog> on the left edge over a scrim, opened from a menu button (in the narrow app bar,
// or at the left of the top bar at tablet width). The page renders the drawer with its sidebar
// (ChannelSidebar); the frame renders the menu buttons. This context joins them.

interface DrawerState {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** A page with a sidebar is showing, so the menu button has something to open. */
  available: boolean;
  setAvailable: (available: boolean) => void;
  workspaceId: string;
  workspaceName: string;
  /** AC-103: the page's title in the app bar (a conversation's name), set by AppBarTitle. */
  title: string | null;
  setTitle: (title: string | null) => void;
  /** A destination was picked in the drawer: focus goes to the new page's heading. */
  pickedDestination: () => void;
}

const DrawerContext = createContext<DrawerState | null>(null);

export function SidebarDrawerProvider({
  workspaceId,
  workspaceName,
  children,
}: {
  workspaceId: string;
  workspaceName: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(false);
  const [title, setTitle] = useState<string | null>(null);
  const picked = useRef(false);
  const pickedDestination = useCallback(() => {
    picked.current = true;
  }, []);
  const pathname = usePathname();
  // AC-103: after picking a conversation in the drawer, focus moves to it (its heading), not back
  // to the menu button, so a screen reader starts at the conversation.
  useEffect(() => {
    if (!picked.current) return;
    picked.current = false;
    // The new page may still be streaming in: look for its heading for up to 2 s, and only while
    // nobody has moved focus elsewhere (the drawer handed it back to the menu button).
    const started = Date.now();
    let frame = 0;
    const settle = () => {
      const heading = document.querySelector<HTMLElement>("main h1");
      const idle =
        document.activeElement === document.body ||
        document.activeElement?.hasAttribute("data-menu-button");
      if (heading && idle) {
        if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
        heading.focus({ preventScroll: true });
        return;
      }
      if (idle && Date.now() - started < 2_000) frame = requestAnimationFrame(settle);
    };
    settle();
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
  const value = useMemo(
    () => ({
      open,
      setOpen,
      available,
      setAvailable,
      workspaceId,
      workspaceName,
      title,
      setTitle,
      pickedDestination,
    }),
    [open, available, workspaceId, workspaceName, title, pickedDestination],
  );
  return <DrawerContext.Provider value={value}>{children}</DrawerContext.Provider>;
}

export function useSidebarDrawer() {
  return useContext(DrawerContext);
}

/** AC-103: a page names itself in the narrow app bar (a conversation: "#general", "Priya"). */
export function AppBarTitle({ title }: { title: string }) {
  const setTitle = useContext(DrawerContext)?.setTitle;
  useEffect(() => {
    setTitle?.(title);
    return () => setTitle?.(null);
  }, [setTitle, title]);
  return null;
}

/**
 * AC-103, AC-104 · the menu button: 44 px, "Open sidebar", with a dot when other conversations
 * have unread messages and a count when any of those mention the person. Hidden on a page without
 * a sidebar (Settings). Placement (narrow app bar or tablet top bar) comes from `className`.
 */
export function MenuButton({ className = "" }: { className?: string }) {
  const drawer = useContext(DrawerContext);
  const mark = useMenuMark();
  if (!drawer?.available) return null;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={drawer.open}
      data-menu-button
      onClick={() => drawer.setOpen(true)}
      className={`relative size-touch shrink-0 items-center justify-center rounded-md text-sidebar-strong hover:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus ${className}`}
    >
      <Menu aria-hidden size={20} />
      <span className="sr-only">Open sidebar</span>
      {mark?.kind === "dot" && (
        <>
          <span
            aria-hidden
            data-menu-mark="dot"
            className="absolute top-200 right-200 size-200 rounded-pill border-2 border-chrome bg-danger"
          />
          <span className="sr-only"> (unread messages)</span>
        </>
      )}
      {mark?.kind === "count" && (
        <span
          data-menu-mark="count"
          className="absolute top-050 right-050 rounded-pill bg-badge-bg px-100 caption text-badge-text"
        >
          {formatCount(mark.count)}
          <span className="sr-only"> {mark.count === 1 ? "mention" : "mentions"}</span>
        </span>
      )}
    </button>
  );
}

/**
 * AC-103, AC-104 · the drawer (SCR-22): the workspace name and Close, the rail's entries (narrow
 * only; the rail shows them at tablet width) and the page's sidebar (`children`, ChannelList). It
 * closes when a destination is picked, the scrim is tapped, Esc is pressed, or it is swiped left
 * (MR-3), and when the window grows to `desktop`, where the sidebar is fixed. The browser returns
 * focus to the menu button; with reduced motion it appears without sliding (globals.css).
 */
export function SidebarDrawer({ children }: { children: ReactNode }) {
  const drawer = useContext(DrawerContext);
  const dialog = useRef<HTMLDialogElement>(null);
  const [dragX, setDragX] = useState(0);
  const pathname = usePathname();
  const setAvailable = drawer?.setAvailable;
  const setOpen = drawer?.setOpen;
  const open = drawer?.open ?? false;

  // This page has a sidebar: the menu buttons show while it's here.
  useEffect(() => {
    setAvailable?.(true);
    return () => {
      setAvailable?.(false);
      setOpen?.(false);
    };
  }, [setAvailable, setOpen]);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      // Focus the current conversation's row (else the current entry, else the first), so the
      // reader starts where they are.
      const current =
        element.querySelector<HTMLElement>('[data-sidebar-item][aria-current="page"]') ??
        element.querySelector<HTMLElement>('[aria-current="page"]');
      (current ?? element.querySelector<HTMLElement>("a[href], button"))?.focus();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  // A destination was picked (the page changed): the drawer goes.
  const close = useCallback(() => setOpen?.(false), [setOpen]);
  useEffect(() => close(), [pathname, close]);

  // At `desktop` the sidebar is fixed in place, so an open drawer closes.
  useEffect(() => {
    const media = window.matchMedia(BELOW_DESKTOP_QUERY);
    const onChange = () => {
      if (!media.matches) close();
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [close]);

  // The scrim, a picked destination and the swipe (MR-3: only swiping it closed), on the element
  // itself: the dialog isn't a control, the links and buttons inside it are.
  const pickedDestination = drawer?.pickedDestination;
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    let start: { x: number; y: number; id: number } | null = null;
    let dx = 0;
    const onClick = (event: MouseEvent) => {
      // The scrim is the dialog's backdrop: a click there lands on the dialog itself, outside its
      // box. A link inside is a destination (this page or another), so the drawer closes too.
      const target = event.target as Element;
      if (target === element) {
        const box = element.getBoundingClientRect();
        const outside =
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom;
        if (outside) close();
        return;
      }
      // A dialog opened from the drawer (New message, Create a channel) handles its own clicks.
      if (target.closest("dialog") !== element) return;
      const link = target.closest<HTMLAnchorElement>("a[href]");
      if (!link) return;
      if (new URL(link.href, window.location.href).pathname !== window.location.pathname) {
        pickedDestination?.();
      }
      close();
    };
    const onDown = (event: globalThis.PointerEvent) => {
      if (event.pointerType !== "touch") return;
      start = { x: event.clientX, y: event.clientY, id: event.pointerId };
      dx = 0;
    };
    const onMove = (event: globalThis.PointerEvent) => {
      if (!start || start.id !== event.pointerId) return;
      const next = event.clientX - start.x;
      // A vertical scroll of the list isn't a swipe.
      if (dx === 0 && Math.abs(event.clientY - start.y) > Math.abs(next)) {
        start = null;
        return;
      }
      dx = Math.min(0, next);
      setDragX(dx);
    };
    const onEnd = () => {
      if (!start) return;
      const far = dx < -element.getBoundingClientRect().width / 3;
      start = null;
      dx = 0;
      setDragX(0);
      if (far) close();
    };
    element.addEventListener("click", onClick);
    element.addEventListener("pointerdown", onDown);
    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerup", onEnd);
    element.addEventListener("pointercancel", onEnd);
    return () => {
      element.removeEventListener("click", onClick);
      element.removeEventListener("pointerdown", onDown);
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerup", onEnd);
      element.removeEventListener("pointercancel", onEnd);
    };
  }, [close, pickedDestination]);

  return (
    <dialog
      ref={dialog}
      data-drawer
      aria-label="Sidebar"
      onClose={(event) => {
        // React passes a nested dialog's close up the tree; only the drawer's own counts.
        if (event.target === event.currentTarget) close();
      }}
      style={dragX ? { translate: `${dragX}px 0` } : undefined}
      className="touch-pan-y overflow-y-auto overscroll-contain bg-sidebar text-sidebar-text shadow-modal backdrop:bg-ink/40 desktop:hidden"
    >
      <div className="flex items-center justify-between gap-200 py-100 pr-100 pl-400">
        <p className="title truncate text-sidebar-strong" data-drawer-workspace>
          {drawer?.workspaceName}
        </p>
        <button
          type="button"
          onClick={close}
          className="flex size-touch shrink-0 items-center justify-center rounded-md text-sidebar-text hover:bg-sidebar-hover hover:text-sidebar-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus"
        >
          <X aria-hidden size={18} />
          <span className="sr-only">Close sidebar</span>
        </button>
      </div>
      {drawer && (
        <div className="tablet:hidden">
          <RailLinks workspaceId={drawer.workspaceId} />
        </div>
      )}
      {children}
    </dialog>
  );
}
