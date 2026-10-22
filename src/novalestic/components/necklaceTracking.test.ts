import { describe, expect, it } from "vitest";
import {
  calculateNecklaceTransform,
  mapLandmarkToCanvas,
  smoothTransform,
} from "./necklaceTracking";

const canvas = {
  width: 300,
  height: 400,
  videoWidth: 1280,
  videoHeight: 720,
  mirrored: false,
};

describe("mapLandmarkToCanvas", () => {
  it("maps landmarks through object-fit cover cropping", () => {
    const center = mapLandmarkToCanvas({ x: 0.5, y: 0.5 }, canvas);
    expect(center.x).toBeCloseTo(150);
    // A 16:9 source cropped to a portrait-ish canvas crops the left and right.
    expect(center.y).toBeCloseTo(200);
  });

  it("mirrors horizontal coordinates only when requested", () => {
    const point = { x: 0.2, y: 0.4 };
    const normal = mapLandmarkToCanvas(point, canvas);
    const mirrored = mapLandmarkToCanvas(point, { ...canvas, mirrored: true });
    expect(mirrored.x).toBeCloseTo(canvas.width - normal.x);
    expect(mirrored.y).toBeCloseTo(normal.y);
  });
});

describe("calculateNecklaceTransform", () => {
  it("uses face geometry when face landmarks are available", () => {
    const face = Array.from({ length: 455 }, () => ({ x: 0.5, y: 0.5 }));
    face[10] = { x: 0.5, y: 0.15 };
    face[152] = { x: 0.5, y: 0.55 };
    face[234] = { x: 0.35, y: 0.35 };
    face[454] = { x: 0.65, y: 0.35 };

    const result = calculateNecklaceTransform(face, undefined, canvas, 50, 52);
    expect(result).not.toBeNull();
    expect(result!.width).toBeGreaterThan(0);
    expect(result!.x).toBeCloseTo(canvas.width / 2);
  });

  it("uses visible shoulders when face landmarks are unavailable", () => {
    const pose = Array.from({ length: 13 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
    pose[11] = { x: 0.3, y: 0.6, visibility: 0.9 };
    pose[12] = { x: 0.7, y: 0.6, visibility: 0.9 };

    const result = calculateNecklaceTransform(undefined, pose, canvas, 50, 52);
    expect(result).not.toBeNull();
    expect(result!.width).toBeGreaterThan(0);
    expect(result!.y).toBeLessThan(canvas.height * 0.6);
  });

  it("does not use low-confidence shoulders", () => {
    const pose = Array.from({ length: 13 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
    pose[11] = { x: 0.3, y: 0.6, visibility: 0.1 };
    pose[12] = { x: 0.7, y: 0.6, visibility: 0.1 };

    expect(calculateNecklaceTransform(undefined, pose, canvas, 50, 52)).toBeNull();
  });
});

describe("smoothTransform", () => {
  it("interpolates toward the next transform", () => {
    const previous = { x: 0, y: 10, width: 100, height: 50, rotation: 0 };
    const next = { x: 10, y: 20, width: 120, height: 60, rotation: 1 };
    expect(smoothTransform(previous, next, 0.5)).toEqual({
      x: 5,
      y: 15,
      width: 110,
      height: 55,
      rotation: 0.5,
    });
  });
});
