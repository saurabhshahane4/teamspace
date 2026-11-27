// The local Supabase mail catcher (Mailpit, `local_smtp` in supabase/config.jsonc). CI exports
// MAIL_CATCHER_URL from `supabase status` (scripts/local-supabase-env.sh); the default is the
// configured port. Tests read only messages sent to their own random address.
const base = () => process.env.MAIL_CATCHER_URL ?? "http://127.0.0.1:54324";

export interface CaughtMessage {
  id: string;
  subject: string;
  text: string;
}

interface SearchResult {
  messages: { ID: string; Subject: string }[] | null;
}

/** Messages to `email`, waiting up to `timeoutMs` for at least `min` of them. */
export async function messagesTo(
  email: string,
  { min = 1, timeoutMs = 10_000 } = {},
): Promise<CaughtMessage[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const url = new URL("/api/v1/search", base());
    url.searchParams.set("query", `to:"${email}"`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`mail catcher search failed: ${response.status}`);
    const found = ((await response.json()) as SearchResult).messages ?? [];
    if (found.length >= min || Date.now() > deadline) {
      return Promise.all(
        found.map(async (m) => {
          const detail = await fetch(new URL(`/api/v1/message/${m.ID}`, base()));
          const body = (await detail.json()) as { Text?: string; HTML?: string };
          // Supabase's default templates are HTML only; keep both parts searchable.
          return { id: m.ID, subject: m.Subject, text: `${body.Text ?? ""}\n${body.HTML ?? ""}` };
        }),
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
