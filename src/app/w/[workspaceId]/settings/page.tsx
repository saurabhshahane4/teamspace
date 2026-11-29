import { WideRedirect } from "@/components/settings/settings-frame";

// SCR-15 · `/settings`: the section list on a narrow screen (the frame shows it), Profile on a wide
// one (Q-S14-18). The page itself has nothing to say.
export default async function SettingsIndexPage({
  params,
}: PageProps<"/w/[workspaceId]/settings">) {
  const { workspaceId } = await params;
  return <WideRedirect to={`/w/${workspaceId}/settings/profile`} />;
}
