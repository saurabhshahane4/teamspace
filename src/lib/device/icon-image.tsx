import { ImageResponse } from "next/og";
import { iconColors } from "./icon";

/**
 * AC-109 · draws the home-screen icon at `size` px: the chrome backdrop, an accent speech bubble
 * and two lines of "text" in on-accent. Shapes only (no font to load). The bubble stays inside the
 * middle 80 %, the safe zone of a maskable icon. ImageResponse takes inline styles; every colour
 * comes from the tokens (iconColors).
 */
export function iconImage(size: number) {
  const { background, tile, mark } = iconColors();
  const unit = size / 16;
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background,
      }}
    >
      <div
        style={{
          width: unit * 9,
          height: unit * 7,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: unit * 1.2,
          padding: unit * 1.6,
          background: tile,
          borderRadius: unit * 2,
          borderBottomLeftRadius: unit * 0.4,
        }}
      >
        <div style={{ height: unit * 0.9, width: "100%", background: mark, borderRadius: unit }} />
        <div style={{ height: unit * 0.9, width: "62%", background: mark, borderRadius: unit }} />
      </div>
    </div>,
    { width: size, height: size },
  );
}
