import { ICON_SIZES } from "@/lib/device/icon";
import { iconImage } from "@/lib/device/icon-image";

// AC-109 · the manifest's icons, /icon/192 and /icon/512 (ADR-0028), drawn from the colour tokens.

export function generateImageMetadata() {
  return ICON_SIZES.map((size) => ({
    id: String(size),
    size: { width: size, height: size },
    contentType: "image/png",
  }));
}

export default async function Icon({ id }: { id: Promise<string | number> }) {
  const size = Number(await id);
  return iconImage(ICON_SIZES.find((known) => known === size) ?? ICON_SIZES[0]);
}
