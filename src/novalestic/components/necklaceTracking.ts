/**
 * Necklace placement helpers for Novalestic.
 *
 * This is an independent implementation of the general tracking approach:
 * correct MediaPipe normalized landmarks for object-fit: cover and mirroring,
 * prefer face geometry for close framing, and use visible shoulders as fallback.
 * No source code is copied from the Nandi repository.
 */

export type Point = { x: number; y: number };
export type Landmark = { x: number; y: number; visibility?: number };
export type TrackingCanvas = {
  width: number;
  height: number;
  videoWidth: number;
  videoHeight: number;
  mirrored: boolean;
};

export type NecklaceTransform = {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
};

export function mapLandmarkToCanvas(
  landmark: Landmark,
  canvas: TrackingCanvas,
): Point {
  const scale = Math.max(canvas.width / canvas.videoWidth, canvas.height / canvas.videoHeight);
  const renderedWidth = canvas.videoWidth * scale;
  const renderedHeight = canvas.videoHeight * scale;
  const cropX = (renderedWidth - canvas.width) / 2;
  const cropY = (renderedHeight - canvas.height) / 2;
  const rawX = landmark.x * renderedWidth - cropX;
  return {
    x: canvas.mirrored ? canvas.width - rawX : rawX,
    y: landmark.y * renderedHeight - cropY,
  };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function angle(a: Point, b: Point): number {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

export function calculateNecklaceTransform(
  face: Landmark[] | undefined,
  pose: Landmark[] | undefined,
  canvas: TrackingCanvas,
  widthPercent: number,
  topPercent: number,
): NecklaceTransform | null {
  // Face geometry is preferred for close-up camera framing.
  const chin = face?.[152];
  const cheekA = face?.[234];
  const cheekB = face?.[454];
  const forehead = face?.[10];

  if (chin && cheekA && cheekB) {
    const chinPoint = mapLandmarkToCanvas(chin, canvas);
    const left = mapLandmarkToCanvas(cheekA, canvas);
    const right = mapLandmarkToCanvas(cheekB, canvas);
    const faceWidth = distance(left, right);

    if (faceWidth > 1) {
      const foreheadPoint = forehead ? mapLandmarkToCanvas(forehead, canvas) : null;
      const faceHeight = foreheadPoint ? distance(foreheadPoint, chinPoint) : faceWidth * 1.3;
      const width = faceWidth * (widthPercent / 100) * 2.3;
      const height = width * 0.9;
      const neckTop = chinPoint.y + faceHeight * 0.06;
      // topPercent is a tuning control around the reference collarbone position.
      const yAdjustment = ((topPercent - 52) / 100) * faceHeight * 0.5;
      return {
        x: (left.x + right.x) / 2,
        y: neckTop + height * 0.42 + yAdjustment,
        width,
        height,
        rotation: angle(left, right),
      };
    }
  }

  // Only fall back to body geometry when both shoulders are confidently visible.
  const shoulderA = pose?.[11];
  const shoulderB = pose?.[12];
  if (
    shoulderA &&
    shoulderB &&
    (shoulderA.visibility ?? 1) >= 0.5 &&
    (shoulderB.visibility ?? 1) >= 0.5
  ) {
    const left = mapLandmarkToCanvas(shoulderA, canvas);
    const right = mapLandmarkToCanvas(shoulderB, canvas);
    const shoulderWidth = distance(left, right);
    if (shoulderWidth > 1) {
      const width = shoulderWidth * (widthPercent / 100) * 1.5;
      const height = width * 0.9;
      // Place at the upper chest, not at the shoulder midpoint.
      return {
        x: (left.x + right.x) / 2,
        y: (left.y + right.y) / 2 - shoulderWidth * 0.22 + ((topPercent - 52) / 100) * shoulderWidth * 0.25,
        width,
        height,
        rotation: angle(left, right),
      };
    }
  }

  return null;
}

export function smoothTransform(
  previous: NecklaceTransform | null,
  next: NecklaceTransform,
  factor = 0.35,
): NecklaceTransform {
  if (!previous) return next;
  return {
    x: previous.x + (next.x - previous.x) * factor,
    y: previous.y + (next.y - previous.y) * factor,
    width: previous.width + (next.width - previous.width) * factor,
    height: previous.height + (next.height - previous.height) * factor,
    rotation: previous.rotation + (next.rotation - previous.rotation) * factor,
  };
}
