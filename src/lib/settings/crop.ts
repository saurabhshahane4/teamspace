// AC-66 · the square a person's crop takes out of their picture. Pure, so the arithmetic is tested
// without a canvas. The crop is always a square: at zoom 1 the largest square that fits (the whole
// short side), at zoom 2 half that, and so on. `center` is where the square's middle sits as a
// share (0 to 1) of the picture's width and height; the square never leaves the picture.

export interface CropSquare {
  /** Top-left corner and side, in source pixels. */
  x: number;
  y: number;
  size: number;
}

export function cropSource(
  width: number,
  height: number,
  zoom: number,
  center: { x: number; y: number },
): CropSquare {
  const safeZoom = Number.isFinite(zoom) && zoom >= 1 ? zoom : 1;
  const size = Math.max(1, Math.min(width, height) / safeZoom);
  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));
  return {
    size,
    x: clamp(center.x * width - size / 2, width - size),
    y: clamp(center.y * height - size / 2, height - size),
  };
}
