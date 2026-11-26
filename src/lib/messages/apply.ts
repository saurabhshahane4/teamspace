import type { Message } from "@/lib/contracts/messages";

/** A message as the list holds it: optimistic rows carry a send status (AC-31). */
export type Row = Message & { status?: "sending" | "failed" };

/** Rows sorted by seq, one per id (realtime and the 201 can both deliver the same message). */
function normalise(rows: Row[]): Row[] {
  const seen = new Set<string>();
  return rows
    .filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)))
    .sort((a, b) => a.seq - b.seq);
}

/**
 * Applies a message read under RLS (created, edited or deleted) by id and changeSeq: an event
 * that isn't newer than the row never overwrites it (AC-16), a deleted message is removed unless
 * it has replies (AC-36, ADR-0007), and a message older than the loaded window isn't inserted.
 * Replaces the optimistic row with the same clientMsgId (AC-31).
 */
export function applyChange(rows: Row[], message: Message): Row[] {
  const at = rows.findIndex(
    (row) =>
      row.id === message.id || (!!message.clientMsgId && row.clientMsgId === message.clientMsgId),
  );
  if (at !== -1 && rows[at].id === message.id && rows[at].changeSeq >= message.changeSeq)
    return rows;
  // AC-36: a deleted message with replies stays as "This message was deleted."; without replies
  // it goes (Q-S5-5).
  if (message.deleted && message.replyCount === 0) return at === -1 ? rows : rows.toSpliced(at, 1);
  if (at === -1) {
    const oldest = rows.find((row) => row.status === undefined);
    if (oldest && message.seq < oldest.seq) return rows;
    return normalise([...rows, message]);
  }
  return normalise(rows.with(at, message));
}

/** Removes a message on `message.deleted` unless the row is already newer (AC-18, AC-16). */
export function applyDelete(rows: Row[], event: { messageId: string; changeSeq: number }): Row[] {
  const at = rows.findIndex((row) => row.id === event.messageId);
  if (at === -1 || rows[at].changeSeq >= event.changeSeq) return rows;
  return rows.toSpliced(at, 1);
}

/** An older page (AC-19) goes before the loaded rows, oldest first, without duplicates. */
export function prependOlder(rows: Row[], older: Message[]): Row[] {
  return normalise([...older, ...rows]);
}
