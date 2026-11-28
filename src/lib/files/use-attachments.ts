"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Attachment } from "@/lib/contracts/files";
import { checkSelection, MAX_FILES_PER_MESSAGE } from "./limits";
import { discardUpload, uploadFile } from "./upload";

/** A file in the composer, from "chosen" to "uploaded" (screens.md SCR-04 "Attaching"). */
export interface PendingFile {
  key: string;
  name: string;
  size: number;
  type: string;
  status: "queued" | "uploading" | "ready" | "failed";
  /** 0 to 100 while uploading. */
  progress: number;
  attachment?: Attachment;
  /** A local object URL for an image's thumbnail; never sent anywhere. */
  previewUrl?: string;
  error?: string;
}

const PARALLEL = 3;
const PREVIEWABLE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/**
 * The files being attached to the message the person is writing (AC-55): checks the limits, runs
 * up to three uploads at once and exposes what Send needs. Files live in this component only; one
 * that is never posted becomes an abandoned upload and is swept after a day (Q-S12-12).
 */
export function useAttachments(channelId: string) {
  const [items, setItems] = useState<PendingFile[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const list = useRef<PendingFile[]>([]);
  const files = useRef(new Map<string, File>());
  const controllers = useRef(new Map<string, AbortController>());
  const queue = useRef<string[]>([]);
  const running = useRef(0);
  const channel = useRef(channelId);

  const commit = useCallback((next: PendingFile[]) => {
    list.current = next;
    setItems(next);
  }, []);
  const patch = useCallback(
    (key: string, change: Partial<PendingFile>) => {
      if (!list.current.some((item) => item.key === key)) return;
      commit(list.current.map((item) => (item.key === key ? { ...item, ...change } : item)));
    },
    [commit],
  );

  const pumpAgain = useRef<() => void>(() => {});
  const pump = useCallback(() => {
    while (running.current < PARALLEL && queue.current.length > 0) {
      const key = queue.current.shift()!;
      const file = files.current.get(key);
      if (!file) continue;
      running.current += 1;
      const controller = new AbortController();
      controllers.current.set(key, controller);
      patch(key, { status: "uploading", progress: 0, error: undefined });
      void uploadFile(
        channel.current,
        file,
        (progress) => patch(key, { progress }),
        controller.signal,
      ).then((result) => {
        running.current -= 1;
        controllers.current.delete(key);
        if (!files.current.has(key)) {
          // Removed while it was uploading: nothing may be left behind.
          if (result.ok) void discardUpload(result.attachment.id);
        } else if (result.ok) {
          patch(key, { status: "ready", progress: 100, attachment: result.attachment });
        } else {
          patch(key, { status: "failed", error: result.message });
        }
        pumpAgain.current();
      });
    }
  }, [patch]);
  useEffect(() => {
    pumpAgain.current = pump;
  }, [pump]);

  const forget = useCallback((item: PendingFile) => {
    files.current.delete(item.key);
    controllers.current.get(item.key)?.abort();
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  }, []);

  const add = useCallback(
    (chosen: File[]) => {
      if (chosen.length === 0) return;
      const named = chosen.map((file) => ({
        file,
        name:
          file.name ||
          `Pasted image ${new Date().toTimeString().slice(0, 8).replaceAll(":", "-")}.png`,
        size: file.size,
      }));
      const { accepted, errors: refused } = checkSelection(list.current.length, named);
      setErrors(refused);
      if (accepted.length === 0) return;
      const added = accepted.map(({ file, name }): PendingFile => {
        const key = crypto.randomUUID();
        files.current.set(
          key,
          file.name === name ? file : new File([file], name, { type: file.type }),
        );
        queue.current.push(key);
        return {
          key,
          name,
          size: file.size,
          type: file.type,
          status: "queued",
          progress: 0,
          previewUrl: PREVIEWABLE.has(file.type) ? URL.createObjectURL(file) : undefined,
        };
      });
      commit([...list.current, ...added].slice(0, MAX_FILES_PER_MESSAGE));
      pump();
    },
    [commit, pump],
  );

  const remove = useCallback(
    (key: string) => {
      const item = list.current.find((candidate) => candidate.key === key);
      if (!item) return;
      forget(item);
      if (item.attachment) void discardUpload(item.attachment.id);
      queue.current = queue.current.filter((queued) => queued !== key);
      setErrors([]);
      commit(list.current.filter((candidate) => candidate.key !== key));
    },
    [commit, forget],
  );

  const retry = useCallback(
    (key: string) => {
      patch(key, { status: "queued", progress: 0, error: undefined });
      queue.current.push(key);
      pump();
    },
    [patch, pump],
  );

  /** After Send: the files are on a message now, so nothing is discarded. */
  const clear = useCallback(() => {
    for (const item of list.current) forget(item);
    queue.current = [];
    setErrors([]);
    commit([]);
  }, [commit, forget]);

  // A different conversation starts with no files (an upload belongs to one channel).
  useEffect(() => {
    if (channel.current === channelId) return;
    channel.current = channelId;
    clear();
  }, [channelId, clear]);

  useEffect(
    () => () => {
      for (const item of list.current) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    },
    [],
  );

  return {
    items,
    errors,
    add,
    remove,
    retry,
    clear,
    /** Uploaded and waiting to be posted, in the order chosen. */
    ready: items.flatMap((item) => (item.attachment ? [item.attachment] : [])),
    /** A file is still queued or uploading: Send waits (Q-S12-17). */
    busy: items.some((item) => item.status === "queued" || item.status === "uploading"),
    failed: items.some((item) => item.status === "failed"),
  };
}
