import { useEffect, useRef, useState } from "react";
import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

type Props = {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  imageUrl: string;
  mirrored: boolean;
  widthPercent: number;
  topPercent: number;
};

/**
 * Client-side necklace tracking. Camera frames and landmarks remain in the browser.
 * This first milestone uses a transparent 2D product asset; it is not true 3D AR.
 */
export function TrackedNecklaceOverlay({
  videoRef,
  imageUrl,
  mirrored,
  widthPercent,
  topPercent,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastVideoTimeRef = useRef(-1);
  const [trackingStatus, setTrackingStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    async function initialise() {
      try {
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm",
        );
        let landmarker: FaceLandmarker;
        try {
          landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
              delegate: "GPU",
            },
            runningMode: "VIDEO",
            numFaces: 1,
            outputFaceBlendshapes: false,
          });
        } catch {
          landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
              delegate: "CPU",
            },
            runningMode: "VIDEO",
            numFaces: 1,
            outputFaceBlendshapes: false,
          });
        }
        if (cancelled) {
          landmarker.close();
          return;
        }
        landmarkerRef.current = landmarker;
        setTrackingStatus("ready");
      } catch {
        if (!cancelled) setTrackingStatus("error");
      }
    }
    void initialise();
    return () => {
      cancelled = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = imageUrl;
    image.onload = () => { imageRef.current = image; };
    image.onerror = () => { imageRef.current = null; };
    return () => { imageRef.current = null; };
  }, [imageUrl]);

  useEffect(() => {
    if (trackingStatus !== "ready") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let smoothedX: number | null = null;
    let smoothedY: number | null = null;
    let smoothedWidth: number | null = null;
    let lostFrames = 0;

    const render = () => {
      const video = videoRef.current;
      const tracker = landmarkerRef.current;
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.max(1, Math.round(rect.width * dpr));
      const pixelHeight = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);

      if (video && tracker && video.readyState >= 2 && video.currentTime !== lastVideoTimeRef.current) {
        lastVideoTimeRef.current = video.currentTime;
        const result = tracker.detectForVideo(video, performance.now());
        const face = result.faceLandmarks?.[0];
        if (face && face[152] && face[234] && face[454]) {
          const videoWidth = video.videoWidth || rect.width;
          const videoHeight = video.videoHeight || rect.height;
          const coverScale = Math.max(rect.width / videoWidth, rect.height / videoHeight);
          const renderedWidth = videoWidth * coverScale;
          const renderedHeight = videoHeight * coverScale;
          const cropX = (renderedWidth - rect.width) / 2;
          const cropY = (renderedHeight - rect.height) / 2;
          const mapX = (x: number) => {
            const px = x * renderedWidth - cropX;
            return mirrored ? rect.width - px : px;
          };
          const mapY = (y: number) => y * renderedHeight - cropY;
          const chin = face[152];
          const cheekA = face[234];
          const cheekB = face[454];
          const faceWidth = Math.hypot(
            mapX(cheekA.x) - mapX(cheekB.x),
            mapY(cheekA.y) - mapY(cheekB.y),
          );
          const targetX = (mapX(cheekA.x) + mapX(cheekB.x)) / 2;
          const targetY = mapY(chin.y) + faceWidth * ((topPercent - 34) / 100);
          const targetWidth = faceWidth * (widthPercent / 100) * 2.2;
          const alpha = 0.28;
          smoothedX = smoothedX === null ? targetX : smoothedX + (targetX - smoothedX) * alpha;
          smoothedY = smoothedY === null ? targetY : smoothedY + (targetY - smoothedY) * alpha;
          smoothedWidth = smoothedWidth === null ? targetWidth : smoothedWidth + (targetWidth - smoothedWidth) * alpha;
          lostFrames = 0;
          const asset = imageRef.current;
          if (asset && smoothedWidth && smoothedWidth > 0) {
            const aspect = asset.naturalHeight / Math.max(1, asset.naturalWidth);
            const drawWidth = smoothedWidth;
            const drawHeight = drawWidth * aspect;
            ctx.drawImage(asset, smoothedX - drawWidth / 2, smoothedY, drawWidth, drawHeight);
          }
        } else {
          lostFrames += 1;
          if (lostFrames > 8) {
            smoothedX = smoothedY = smoothedWidth = null;
          } else {
            const asset = imageRef.current;
            if (asset && smoothedX !== null && smoothedY !== null && smoothedWidth) {
              const drawHeight = smoothedWidth * asset.naturalHeight / Math.max(1, asset.naturalWidth);
              ctx.globalAlpha = Math.max(0.15, 1 - lostFrames / 10);
              ctx.drawImage(asset, smoothedX - smoothedWidth / 2, smoothedY, smoothedWidth, drawHeight);
              ctx.globalAlpha = 1;
            }
          }
        }
      }
      rafRef.current = requestAnimationFrame(render);
    };
    rafRef.current = requestAnimationFrame(render);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [trackingStatus, videoRef, mirrored, widthPercent, topPercent]);

  if (trackingStatus === "error") {
    return (
      <div className="absolute inset-x-3 bottom-3 z-[3] rounded-xl bg-black/70 p-3 text-center text-xs text-white">
        Automatic tracking could not load. Check your internet connection and reload the try-on.
      </div>
    );
  }

  return (
    <>
      <canvas ref={canvasRef} aria-label="Automatically tracked necklace preview" className="pointer-events-none absolute inset-0 z-[2] h-full w-full" />
      {trackingStatus === "loading" && (
        <div className="absolute inset-x-3 bottom-3 z-[3] rounded-xl bg-black/70 p-2 text-center text-xs text-white">
          Loading automatic necklace tracking…
        </div>
      )}
    </>
  );
}
