import { LoaderCircle } from "lucide-react";

/** The button spinner of the auth forms; still when reduced motion is preferred. */
export function Spinner() {
  return (
    <LoaderCircle
      aria-hidden
      className="size-[18px] animate-spin motion-reduce:animate-none"
      strokeWidth={1.75}
    />
  );
}
