import { ListSkeleton, PageSkeleton } from "@/components/skeleton/skeletons";

// AC-101: a placeholder shaped like the results while the page loads.
export default function Loading() {
  return (
    <PageSkeleton>
      <ListSkeleton kind="search" label="Loading search" />
    </PageSkeleton>
  );
}
