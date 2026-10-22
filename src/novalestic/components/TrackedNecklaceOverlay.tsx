import { useEffect, useRef, useState, type RefObject } from "react";
import { FaceLandmarker, PoseLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

type Props = {
  videoRef: RefObject<HTMLVideoElement | null>;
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
  const poseLandmarkerRef = useRef<PoseLandmarker | null>(null);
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
        // Necklace placement should follow the torso, not just the face.
        try {
          poseLandmarkerRef.current = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
              delegate: "GPU",
            },
            runningMode: "VIDEO",
            numPoses: 1,
            minPoseDetectionConfidence: 0.45,
            minPosePresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
          });
        } catch {
          poseLandmarkerRef.current = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
              delegate: "CPU",
            },
            runningMode: "VIDEO",
            numPoses: 1,
            minPoseDetectionConfidence: 0.45,
            minPosePresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
          });
        }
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
      poseLandmarkerRef.current?.close();
      poseLandmarkerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const image = new Image();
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
      const poseTracker = poseLandmarkerRef.current;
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

      if (video && tracker && poseTracker && video.readyState >= 2 && video.currentTime !== lastVideoTimeRef.current) {
        lastVideoTimeRef.current = video.currentTime;
        const now = performance.now();
        const result = tracker.detectForVideo(video, now);
        const poseResult = poseTracker.detectForVideo(video, now);
        const face = result.faceLandmarks?.[0];
        const pose = poseResult.landmarks?.[0];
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
          // Pose landmarks 11/12 are shoulders. Prefer them for a torso-
          // anchored necklace that stays aligned when the head turns.
          const shoulderLeft = pose?.[11];
          const shoulderRight = pose?.[12];
          const shouldersReliable =
            shoulderLeft && shoulderRight &&
            (shoulderLeft.visibility ?? 1) > 0.35 &&
            (shoulderRight.visibility ?? 1) > 0.35;
          let targetX: number;
          let targetY: number;
          let targetWidth: number;
          if (shouldersReliable) {
            const leftX = mapX(shoulderLeft.x);
            const rightX = mapX(shoulderRight.x);
            const leftY = mapY(shoulderLeft.y);
            const rightY = mapY(shoulderRight.y);
            const shoulderWidth = Math.hypot(leftX - rightX, leftY - rightY);
            targetX = (leftX + rightX) / 2;
            targetY = (leftY + rightY) / 2 - shoulderWidth * (0.34 - topPercent / 100);
            targetWidth = shoulderWidth * (widthPercent / 100) * 1.1;
          } else {
            // Fallback for close-up framing where shoulders are not visible.
            targetX = (mapX(cheekA.x) + mapX(cheekB.x)) / 2;
            targetY = mapY(chin.y) + faceWidth * ((topPercent - 34) / 100);
            targetWidth = faceWidth * (widthPercent / 100) * 2.2;
          }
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
