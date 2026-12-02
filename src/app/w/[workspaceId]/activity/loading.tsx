import { ListSkeleton, PageSkeleton } from "@/components/skeleton/skeletons";

// AC-101: a placeholder shaped like the list while the page loads.
export default function Loading() {
  return (
    <PageSkeleton>
      <ListSkeleton kind="activity" label="Loading activity" />
    </PageSkeleton>
  );
}
