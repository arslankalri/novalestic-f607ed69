import React, { useCallback, useEffect, useRef, useState } from "react";
import { TrackedNecklaceOverlay } from "./TrackedNecklaceOverlay";
import { AlertCircle, Camera, RotateCcw, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inspectNecklaceImage, necklacePreviewSources, type NecklacePreviewKind } from "./necklacePreview";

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
  const [localOverlayUrl, setLocalOverlayUrl] = useState("");
  const [preview, setPreview] = useState<{ url: string; kind: NecklacePreviewKind } | null>(null);
  const [imageState, setImageState] = useState<"loading" | "ready" | "error">("loading");
  const [imageError, setImageError] = useState("");
  const [overlayWidth, setOverlayWidth] = useState(50);
  const [overlayTop, setOverlayTop] = useState(52);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [automaticTracking, setAutomaticTracking] = useState(true);
  const [trackingActive, setTrackingActive] = useState(false);
  const cameraRequestRef = useRef(0);
  const cameraWantedRef = useRef(false);
  const sources = necklacePreviewSources(localOverlayUrl || tryOnImageUrl, productImageUrl);
  const sourceKey = JSON.stringify(sources);
  const previewUrl = preview?.url || (imageState === "loading" ? sources[0] : undefined);
  const isCutout = preview?.kind === "cutout";
  const onTrackingChange = useCallback((active: boolean) => setTrackingActive(active), []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setPreview(null);
    setImageState("loading");
    setTrackingActive(false);
    setImageError("");
    async function prepareImage() {
      const candidates: string[] = JSON.parse(sourceKey);
      for (const url of candidates) {
        try {
          const kind = await inspectNecklaceImage(url);
          if (!cancelled) {
            setPreview({ url, kind });
            setImageState("ready");
          }
          return;
        } catch {
          // Try only another image belonging to this same product.
        }
      }
      if (!cancelled) {
        setImageState("error");
        setImageError(candidates.length ? "This necklace image could not load. Try reopening the preview." : "No image is available for this necklace yet.");
      }
    }
    void prepareImage();
    return () => { cancelled = true; };
  }, [open, sourceKey]);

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
    cameraRequestRef.current += 1;
    cameraWantedRef.current = false;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraState("idle");
    setTrackingActive(false);
  };

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open, onClose]);

  const startCamera = async (requestedFacingMode: "user" | "environment" = facingMode) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "This browser cannot access a camera. Use a recent browser over HTTPS and try again.",
      );
      setCameraState("error");
      return;
    }

    stopCamera();
    cameraWantedRef.current = true;
    const request = cameraRequestRef.current;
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
      if (!cameraWantedRef.current || request !== cameraRequestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      if (cameraWantedRef.current && request === cameraRequestRef.current) setCameraState("ready");
    } catch (error) {
      if (request !== cameraRequestRef.current) return;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      cameraWantedRef.current = false;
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
      setImageError(
        "Choose an image file with a transparent background, ideally a PNG or WebP.",
      );
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setLocalOverlayUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return nextUrl;
    });
    event.target.value = "";
  };

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-foreground/70 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="necklace-try-on-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <section className="relative flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-y-auto rounded-lg bg-background shadow-lift md:flex-row md:overflow-hidden">
        <Button
          type="button"
          onClick={handleClose}
          aria-label="Close virtual try-on"
          variant="outline"
          size="icon"
          className="absolute right-3 top-3 z-10 rounded-full"
        >
          <X className="h-5 w-5" />
        </Button>

        <div className="min-w-0 shrink-0 flex-1 bg-studio p-3 text-studio-foreground sm:p-5">
          <div className="mb-3 pr-12">
            <p className="text-xs uppercase text-studio-foreground/60">Novalestic Studio</p>
            <h2 id="necklace-try-on-title" className="mt-1 font-serif-luxury text-2xl">
              Try it on
            </h2>
            <p className="mt-1 break-words text-sm text-studio-foreground/75">{productName}</p>
          </div>

          <div className="try-on-stage relative mx-auto overflow-hidden rounded-lg bg-studio-surface" aria-label="Selected necklace preview">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              aria-label="Live camera preview"
              className={`h-full w-full object-cover ${facingMode === "user" ? "-scale-x-100" : ""}`}
            />
            {cameraState !== "ready" && (
              <div className="absolute inset-x-3 top-3 flex items-center justify-center gap-2 text-xs text-studio-foreground/75">
                <Camera className="h-4 w-4" />
                <span>{cameraState === "starting" ? "Starting camera…" : "Camera off"}</span>
              </div>
            )}

            {previewUrl && (!trackingActive || !automaticTracking || !isCutout || cameraState !== "ready") && (
              <figure
                className={`pointer-events-none absolute z-[2] -translate-x-1/2 -translate-y-1/2 ${isCutout ? "" : "overflow-hidden rounded-md border border-border bg-card p-1.5 text-card-foreground shadow-soft"}`}
                style={{ left: "50%", top: `${overlayTop}%`, width: `${overlayWidth}%` }}
              >
                <img
                  src={previewUrl}
                  alt={`${productName} ${isCutout ? "necklace cutout" : "product photo"}`}
                  className="block h-auto max-h-full w-full object-contain"
                  onError={() => setImageError("This necklace image could not load. Try reopening the preview.")}
                />
                {!isCutout && <figcaption className="pt-1.5 text-center text-xs">Product photo</figcaption>}
              </figure>
            )}
            {cameraState === "ready" && isCutout && automaticTracking && preview && (
              <TrackedNecklaceOverlay
                videoRef={videoRef}
                imageUrl={preview.url}
                mirrored={facingMode === "user"}
                widthPercent={overlayWidth}
                topPercent={overlayTop}
                onTrackingChange={onTrackingChange}
              />
            )}
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={cameraState === "starting"}
              onClick={() => (cameraState === "ready" ? stopCamera() : startCamera())}
              variant="secondary"
            >
              <Camera className="h-4 w-4" />
              {cameraState === "ready" ? "Stop camera" : cameraState === "starting" ? "Starting camera…" : "Start camera"}
            </Button>
            <Button
              type="button"
              onClick={() => {
                const nextFacingMode = facingMode === "user" ? "environment" : "user";
                setFacingMode(nextFacingMode);
                if (cameraState === "ready" || cameraState === "starting") void startCamera(nextFacingMode);
              }}
              variant="secondary"
            >
              <RotateCcw className="h-4 w-4" /> Flip camera
            </Button>
          </div>
        </div>

        <aside className="w-full shrink-0 border-t border-border p-5 sm:p-6 md:w-80 md:overflow-y-auto md:border-l md:border-t-0">
          <p className="eyebrow">Preview controls</p>
          <h3 className="mt-2 font-serif-luxury text-xl">Fine-tune the fit</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {isCutout
              ? "This is the selected necklace’s transparent image. Camera tracking is approximate; no background removal is performed."
              : "This selected product photo includes its background. It is a photo comparison, not a fitted necklace overlay; no background removal or photo tracking is performed."}
          </p>
          {isCutout && (
            <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={automaticTracking} onChange={(event) => { setAutomaticTracking(event.target.checked); setTrackingActive(false); }} className="accent-champagne" />
              Automatic tracking
            </label>
          )}

          <div className="mt-5">
            <label className="mb-2 block text-sm font-medium" htmlFor="try-on-overlay">
              Necklace image
            </label>
            <input
              ref={fileInputRef}
              id="try-on-overlay"
              type="file"
              accept="image/png,image/webp,image/*"
              onChange={handleOverlayUpload}
              className="sr-only"
            />
            <Button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              variant="outline"
              className="h-auto w-full whitespace-normal border-dashed py-3"
            >
              <Upload className="h-4 w-4" />
              Choose another image
            </Button>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Optional image stays on this device and does not change the product listing.
            </p>
            {localOverlayUrl && <Button variant="link" className="mt-1 h-auto p-0" onClick={() => setLocalOverlayUrl("")}>Use product image</Button>}
          </div>

          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between gap-3">
              <label htmlFor="try-on-width" className="text-sm font-medium">
                {isCutout ? "Necklace width" : "Preview width"}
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
              className="w-full accent-champagne"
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
              className="w-full accent-champagne"
            />
          </div>

          <Button
            type="button"
            onClick={() => {
              setOverlayWidth(50);
              setOverlayTop(52);
            }}
            variant="outline"
            className="mt-5 w-full"
          >
            Reset placement
          </Button>

          {imageError && <p role="alert" className="mt-4 text-sm text-destructive">{imageError}</p>}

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
