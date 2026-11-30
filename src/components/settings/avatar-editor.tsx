"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { primaryButtonClass } from "@/components/auth/form-styles";
import { SaveStatus, sendJson, useAutosave, type ApiResult } from "@/components/settings/autosave";
import { AVATAR_ACCEPT, AVATAR_SIZE, MAX_AVATAR_BYTES } from "@/lib/files/avatar";
import { cropSource } from "@/lib/settings/crop";
import { useAvatarUrl } from "@/lib/profile/avatars";

const SECONDARY =
  "flex h-control items-center justify-center rounded-md border border-ink-muted px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
const ACCEPTED = new Set(AVATAR_ACCEPT.split(","));
const PREVIEW_PX = 240;

async function upload(blob: Blob): Promise<ApiResult> {
  const form = new FormData();
  form.set(
    "file",
    new File([blob], blob.type === "image/png" ? "avatar.png" : "avatar.webp", { type: blob.type }),
  );
  try {
    const response = await fetch("/api/me/avatar", { method: "POST", body: form });
    if (response.ok) return { ok: true };
    const json = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
    return { ok: false, code: json?.error?.code };
  } catch {
    return { ok: false };
  }
}

/**
 * AC-66 · picking, cropping and saving the picture. A file is checked in the browser first
 * (PNG, JPEG or WebP, 5 MB; the server checks the bytes again), then shown in a square frame the
 * person can zoom and move; "Use this picture" crops it to 256 by 256 in a canvas and uploads
 * that. Nothing but a square image leaves the browser.
 */
export function AvatarEditor({ userId }: { userId: string }) {
  const router = useRouter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState({ x: 0.5, y: 0.5 }); // the crop's centre, as a share of the picture
  const upload_ = useAutosave();
  const remove = useAutosave();
  const hasPicture = useAvatarUrl(userId) !== null;

  // Draw the crop whenever the picture, zoom or centre change.
  useEffect(() => {
    const el = canvas.current;
    const context = el?.getContext("2d");
    if (!el || !context || !image) return;
    const crop = cropSource(image.naturalWidth, image.naturalHeight, zoom, center);
    context.clearRect(0, 0, el.width, el.height);
    context.drawImage(image, crop.x, crop.y, crop.size, crop.size, 0, 0, el.width, el.height);
  }, [image, zoom, center]);

  function close() {
    dialog.current?.close();
    setImage(null);
  }

  function onFile(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    if (!ACCEPTED.has(file.type) || file.size > MAX_AVATAR_BYTES) {
      setProblem("Use a PNG, JPEG or WebP picture up to 5 MB.");
      return;
    }
    const url = URL.createObjectURL(file);
    const picture = new Image();
    picture.onload = () => {
      URL.revokeObjectURL(url);
      setZoom(1);
      setCenter({ x: 0.5, y: 0.5 });
      setImage(picture);
      dialog.current?.showModal();
    };
    picture.onerror = () => {
      URL.revokeObjectURL(url);
      setProblem("Use a PNG, JPEG or WebP picture up to 5 MB.");
    };
    picture.src = url;
  }

  const move = (dx: number, dy: number) =>
    setCenter((current) => ({
      x: Math.min(1, Math.max(0, current.x + dx)),
      y: Math.min(1, Math.max(0, current.y + dy)),
    }));

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!drag.current || !image) return;
    const crop = cropSource(image.naturalWidth, image.naturalHeight, zoom, center);
    const scale = crop.size / PREVIEW_PX; // source pixels per preview pixel
    move(
      (-(event.clientX - drag.current.x) * scale) / image.naturalWidth,
      (-(event.clientY - drag.current.y) * scale) / image.naturalHeight,
    );
    drag.current = { x: event.clientX, y: event.clientY };
  }

  function onKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    const step = 0.03 / zoom;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const delta = moves[event.key];
    if (!delta) return;
    event.preventDefault();
    move(delta[0], delta[1]);
  }

  async function save() {
    const el = canvas.current;
    if (!el) return;
    const blob = await new Promise<Blob | null>((resolve) =>
      el.toBlob(
        (webp) => (webp?.type === "image/webp" ? resolve(webp) : el.toBlob(resolve, "image/png")),
        "image/webp",
        0.9,
      ),
    );
    if (!blob) return;
    const result = await upload_.run(() => upload(blob));
    if (result.ok) {
      close();
      router.refresh();
    }
  }

  async function removePicture() {
    const result = await remove.run(() => sendJson("DELETE", "/api/me/avatar"));
    if (result.ok) router.refresh();
  }

  return (
    <div className="flex flex-col gap-200">
      <div className="flex flex-wrap items-center gap-200">
        <input
          ref={input}
          id={`${id}-file`}
          type="file"
          accept={AVATAR_ACCEPT}
          aria-label="Choose a picture"
          className="sr-only"
          onChange={(event) => {
            onFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <button type="button" className={SECONDARY} onClick={() => input.current?.click()}>
          Upload a picture
        </button>
        {hasPicture && (
          <button type="button" className={SECONDARY} onClick={() => void removePicture()}>
            Remove
          </button>
        )}
      </div>
      <p className="small text-ink-muted">PNG, JPEG or WebP, up to 5 MB. Cropped to a square.</p>
      {problem && (
        <p role="alert" className="small text-danger">
          {problem}
        </p>
      )}
      <SaveStatus state={remove.state} />

      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        onClose={() => setImage(null)}
        className="m-0 h-full max-h-none w-full max-w-none overflow-y-auto bg-surface p-500 text-ink backdrop:bg-ink/40 tablet:m-auto tablet:h-auto tablet:max-h-[90vh] tablet:max-w-sm tablet:rounded-lg tablet:shadow-modal"
      >
        <div className="flex flex-col gap-400">
          <div className="flex items-center justify-between gap-200">
            <h2 id={`${id}-title`} className="title">
              Crop your picture
            </h2>
            <button
              type="button"
              aria-label="Close"
              onClick={close}
              className="flex size-control items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              <X aria-hidden size={16} />
            </button>
          </div>
          <canvas
            ref={canvas}
            width={AVATAR_SIZE}
            height={AVATAR_SIZE}
            tabIndex={0}
            role="img"
            aria-label="Preview of your picture. Drag, or use the arrow keys, to move it."
            style={{ width: PREVIEW_PX, height: PREVIEW_PX, touchAction: "none" }}
            className="self-center rounded-md border border-ink-muted bg-surface focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { x: event.clientX, y: event.clientY };
            }}
            onPointerMove={onPointerMove}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
            onKeyDown={onKeyDown}
          />
          <label className="flex flex-col gap-100 body">
            Zoom
            <input
              type="range"
              min={1}
              max={4}
              step={0.05}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
              className="accent-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            />
          </label>
          <SaveStatus state={upload_.state} />
          <div className="flex justify-end gap-200">
            <button type="button" className={SECONDARY} onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className={primaryButtonClass}
              disabled={upload_.state.status === "saving"}
              onClick={() => void save()}
            >
              Use this picture
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
