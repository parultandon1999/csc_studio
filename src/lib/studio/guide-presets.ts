import type { GuidePreset, GuidePresetId } from "./types";

/**
 * Guide presets for different passport photo standards
 * 
 * ICAO: International Civil Aviation Organization standard
 * US: US passport photos (2x2 inches)
 * India: Indian passport photos (35x45mm)
 * EU: European Union Schengen visa photos
 */

export const GUIDE_PRESETS: Record<GuidePresetId, GuidePreset> = {
  icao: {
    id: "icao",
    name: "ICAO Standard",
    // Standard ICAO dimensions
    faceXInset: 0.18,
    faceTopInset: 0.12,
    faceBottomInset: 0.20,
    // ICAO: 70-80% head height
    minFaceHeightPercent: 70,
    maxFaceHeightPercent: 80,
    minAspectRatio: 0.6,
    maxAspectRatio: 0.9,
    minShoulderHeightPercent: 85,
    centerToleranceX: 0.14,
    centerToleranceY: 0.14,
    eyeLinePosition: 0.45,
    chinLinePosition: 0.90,
    chinLineWidth: 0.67,
  },
  us: {
    id: "us",
    name: "US Passport",
    // US: slightly looser requirements, more centered
    faceXInset: 0.20,
    faceTopInset: 0.15,
    faceBottomInset: 0.18,
    // US: 50-69% head height (less strict)
    minFaceHeightPercent: 50,
    maxFaceHeightPercent: 69,
    minAspectRatio: 0.6,
    maxAspectRatio: 0.85,
    minShoulderHeightPercent: 80,
    centerToleranceX: 0.12,
    centerToleranceY: 0.12,
    eyeLinePosition: 0.50, // eyes slightly higher
    chinLinePosition: 0.88,
    chinLineWidth: 0.70,
  },
  india: {
    id: "india",
    name: "India Passport",
    // India: stricter requirements, 80% face coverage
    faceXInset: 0.15,
    faceTopInset: 0.10,
    faceBottomInset: 0.15,
    // India: 70-80% face area (similar to ICAO but enforced more strictly)
    minFaceHeightPercent: 70,
    maxFaceHeightPercent: 80,
    minAspectRatio: 0.65,
    maxAspectRatio: 0.85,
    minShoulderHeightPercent: 88, // shoulders must be more visible
    centerToleranceX: 0.10, // stricter centering
    centerToleranceY: 0.10,
    eyeLinePosition: 0.42,
    chinLinePosition: 0.92,
    chinLineWidth: 0.65,
  },
  eu: {
    id: "eu",
    name: "EU/Schengen",
    // EU: similar to ICAO but stricter centering
    faceXInset: 0.17,
    faceTopInset: 0.12,
    faceBottomInset: 0.18,
    // EU: 70-80% head height, strict ICAO compliance
    minFaceHeightPercent: 70,
    maxFaceHeightPercent: 80,
    minAspectRatio: 0.62,
    maxAspectRatio: 0.88,
    minShoulderHeightPercent: 87,
    centerToleranceX: 0.10, // stricter than ICAO
    centerToleranceY: 0.10,
    eyeLinePosition: 0.45,
    chinLinePosition: 0.90,
    chinLineWidth: 0.67,
  },
};

export const GUIDE_PRESET_LIST: GuidePreset[] = [
  GUIDE_PRESETS.icao,
  GUIDE_PRESETS.us,
  GUIDE_PRESETS.india,
  GUIDE_PRESETS.eu,
];
