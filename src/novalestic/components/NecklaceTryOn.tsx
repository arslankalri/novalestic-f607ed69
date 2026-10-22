import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, Camera, RotateCcw, Upload, X } from "lucide-react";

interface NecklaceTryOnProps {
  productName: string;
  /** The selected product listing image, shown even when no transparent cutout exists. */
  productImageUrl?: string | undefined;
  open: boolean;
  onClose: () => void;
  /** A merchant-supplied transparent PNG/WebP showing this exact necklace. */
  tryOnImageUrl?: string | undefined;
}

type CameraState = "idle" | "starting" | "ready" | "error";

export const NecklaceTryOn: React.FC<NecklaceTryOnProps> = ({
  productName,
  productImageUrl,
  open,
  onClose,
  tryOnImageUrl,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [cameraError, setCameraError] = useState("");
  const [overlayUrl, setOverlayUrl] = useState(tryOnImageUrl ?? "");
  const [localOverlayUrl, setLocalOverlayUrl] = useState("");
  const [overlayWidth, setOverlayWidth] = useState(18);
  const [pendantOnlyUrl, setPendantOnlyUrl] = useState("");
  const [pendantProcessing, setPendantProcessing] = useState(false);

  // Make a pendant-only layer from the product image. The crop focuses on the
  // lower-center pendant area and removes a light studio background where possible.
  // This is a best-effort helper; product images with busy backgrounds need a cutout.
  useEffect(() => {
    if (!open || !productImageUrl || tryOnImageUrl) {
      setPendantOnlyUrl("");
      return;
    }

    let cancelled = false;
    setPendantProcessing(true);
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const source = document.createElement("canvas");
        source.width = image.naturalWidth;
        source.height = image.naturalHeight;
        const sourceContext = source.getContext("2d", { willReadFrequently: true });
        if (!sourceContext) throw new Error("Canvas unavailable");
        sourceContext.drawImage(image, 0, 0);

        // Jewelry listing photos typically center the pendant near the lower half.
        const cropWidth = Math.round(source.width * 0.72);
        const cropHeight = Math.round(source.height * 0.62);
        const cropX = Math.round((source.width - cropWidth) / 2);
        const cropY = Math.round(source.height * 0.30);
        const output = document.createElement("canvas");
        output.width = cropWidth;
        output.height = cropHeight;
        const context = output.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Canvas unavailable");
        context.drawImage(source, cropX, cropY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);

        const frame = context.getImageData(0, 0, cropWidth, cropHeight);
        const pixels = frame.data;
        // Flood-fill the background from the crop edges. Unlike a white-only
        // threshold, this also handles dark velvet / black product-photo backdrops.
        // Pixels are removed only when connected to the border, helping preserve
        // bright diamond facets and metallic highlights inside the pendant.
        const visited = new Uint8Array(cropWidth * cropHeight);
        const queue = new Int32Array(cropWidth * cropHeight);
        let head = 0;
        let tail = 0;
        const borderSamples: number[] = [];
        const addSample = (index: number) => {
          const offset = index * 4;
          borderSamples.push(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
        };
        for (let x = 0; x < cropWidth; x += Math.max(1, Math.floor(cropWidth / 24))) {
          addSample(x);
          addSample((cropHeight - 1) * cropWidth + x);
        }
        for (let y = 0; y < cropHeight; y += Math.max(1, Math.floor(cropHeight / 24))) {
          addSample(y * cropWidth);
          addSample(y * cropWidth + cropWidth - 1);
        }
        const sortedSamples = (channel: number) =>
          borderSamples.filter((_, index) => index % 3 === channel).sort((a, b) => a - b);
        const redSamples = sortedSamples(0);
        const greenSamples = sortedSamples(1);
        const blueSamples = sortedSamples(2);
        const median = (values: number[]) => values[Math.floor(values.length / 2)] ?? 255;
        const bgRed = median(redSamples), bgGreen = median(greenSamples), bgBlue = median(blueSamples);
        const bgSpread = Math.max(
          Math.max(...redSamples) - Math.min(...redSamples),
          Math.max(...greenSamples) - Math.min(...greenSamples),
          Math.max(...blueSamples) - Math.min(...blueSamples),
        );
        const tolerance = bgSpread < 30 ? 42 : 28;
        const isBackground = (index: number) => {
          const offset = index * 4;
          const red = pixels[offset], green = pixels[offset + 1], blue = pixels[offset + 2];
          const distance = Math.sqrt(
            (red - bgRed) ** 2 + (green - bgGreen) ** 2 + (blue - bgBlue) ** 2,
          );
          return distance < tolerance;
        };
        const enqueue = (index: number) => {
          if (index < 0 || index >= cropWidth * cropHeight || visited[index] || !isBackground(index)) return;
          visited[index] = 1;
          queue[tail++] = index;
        };
        for (let x = 0; x < cropWidth; x++) {
          enqueue(x);
          enqueue((cropHeight - 1) * cropWidth + x);
        }
        for (let y = 0; y < cropHeight; y++) {
          enqueue(y * cropWidth);
          enqueue(y * cropWidth + cropWidth - 1);
        }
        while (head < tail) {
          const index = queue[head++];
          const x = index % cropWidth, y = Math.floor(index / cropWidth);
          const offset = index * 4;
          pixels[offset + 3] = 0;
          if (x > 0) enqueue(index - 1);
          if (x + 1 < cropWidth) enqueue(index + 1);
          if (y > 0) enqueue(index - cropWidth);
          if (y + 1 < cropHeight) enqueue(index + cropWidth);
        }
        context.putImageData(frame, 0, 0);

        // Trim transparent margins so the pendant is positioned by its visible
        // pixels, not by the original photo crop (which may include large gaps).
        const cleaned = context.getImageData(0, 0, cropWidth, cropHeight);
        let minX = cropWidth, minY = cropHeight, maxX = -1, maxY = -1;
        for (let y = 0; y < cropHeight; y++) {
          for (let x = 0; x < cropWidth; x++) {
            if (cleaned.data[(y * cropWidth + x) * 4 + 3] > 24) {
              minX = Math.min(minX, x);
              minY = Math.min(minY, y);
              maxX = Math.max(maxX, x);
              maxY = Math.max(maxY, y);
            }
          }
        }
        if (maxX >= minX && maxY >= minY) {
          const padding = Math.max(4, Math.round(Math.max(maxX - minX, maxY - minY) * 0.12));
          const left = Math.max(0, minX - padding);
          const top = Math.max(0, minY - padding);
          const right = Math.min(cropWidth, maxX + padding + 1);
          const bottom = Math.min(cropHeight, maxY + padding + 1);
          const trimmed = document.createElement("canvas");
          trimmed.width = right - left;
          trimmed.height = bottom - top;
          const trimmedContext = trimmed.getContext("2d");
          if (trimmedContext) {
            trimmedContext.drawImage(output, left, top, trimmed.width, trimmed.height, 0, 0, trimmed.width, trimmed.height);
            const result = trimmed.toDataURL("image/png");
            if (!cancelled) setPendantOnlyUrl(result);
            return;
          }
        }
        const result = output.toDataURL("image/png");
        if (!cancelled) setPendantOnlyUrl(result);
      } catch {
        if (!cancelled) setPendantOnlyUrl("");
      } finally {
        if (!cancelled) setPendantProcessing(false);
      }
    };
    image.onerror = () => {
      if (!cancelled) {
        setPendantOnlyUrl("");
        setPendantProcessing(false);
      }
    };
    image.src = productImageUrl;
    return () => { cancelled = true; };
  }, [open, productImageUrl, tryOnImageUrl]);
  const [overlayTop, setOverlayTop] = useState(70);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");

  useEffect(() => {
    setOverlayUrl(tryOnImageUrl ?? "");
  }, [tryOnImageUrl]);

  useEffect(() => {
    if (!open) stopCamera();
    return () => stopCamera();
    // stopCamera intentionally reads the current stream ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    return () => {
      if (localOverlayUrl) URL.revokeObjectURL(localOverlayUrl);
    };
  }, [localOverlayUrl]);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraState("idle");
  };

  const startCamera = async (requestedFacingMode: "user" | "environment" = facingMode) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "This browser cannot access a camera. Use a recent browser over HTTPS and try again.",
      );
      setCameraState("error");
      return;
    }

    stopCamera();
    setCameraError("");
    setCameraState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: requestedFacingMode,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
        },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraState("ready");
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      const message =
        name === "NotAllowedError"
          ? "Camera access was blocked. Allow camera access in your browser settings, then try again."
          : name === "NotFoundError"
            ? "No camera was found on this device."
            : "The camera could not start. Close other apps using the camera and try again.";
      setCameraError(message);
      setCameraState("error");
    }
  };

  const handleOverlayUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setCameraError(
        "Choose an image file with a transparent background, ideally a PNG or WebP.",
      );
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setLocalOverlayUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return nextUrl;
    });
    setOverlayUrl(nextUrl);
    setCameraError("");
  };

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="necklace-try-on-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <section className="relative flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl bg-background shadow-2xl md:flex-row">
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close virtual try-on"
          className="absolute right-3 top-3 z-10 rounded-full border border-border bg-background/95 p-2 text-foreground shadow-sm"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1 bg-[#161616] p-3 sm:p-5">
          <div className="mb-3 pr-12 text-white">
            <p className="text-xs uppercase tracking-[0.2em] text-white/60">Novalestic Studio</p>
            <h2 id="necklace-try-on-title" className="mt-1 font-serif-luxury text-2xl">
              Try it on
            </h2>
            <p className="mt-1 text-sm text-white/65">{productName}</p>
          </div>

          <div className="relative mx-auto aspect-[3/4] max-h-[62dvh] overflow-hidden rounded-2xl bg-neutral-900 sm:aspect-[4/5]">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              aria-label="Live camera preview"
              className={`h-full w-full object-cover ${facingMode === "user" ? "-scale-x-100" : ""}`}
            />
            {cameraState !== "ready" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-white">
                <Camera className="h-10 w-10 text-white/65" />
                <p className="max-w-xs text-sm text-white/75">
                  Start your camera to preview the necklace placement.
                </p>
                {cameraState === "starting" ? (
                  <span className="text-sm text-white/70" role="status">
                    Starting camera…
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => startCamera()}
                    className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-neutral-900 hover:bg-white/90"
                  >
                    Start camera
                  </button>
                )}
              </div>
            )}

            {cameraState === "ready" && (
              <svg
                aria-hidden="true"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full"
                style={{ zIndex: 1 }}
              >
                <defs>
                  <linearGradient id="tryon-chain-gold" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#8f682c" />
                    <stop offset="24%" stopColor="#f8e7a6" />
                    <stop offset="50%" stopColor="#fff5cc" />
                    <stop offset="76%" stopColor="#d3a64e" />
                    <stop offset="100%" stopColor="#8f682c" />
                  </linearGradient>
                  <filter id="tryon-chain-shadow" x="-30%" y="-30%" width="160%" height="160%">
                    <feGaussianBlur stdDeviation="0.18" />
                  </filter>
                </defs>
                <path
                  d="M 20 34 C 26 52, 37 64, 50 72 C 63 64, 74 52, 80 34"
                  fill="none"
                  stroke="#1b1710"
                  strokeWidth="1.15"
                  strokeLinecap="round"
                  opacity="0.55"
                  filter="url(#tryon-chain-shadow)"
                />
                <path
                  d="M 20 34 C 26 52, 37 64, 50 72 C 63 64, 74 52, 80 34"
                  fill="none"
                  stroke="url(#tryon-chain-gold)"
                  strokeWidth="0.55"
                  strokeLinecap="round"
                />
              </svg>
            )}
            {cameraState === "ready" && (overlayUrl || pendantOnlyUrl) && (
              <img
                src={overlayUrl || pendantOnlyUrl}
                alt={`${productName} pendant virtual preview overlay`}
                draggable={false}
                className="pointer-events-none absolute left-1/2 select-none object-contain"
                style={{
                  top: `${overlayTop}%`,
                  left: "50%",
                  width: `${overlayWidth}%`,
                  height: "auto",
                  transform: "translateX(-50%)",
                  maxHeight: "24%",
                  objectFit: "contain",
                  zIndex: 2,
                }}
              />
            )}
            {cameraState === "ready" && !overlayUrl && (
              <div className="absolute inset-x-3 bottom-3 rounded-xl bg-black/65 p-3 text-center text-xs text-white backdrop-blur">
                The chain curves down to the pendant attachment point. Automatic cutout quality depends on the product photo; use a transparent pendant image if the gemstone edges are not clean.
              </div>
            )}
            {productImageUrl && !overlayUrl && !pendantOnlyUrl && (
              <div className="absolute right-3 top-3 z-[2] w-28 overflow-hidden rounded-xl border border-white/25 bg-white p-1.5 shadow-xl sm:w-36">
                <img
                  src={productImageUrl}
                  alt={productName}
                  className="aspect-[4/5] w-full rounded-lg object-contain"
                />
                <p className="mt-1 truncate px-1 text-[10px] font-medium text-neutral-800">
                  Selected necklace
                </p>
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => (cameraState === "ready" ? stopCamera() : startCamera())}
              className="inline-flex items-center gap-2 rounded-full border border-white/25 px-4 py-2 text-sm text-white hover:bg-white/10"
            >
              <Camera className="h-4 w-4" />
              {cameraState === "ready" ? "Stop camera" : "Restart camera"}
            </button>
            <button
              type="button"
              onClick={() => {
                const nextFacingMode = facingMode === "user" ? "environment" : "user";
                setFacingMode(nextFacingMode);
                if (cameraState === "ready") {
                  window.setTimeout(() => startCamera(nextFacingMode), 0);
                }
              }}
              className="inline-flex items-center gap-2 rounded-full border border-white/25 px-4 py-2 text-sm text-white hover:bg-white/10"
            >
              <RotateCcw className="h-4 w-4" /> Flip camera
            </button>
          </div>
        </div>

        <aside className="w-full overflow-y-auto border-t border-border p-5 md:w-80 md:border-l md:border-t-0 sm:p-6">
          <p className="eyebrow">Preview controls</p>
          <h3 className="mt-2 font-serif-luxury text-xl">Fine-tune the fit</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            The same curved chain is used for every item. The pendant is extracted from the product photo by removing the connected background; reflective or busy photos may still need a clean cutout.
          </p>

          <div className="mt-5">
            <label className="mb-2 block text-sm font-medium" htmlFor="try-on-overlay">
              Necklace overlay image
            </label>
            <input
              ref={fileInputRef}
              id="try-on-overlay"
              type="file"
              accept="image/png,image/webp,image/*"
              onChange={handleOverlayUpload}
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-3 text-sm font-medium hover:bg-secondary"
            >
              <Upload className="h-4 w-4" />
              {overlayUrl ? "Choose another image" : "Choose transparent image"}
            </button>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              The app automatically tries to remove the product photo background. For best results, use a pendant cutout with transparency.
            </p>
          </div>

          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between gap-3">
              <label htmlFor="try-on-width" className="text-sm font-medium">
                Necklace width
              </label>
              <span className="text-xs tabular-nums text-muted-foreground">{overlayWidth}%</span>
            </div>
            <input
              id="try-on-width"
              type="range"
              min="18"
              max="78"
              value={overlayWidth}
              onChange={(event) => setOverlayWidth(Number(event.target.value))}
              className="w-full accent-[var(--champagne)]"
            />
          </div>

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between gap-3">
              <label htmlFor="try-on-top" className="text-sm font-medium">
                Vertical position
              </label>
              <span className="text-xs tabular-nums text-muted-foreground">{overlayTop}%</span>
            </div>
            <input
              id="try-on-top"
              type="range"
              min="25"
              max="62"
              value={overlayTop}
              onChange={(event) => setOverlayTop(Number(event.target.value))}
              className="w-full accent-[var(--champagne)]"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setOverlayWidth(46);
              setOverlayTop(43);
            }}
            className="mt-5 w-full rounded-full border border-border px-4 py-2.5 text-sm hover:bg-secondary"
          >
            Reset placement
          </button>

          {cameraError && (
            <p
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{cameraError}</span>
            </p>
          )}

          <p className="mt-5 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
            Camera video stays in this browser session; this feature does not upload or save camera
            footage. Preview proportions are approximate and are not a guarantee of real-world fit.
          </p>
        </aside>
      </section>
    </div>
  );
};
