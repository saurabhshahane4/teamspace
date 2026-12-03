import { APPLE_ICON_SIZE } from "@/lib/device/icon";
import { iconImage } from "@/lib/device/icon-image";

// AC-109 · the Apple touch icon (iOS ignores the manifest's icons), drawn from the colour tokens.

export const size = { width: APPLE_ICON_SIZE, height: APPLE_ICON_SIZE };
export const contentType = "image/png";

export default function AppleIcon() {
  return iconImage(APPLE_ICON_SIZE);
}
