import { describe, expect, it } from "vitest";
import { hasTransparentBackground, necklacePreviewSources } from "./necklacePreview";

describe("selected necklace preview", () => {
  it("uses only the selected product's exact cutout and listing image", () => {
    expect(necklacePreviewSources("selected-cutout.png", "selected-necklace.jpg")).toEqual([
      "selected-cutout.png", "selected-necklace.jpg",
    ]);
    expect(necklacePreviewSources(undefined, "selected-necklace.jpg")).toEqual(["selected-necklace.jpg"]);
    expect(necklacePreviewSources("same.png", "same.png")).toEqual(["same.png"]);
    expect(necklacePreviewSources(undefined, undefined)).toEqual([]);
  });

  it("treats opaque product images as photos, not clean overlays", () => {
    const opaque = new Uint8ClampedArray(4 * 4 * 4).fill(255);
    expect(hasTransparentBackground(opaque, 4, 4)).toBe(false);
  });

  it("accepts a visible necklace with an already transparent background", () => {
    const cutout = new Uint8ClampedArray(4 * 4 * 4);
    cutout[(1 * 4 + 1) * 4 + 3] = 255;
    expect(hasTransparentBackground(cutout, 4, 4)).toBe(true);
    expect(hasTransparentBackground(new Uint8ClampedArray(4 * 4 * 4), 4, 4)).toBe(false);
  });
});