// The local Supabase mail catcher (Mailpit). CI exports MAIL_CATCHER_URL from `supabase status`
// (scripts/local-supabase-env.sh); the default is the configured port. Tests read only messages
// sent to their own random address (plan §5 risk).
const base = () => process.env.MAIL_CATCHER_URL ?? "http://127.0.0.1:54324";

interface SearchResult {
  messages: { ID: string }[] | null;
}

/** The body (text and HTML) of the latest message to `email`, waiting up to `timeoutMs`. */
export async function latestMessageTo(email: string, timeoutMs = 15_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const url = new URL("/api/v1/search", base());
    url.searchParams.set("query", `to:"${email}"`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`mail catcher search failed: ${response.status}`);
    const [latest] = ((await response.json()) as SearchResult).messages ?? [];
    if (latest) {
      const detail = await fetch(new URL(`/api/v1/message/${latest.ID}`, base()));
      const body = (await detail.json()) as { Text?: string; HTML?: string };
      return `${body.Text ?? ""}\n${body.HTML ?? ""}`;
    }
    if (Date.now() > deadline) throw new Error(`no email to ${email} within ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** The first link in `body` whose URL contains `fragment`, with HTML entities undone. */
export function linkIn(body: string, fragment: string): string {
  const links = body.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
  const link = links.map((l) => l.replaceAll("&amp;", "&")).find((l) => l.includes(fragment));
  if (!link) throw new Error(`no link containing ${fragment} in the email`);
  return link;
}
