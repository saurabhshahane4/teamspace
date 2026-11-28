// Limits for files on messages (AC-55, docs/decisions.md R2-10, docs/plans/slice-12.md Q-S12-6).
// Shared by the composer (checks before uploading) and the routes (checks again).

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES_PER_MESSAGE = 10;
/** Uploads a person may have waiting (not yet on a message) at once. */
export const MAX_UNATTACHED = 30;
/** A signed download link lives five minutes; following the route again renews it (AC-57). */
export const LINK_TTL_SECONDS = 300;
/** An upload that never became part of a message is dead after a day (Q-S12-12). */
export const ABANDONED_AFTER = "24 hours";
export const BUCKET = "attachments";

/** "512 B", "1.5 KB", "2.4 MB", "25 MB": what a card and the composer list show. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const unit =
    bytes < 1024 * 1024 ? { divisor: 1024, label: "KB" } : { divisor: 1024 * 1024, label: "MB" };
  const value = Math.round((bytes / unit.divisor) * 10) / 10;
  return `${Number.isInteger(value) ? value : value.toFixed(1)} ${unit.label}`;
}

/** A file name safe to store and show: no path parts, no control characters, at most 255 characters. */
export function cleanFileName(name: string): string {
  const last = name.split(/[\\/]/).pop() ?? "";
  const cleaned = last
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 255);
  return cleaned || "file";
}

interface Candidate {
  name: string;
  size: number;
}

/**
 * Which of the chosen files may join a message that already holds `existing` files, and what to
 * tell the person about the rest (AC-55): a file over 25 MB or empty is refused by name; when
 * more than 10 would result, the first ones that fit are kept and one message says so.
 */
export function checkSelection<T extends Candidate>(
  existing: number,
  files: T[],
): { accepted: T[]; errors: string[] } {
  const errors: string[] = [];
  const usable: T[] = [];
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) errors.push(`${file.name} is larger than 25 MB.`);
    else if (file.size === 0) errors.push(`${file.name} is empty.`);
    else usable.push(file);
  }
  const room = Math.max(0, MAX_FILES_PER_MESSAGE - existing);
  if (usable.length > room) errors.push(`You can attach up to ${MAX_FILES_PER_MESSAGE} files.`);
  return { accepted: usable.slice(0, room), errors };
}
