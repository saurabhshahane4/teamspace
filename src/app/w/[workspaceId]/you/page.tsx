import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TabFrame } from "@/components/home/tab-frame";
import { YouScreen } from "@/components/profile/you-screen";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "You · teamspace" };

// SCR-25 · the phone's You tab (AC-115, ADR-0029). Invite people shows for admins only, from the
// role read here as the person (the invite page and API check it again, PRD §2.2).
export default async function YouTabPage({ params }: PageProps<"/w/[workspaceId]/you">) {
  const { workspaceId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");

  return (
    <TabFrame supabase={supabase} workspaceId={workspaceId} userId={auth.user.id}>
      {({ role }) => <YouScreen workspaceId={workspaceId} canInvite={role === "admin"} />}
    </TabFrame>
  );
}
