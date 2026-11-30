import { describe, expect, it } from "vitest";
import { cropSource } from "./crop";

// AC-66 · the square cropped out of a picture.

describe("cropSource", () => {
  it("AC-66 c1 · at zoom 1 takes the largest centred square", () => {
    expect(cropSource(400, 200, 1, { x: 0.5, y: 0.5 })).toEqual({ x: 100, y: 0, size: 200 });
    expect(cropSource(200, 400, 1, { x: 0.5, y: 0.5 })).toEqual({ x: 0, y: 100, size: 200 });
    expect(cropSource(300, 300, 1, { x: 0.5, y: 0.5 })).toEqual({ x: 0, y: 0, size: 300 });
  });

  it("AC-66 c1 · zooming shrinks the square around the centre", () => {
    expect(cropSource(400, 400, 2, { x: 0.5, y: 0.5 })).toEqual({ x: 100, y: 100, size: 200 });
    expect(cropSource(400, 400, 4, { x: 0.5, y: 0.5 }).size).toBe(100);
  });

  it("AC-66 c1 · moving the centre moves the square, and it never leaves the picture", () => {
    expect(cropSource(400, 400, 2, { x: 0.25, y: 0.5 })).toEqual({ x: 0, y: 100, size: 200 });
    expect(cropSource(400, 400, 2, { x: 0, y: 0 })).toEqual({ x: 0, y: 0, size: 200 });
    expect(cropSource(400, 400, 2, { x: 1, y: 1 })).toEqual({ x: 200, y: 200, size: 200 });
    expect(cropSource(400, 400, 2, { x: 9, y: -9 })).toEqual({ x: 200, y: 0, size: 200 });
  });

  it("AC-66 c1 · a zoom below 1 or not a number is 1", () => {
    expect(cropSource(400, 400, 0.2, { x: 0.5, y: 0.5 }).size).toBe(400);
    expect(cropSource(400, 400, Number.NaN, { x: 0.5, y: 0.5 }).size).toBe(400);
  });
});
