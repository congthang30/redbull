import * as THREE from 'three';

export type TrackingState =
  | 'INITIALIZING'
  | 'SEARCHING'
  | 'DETECTED'
  | 'TRACKING'
  | 'TEMPORARILY_LOST'
  | 'TRACKING_LOST'
  | 'RECOVERING';

export type ExperiencePhase =
  | 'IDLE_WAITING'
  | 'PHASE_01_DETECTION'
  | 'PHASE_02_AWAKENING'
  | 'PHASE_03_ORBIT'
  | 'PHASE_04_LIGHTNING'
  | 'PHASE_05_TWIN_BULL'
  | 'PHASE_06_AURA';

export type QualityTier = 'high' | 'medium' | 'low';

export interface QualityProfile {
  tier: QualityTier;
  maxPixelRatio: number;
  risingParticles: number;
  orbitParticles: number;
  burstParticles: number;
  sparkParticles: number;
  bullParticles: number;
  lightningBolts: number;
  lightningSegments: number;
  enableBloomGlow: boolean;
  enableTwinBulls: boolean;
  enableGroundEffect: boolean;
}

export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  high: {
    tier: 'high',
    maxPixelRatio: 2.0,
    risingParticles: 110,
    orbitParticles: 120,
    burstParticles: 160,
    sparkParticles: 80,
    bullParticles: 100,
    lightningBolts: 5,
    lightningSegments: 12,
    enableBloomGlow: true,
    enableTwinBulls: true,
    enableGroundEffect: true,
  },
  medium: {
    tier: 'medium',
    maxPixelRatio: 1.75,
    risingParticles: 75,
    orbitParticles: 84,
    burstParticles: 110,
    sparkParticles: 52,
    bullParticles: 68,
    lightningBolts: 3,
    lightningSegments: 9,
    enableBloomGlow: true,
    enableTwinBulls: true,
    enableGroundEffect: true,
  },
  low: {
    tier: 'low',
    maxPixelRatio: 1.5,
    risingParticles: 40,
    orbitParticles: 48,
    burstParticles: 64,
    sparkParticles: 28,
    bullParticles: 36,
    lightningBolts: 2,
    lightningSegments: 7,
    enableBloomGlow: false,
    enableTwinBulls: true,
    enableGroundEffect: false,
  },
};

export interface RedBullCanDimensions {
  /** Width of the can relative to the compiled image target width (1.0) */
  width: number;
  /** Height of the can relative to the compiled image target width */
  height: number;
  /** Radius of the can in anchor local units */
  radius: number;
  /** Center offset of the physical can inside the image target */
  centerOffset: THREE.Vector3;
  /** Whether to render a subtle depth-only occluder so rear effects wrap behind the can */
  enableDepthOccluder: boolean;
}

export interface RedBullPalette {
  gold: THREE.Color;
  brightGold: THREE.Color;
  whiteGold: THREE.Color;
  electricBlue: THREE.Color;
  cyan: THREE.Color;
  deepBlue: THREE.Color;
  bullRed: THREE.Color;
  bullGlow: THREE.Color;
}

export interface RedBullPhaseTiming {
  phase01DetectionSec: number;
  phase02AwakeningSec: number;
  phase03OrbitIntroSec: number;
  phase04LightningIntroSec: number;
  phase05TwinBullSec: number;
}

export interface RedBullTrackingConfig {
  /** Path to 8th Wall image target metadata JSON(s). */
  targetMetadataUrl: string;
  /** How fast opacity fades out when tracking is lost (seconds) */
  lostFadeDurationSec: number;
  /** How fast opacity fades back in when tracking recovers (seconds) */
  recoverFadeDurationSec: number;
  smoothing: {
    positionMinCutoffHz: number;
    positionBeta: number;
    positionDCutoffHz: number;
    rotationMinCutoffHz: number;
    rotationSpeedGain: number;
    rotationDCutoffHz: number;
    scaleMinCutoffHz: number;
    scaleBeta: number;
    maxPredictionMs: number;
  };
  stability: {
    minFrontFacingDot: number;
    minValidScale: number;
    maxValidScale: number;
    maxScaleRatioPerFrame: number;
    lostGraceMs: number;
    maxMicroHoldLinearSpeed: number;
    maxMicroHoldAngularSpeed: number;
    filterResetLossMs: number;
  };
}

export const REDBULL_CONFIG = {
  can: {
    // Measured directly from img-target.jpeg (1086x1448):
    // can occupies 56.08% of target width and 90.42% of target width in height,
    // centered at x = -0.0005, y = -0.0359.
    width: 0.5608,
    height: 0.9042,
    radius: 0.2804,
    centerOffset: new THREE.Vector3(0.0, -0.036, -0.18),
    enableDepthOccluder: true,
  } satisfies RedBullCanDimensions,

  palette: {
    gold: new THREE.Color(0xffc700),
    brightGold: new THREE.Color(0xffe66d),
    whiteGold: new THREE.Color(0xfff6d1),
    electricBlue: new THREE.Color(0x0066ff),
    cyan: new THREE.Color(0x00e5ff),
    deepBlue: new THREE.Color(0x0a1c4e),
    bullRed: new THREE.Color(0xe31837),
    bullGlow: new THREE.Color(0xff4d2e),
  } satisfies RedBullPalette,

  timing: {
    phase01DetectionSec: 1.3,
    phase02AwakeningSec: 2.1,
    phase03OrbitIntroSec: 1.4,
    phase04LightningIntroSec: 1.8,
    phase05TwinBullSec: 3.4,
  } satisfies RedBullPhaseTiming,

  tracking: {
    targetMetadataUrl: '/targets/redbull-250ml/redbull-250ml.json',
    lostFadeDurationSec: 0.55,
    recoverFadeDurationSec: 0.2,
    smoothing: {
      positionMinCutoffHz: 6.0,
      positionBeta: 45.0,
      positionDCutoffHz: 6.0,
      rotationMinCutoffHz: 6.5,
      rotationSpeedGain: 25.0,
      rotationDCutoffHz: 6.0,
      scaleMinCutoffHz: 4.5,
      scaleBeta: 15.0,
      maxPredictionMs: 25,
    },
    stability: {
      minFrontFacingDot: -0.25,
      minValidScale: 0.01,
      maxValidScale: 200.0,
      maxScaleRatioPerFrame: 1.8,
      lostGraceMs: 140,
      maxMicroHoldLinearSpeed: 0.35,
      maxMicroHoldAngularSpeed: 1.1,
      filterResetLossMs: 200,
    },
  } satisfies RedBullTrackingConfig,

  intensity: {
    master: 1.0,
    aura: 0.85,
    rings: 1.0,
    lightning: 0.95,
    particles: 1.0,
    shockwave: 1.0,
    bulls: 1.0,
  },
} as const;
