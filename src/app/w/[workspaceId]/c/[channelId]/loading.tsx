import { ConversationSkeleton, PageSkeleton } from "@/components/skeleton/skeletons";

// AC-101: a conversation-shaped placeholder while the channel or direct message page loads.
export default function Loading() {
  return (
    <PageSkeleton>
      <ConversationSkeleton />
    </PageSkeleton>
  );
}
