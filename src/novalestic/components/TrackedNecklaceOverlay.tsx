import { useEffect, useRef, useState, type RefObject } from "react";
import { FaceLandmarker, PoseLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { calculateNecklaceTransform, smoothTransform, type NecklaceTransform } from "./necklaceTracking";

type Props = {
  videoRef: RefObject<HTMLVideoElement | null>;
  imageUrl: string;
  mirrored: boolean;
  widthPercent: number;
  topPercent: number;
  onTrackingChange: (active: boolean) => void;
};

/**
 * Browser-only 2D necklace preview using face geometry and shoulder fallback.
 * Preserves the selected cutout's orientation and proportions. This is not 3D rendering.
 */
export function TrackedNecklaceOverlay({
  videoRef,
  imageUrl,
  mirrored,
  widthPercent,
  topPercent,
  onTrackingChange,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const faceTrackerRef = useRef<FaceLandmarker | null>(null);
  const poseTrackerRef = useRef<PoseLandmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastVideoTimeRef = useRef(-1);
  const previousTransformRef = useRef<NecklaceTransform | null>(null);
  const lostFramesRef = useRef(0);
  const [trackingStatus, setTrackingStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    async function initialise() {
      let faceTracker: FaceLandmarker | null = null;
      let poseTracker: PoseLandmarker | null = null;
      try {
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm",
        );
        const faceOptions = {
          runningMode: "VIDEO" as const,
          numFaces: 1,
          outputFaceBlendshapes: false,
        };
        try {
          faceTracker = await FaceLandmarker.createFromOptions(vision, {
            ...faceOptions,
            baseOptions: {
              modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
              delegate: "GPU",
            },
          });
        } catch {
          faceTracker = await FaceLandmarker.createFromOptions(vision, {
            ...faceOptions,
            baseOptions: {
              modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
              delegate: "CPU",
            },
          });
        }

        const poseOptions = {
          runningMode: "VIDEO" as const,
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        };
        try {
          poseTracker = await PoseLandmarker.createFromOptions(vision, {
            ...poseOptions,
            baseOptions: {
              modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
              delegate: "GPU",
            },
          });
        } catch {
          poseTracker = await PoseLandmarker.createFromOptions(vision, {
            ...poseOptions,
            baseOptions: {
              modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
              delegate: "CPU",
            },
          });
        }

        if (cancelled) {
          faceTracker.close();
          poseTracker.close();
          return;
        }
        faceTrackerRef.current = faceTracker;
        poseTrackerRef.current = poseTracker;
        setTrackingStatus("ready");
      } catch {
        faceTracker?.close();
        poseTracker?.close();
        if (!cancelled) setTrackingStatus("error");
      }
    }

    void initialise();
    return () => {
      cancelled = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      faceTrackerRef.current?.close();
      poseTrackerRef.current?.close();
      faceTrackerRef.current = null;
      poseTrackerRef.current = null;
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    const image = new Image();
    image.onload = () => {
      if (!disposed) imageRef.current = image;
    };
    image.onerror = () => {
      if (!disposed) imageRef.current = null;
    };
    image.src = imageUrl;
    return () => {
      disposed = true;
      imageRef.current = null;
    };
  }, [imageUrl]);

  useEffect(() => {
    if (trackingStatus !== "ready") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const drawNecklace = (asset: HTMLImageElement, transform: NecklaceTransform) => {
      ctx.save();
      ctx.translate(transform.x, transform.y);
      ctx.rotate(transform.rotation);
      const height = transform.width * asset.naturalHeight / asset.naturalWidth;
      ctx.drawImage(
        asset,
        -transform.width / 2,
        -height / 2,
        transform.width,
        height,
      );
      ctx.restore();
    };

    const render = () => {
      const video = videoRef.current;
      const faceTracker = faceTrackerRef.current;
      const poseTracker = poseTrackerRef.current;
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

      if (
        video &&
        faceTracker &&
        poseTracker &&
        video.readyState >= 2 &&
        video.currentTime !== lastVideoTimeRef.current
      ) {
        lastVideoTimeRef.current = video.currentTime;
        const timestamp = performance.now();
        let faceResult;
        let poseResult;
        try {
          faceResult = faceTracker.detectForVideo(video, timestamp);
          poseResult = poseTracker.detectForVideo(video, timestamp);
        } catch {
          onTrackingChange(false);
          setTrackingStatus("error");
          return;
        }
        const face = faceResult.faceLandmarks?.[0];
        const pose = poseResult.landmarks?.[0];
        const transform = calculateNecklaceTransform(
          face,
          pose,
          {
            width: rect.width,
            height: rect.height,
            videoWidth: video.videoWidth || rect.width,
            videoHeight: video.videoHeight || rect.height,
            mirrored,
          },
          widthPercent,
          topPercent,
        );

        if (transform) {
          // Landmark order reverses with mirroring; never rotate an upright asset upside down.
          const rotation = Math.atan(Math.tan(transform.rotation));
          const smoothed = smoothTransform(previousTransformRef.current, { ...transform, rotation }, 0.32);
          previousTransformRef.current = smoothed;
          lostFramesRef.current = 0;
        } else {
          lostFramesRef.current += 1;
          if (lostFramesRef.current > 8) {
            previousTransformRef.current = null;
          }
        }
      }
      // Redraw cached geometry even between camera frames; otherwise the image flickers away.
      const last = previousTransformRef.current;
      const asset = imageRef.current;
      const active = Boolean(last && asset && asset.naturalWidth > 0);
      onTrackingChange(active);
      if (last && asset && asset.naturalWidth > 0) {
        ctx.save();
        ctx.globalAlpha = Math.max(0.15, 1 - lostFramesRef.current / 10);
        drawNecklace(asset, last);
        ctx.restore();
      }
      rafRef.current = requestAnimationFrame(render);
    };

    rafRef.current = requestAnimationFrame(render);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      onTrackingChange(false);
    };
  }, [trackingStatus, videoRef, mirrored, widthPercent, topPercent, onTrackingChange]);

  if (trackingStatus === "error") {
    return (
      <div className="absolute inset-x-3 bottom-3 z-[3] rounded-md bg-studio/90 p-3 text-center text-xs text-studio-foreground">
        Automatic tracking is unavailable. The necklace remains visible with manual placement.
      </div>
    );
  }

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-label="Automatically tracked necklace preview"
        className="pointer-events-none absolute inset-0 z-[2] h-full w-full"
      />
      {trackingStatus === "loading" && (
        <div className="absolute inset-x-3 bottom-3 z-[3] rounded-md bg-studio/90 p-2 text-center text-xs text-studio-foreground">
          Loading automatic necklace tracking…
        </div>
      )}
    </>
  );
}
