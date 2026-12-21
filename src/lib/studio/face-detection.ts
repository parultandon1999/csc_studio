import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";

export interface FaceLandmarks {
  leftEye: { x: number; y: number };
  rightEye: { x: number; y: number };
  noseTip: { x: number; y: number };
  mouthCenter: { x: number; y: number };
  leftEar: { x: number; y: number };
  rightEar: { x: number; y: number };
}

export interface FaceDetectionResult {
  detected: boolean;
  boundingBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  landmarks?: FaceLandmarks;
  confidence?: number;
  // Calculated metrics
  headTiltAngle?: number; // in degrees
  faceSize?: number; // as percentage of image height
  eyeLevel?: number; // y-coordinate of eye line
  isLookingStraight?: boolean;
}

let faceDetector: FaceDetector | null = null;
let isInitializing = false;
let initializationPromise: Promise<void> | null = null;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => {
        window.clearTimeout(timer);
        resolve(v);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Initialize MediaPipe Face Detector
 * This is called once and cached for subsequent detections
 */
export async function initializeFaceDetector(): Promise<void> {
  if (faceDetector) return;

  if (isInitializing && initializationPromise) {
    return initializationPromise;
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("You are offline. Face detection needs internet access once to download the model.");
  }

  isInitializing = true;

  initializationPromise = (async () => {
    try {
      const vision = await withTimeout(
        FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
        ),
        20000,
        "Timed out loading face detection runtime. Check your internet connection.",
      );

      faceDetector = await withTimeout(
        FaceDetector.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
            delegate: "GPU",
          },
          runningMode: "IMAGE",
          minDetectionConfidence: 0.5,
        }),
        25000,
        "Timed out downloading face detection model. Check your internet connection.",
      );

      isInitializing = false;
    } catch (error) {
      console.error("Failed to initialize face detector:", error);
      isInitializing = false;
      faceDetector = null;
      throw error;
    }
  })();

  return initializationPromise;
}

/**
 * Detect face in an image and return landmarks and metrics
 * @param imageElement - HTMLImageElement or HTMLCanvasElement containing the photo
 * @param imageWidth - Width of the image for percentage calculations
 * @param imageHeight - Height of the image for percentage calculations
 */
export async function detectFace(
  imageElement: HTMLImageElement | HTMLCanvasElement,
  imageWidth: number,
  imageHeight: number
): Promise<FaceDetectionResult> {
  if (!faceDetector) {
    await initializeFaceDetector();
  }
  
  if (!faceDetector) {
    return { detected: false };
  }
  
  try {
    const detections = faceDetector.detect(imageElement);
    
    if (!detections || !detections.detections || detections.detections.length === 0) {
      return { detected: false };
    }
    
    // Get the first (most confident) face detection
    const detection = detections.detections[0];
    const bbox = detection.boundingBox;
    const keypoints = detection.keypoints;
    
    if (!bbox || !keypoints || keypoints.length < 6) {
      return { detected: false };
    }
    
    // Extract landmarks (MediaPipe BlazeFace returns 6 keypoints)
    // 0: right eye, 1: left eye, 2: nose tip, 3: mouth, 4: right ear, 5: left ear
    const landmarks: FaceLandmarks = {
      rightEye: { x: keypoints[0].x * imageWidth, y: keypoints[0].y * imageHeight },
      leftEye: { x: keypoints[1].x * imageWidth, y: keypoints[1].y * imageHeight },
      noseTip: { x: keypoints[2].x * imageWidth, y: keypoints[2].y * imageHeight },
      mouthCenter: { x: keypoints[3].x * imageWidth, y: keypoints[3].y * imageHeight },
      rightEar: { x: keypoints[4].x * imageWidth, y: keypoints[4].y * imageHeight },
      leftEar: { x: keypoints[5].x * imageWidth, y: keypoints[5].y * imageHeight },
    };
    
    // Calculate metrics
    const eyeLevel = (landmarks.leftEye.y + landmarks.rightEye.y) / 2;
    const faceHeight = bbox.height * imageHeight;
    const faceSize = (faceHeight / imageHeight) * 100;
    
    // Calculate head tilt angle (based on eye line angle)
    const eyeDeltaX = landmarks.rightEye.x - landmarks.leftEye.x;
    const eyeDeltaY = landmarks.rightEye.y - landmarks.leftEye.y;
    const headTiltAngle = (Math.atan2(eyeDeltaY, eyeDeltaX) * 180) / Math.PI;
    
    // Check if looking straight (eyes relatively level, tilt within ±10 degrees)
    const isLookingStraight = Math.abs(headTiltAngle) < 10;
    
    return {
      detected: true,
      boundingBox: {
        x: bbox.originX * imageWidth,
        y: bbox.originY * imageHeight,
        width: bbox.width * imageWidth,
        height: bbox.height * imageHeight,
      },
      landmarks,
      confidence: detection.categories?.[0]?.score || 0,
      headTiltAngle,
      faceSize,
      eyeLevel,
      isLookingStraight,
    };
  } catch (error) {
    console.error("Face detection error:", error);
    return { detected: false };
  }
}

/**
 * Clean up face detector resources
 */
export function disposeFaceDetector(): void {
  if (faceDetector) {
    faceDetector.close();
    faceDetector = null;
  }
  isInitializing = false;
  initializationPromise = null;
}
