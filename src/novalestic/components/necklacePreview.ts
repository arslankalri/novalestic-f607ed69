export type NecklacePreviewKind = "cutout" | "photo";

/** Only consider assets belonging to this selected product, in preference order. */
export function necklacePreviewSources(tryOnUrl?: string, productUrl?: string): string[] {
  return [...new Set([tryOnUrl?.trim(), productUrl?.trim()].filter((url): url is string => Boolean(url)))];
}

/** Detect existing transparency, never remove backgrounds or segment jewellery. */
export function hasTransparentBackground(data: Uint8ClampedArray, width: number, height: number): boolean {
  if (width < 2 || height < 2 || data.length !== width * height * 4) return false;
  let transparentBorder = 0;
  let borderPixels = 0;
  let visiblePixels = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3] ?? 255;
      if (alpha > 32) visiblePixels += 1;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        borderPixels += 1;
        if (alpha < 32) transparentBorder += 1;
      }
    }
  }
  return visiblePixels > 0 && transparentBorder / borderPixels >= 0.75;
}

function loadImage(url: string, inspectable: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (inspectable) image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image unavailable"));
    image.src = url;
  });
}

export async function inspectNecklaceImage(url: string): Promise<NecklacePreviewKind> {
  let image: HTMLImageElement;
  try {
    image = await loadImage(url, true);
  } catch {
    // Images that disallow pixel inspection may still be displayed as ordinary photos.
    await loadImage(url, false);
    return "photo";
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return "photo";
    context.drawImage(image, 0, 0, 64, 64);
    return hasTransparentBackground(context.getImageData(0, 0, 64, 64).data, 64, 64) ? "cutout" : "photo";
  } catch {
    return "photo";
  }
}