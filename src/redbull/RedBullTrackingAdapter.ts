import * as THREE from 'three';
import { XR8Promise } from '@8thwall/engine';
import type { XR8Global, XR8ImageTargetEventDetail } from '../types/eighthwall';
import { REDBULL_CONFIG, TrackingState } from './RedBullConfig';
import { AdaptiveQuatFilter, OneEuroScalar, OneEuroVec3 } from './utils/PoseFilter';

export interface TargetPoseSnapshot {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: number;
  visible: boolean;
}

export interface TrackingAdapterCallbacks {
  onStateChange: (state: TrackingState) => void;
  onTargetFirstDetected: () => void;
  onSceneReady: (scene: THREE.Scene, renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) => void;
  onFrame: (dtSec: number, isTrackingVisible: boolean) => void;
  onZoomAvailability?: (supported: boolean, maxZoom: number) => void;
  onError?: (message: string) => void;
}

/**
 * Dedicated tracking adapter decoupling 8th Wall's XR8 runtime from Three.js effects:
 * - Initializes camera & self-hosted 8th Wall XR8 image tracking pipeline
 * - Subscribes to reality.imagescanning / imagefound / imageupdated / imagelost
 * - Filters & exposes target pose without per-frame allocations
 * - Provides a stable Three.js anchor root for RedBullScene
 * - Handles clean resource & camera teardown
 */
export class RedBullTrackingAdapter {
  private xr8: XR8Global | null = null;
  private threeScene: THREE.Scene | null = null;
  private threeRenderer: THREE.WebGLRenderer | null = null;
  private canvasEl: HTMLCanvasElement | null = null;
  private videoTrack: MediaStreamTrack | null = null;
  private zoomLevel = 1;
  private maxZoom = 2;
  private zoomSupported = false;
  private resizeHandler: (() => void) | null = null;
  private contextLostHandler: ((e: Event) => void) | null = null;
  private contextRestoredHandler: (() => void) | null = null;
  private poseUpdateIntervalMs = 0;

  private effectRoot: THREE.Object3D | null = null;
  private state: TrackingState = 'INITIALIZING';
  private hasEverDetected = false;
  private running = false;
  private maxDpr = 1.5;

  // Zero-allocation scratch vectors & pose filters
  private readonly candidatePos = new THREE.Vector3();
  private readonly candidateQuat = new THREE.Quaternion();
  private readonly scratchNormal = new THREE.Vector3();
  private readonly scratchToCam = new THREE.Vector3();
  private readonly scratchVelocity = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private readonly targetQuat = new THREE.Quaternion();
  private readonly filteredPos = new THREE.Vector3();
  private readonly filteredQuat = new THREE.Quaternion();
  private readonly renderedPos = new THREE.Vector3();
  private readonly renderedQuat = new THREE.Quaternion();

  private readonly posFilter = new OneEuroVec3(
    REDBULL_CONFIG.tracking.smoothing.positionMinCutoffHz,
    REDBULL_CONFIG.tracking.smoothing.positionBeta,
    REDBULL_CONFIG.tracking.smoothing.positionDCutoffHz,
  );
  private readonly quatFilter = new AdaptiveQuatFilter(
    REDBULL_CONFIG.tracking.smoothing.rotationMinCutoffHz,
    REDBULL_CONFIG.tracking.smoothing.rotationSpeedGain,
    REDBULL_CONFIG.tracking.smoothing.rotationDCutoffHz,
  );
  private readonly scaleFilter = new OneEuroScalar(
    REDBULL_CONFIG.tracking.smoothing.scaleMinCutoffHz,
    REDBULL_CONFIG.tracking.smoothing.scaleBeta,
  );

  private targetScale = 1;
  private filteredScale = 1;
  private renderedScale = 1;
  private hasPose = false;
  private isTargetActive = false;

  private lastUpdateMs = performance.now();
  private lastDetectionMs = 0;
  private degradedSinceMs: number | null = null;
  private lostSinceMs: number | null = null;

  private readonly poseSnapshot: TargetPoseSnapshot = {
    position: this.renderedPos,
    quaternion: this.renderedQuat,
    scale: 1,
    visible: false,
  };

  private readonly callbacks: TrackingAdapterCallbacks;

  constructor(callbacks: TrackingAdapterCallbacks) {
    this.callbacks = callbacks;
  }

  public setEffectRoot(root: THREE.Object3D): void {
    this.effectRoot = root;
  }

  public setMaxDpr(dpr: number): void {
    this.maxDpr = dpr;
  }

  public getLastDetectionMs(): number {
    return this.lastDetectionMs;
  }

  public getPoseUpdateIntervalMs(): number {
    return this.poseUpdateIntervalMs;
  }

  public async setZoom(targetZoom: number): Promise<number> {
    if (!this.videoTrack || !this.zoomSupported) return 1;
    const clamped = Math.max(1, Math.min(this.maxZoom, targetZoom));
    try {
      await this.videoTrack.applyConstraints({
        advanced: [{ zoom: clamped } as MediaTrackConstraintSet],
      });
      this.zoomLevel = clamped;
    } catch {
      // Ignore if device rejects zoom constraint
    }
    return this.zoomLevel;
  }

  public getZoom(): number {
    return this.zoomLevel;
  }

  private applyCameraConstraints(track: MediaStreamTrack): void {
    if (!track.getCapabilities) return;
    const caps = track.getCapabilities() as MediaTrackCapabilities & {
      zoom?: { min: number; max: number };
    };

    if (caps.zoom && caps.zoom.max >= 1.5) {
      this.zoomSupported = true;
      this.maxZoom = Math.min(caps.zoom.max, 3.0);
      this.callbacks.onZoomAvailability?.(true, this.maxZoom);
    } else {
      this.zoomSupported = false;
      this.callbacks.onZoomAvailability?.(false, 1);
    }
  }

  public getState(): TrackingState {
    return this.state;
  }

  public getTargetPose(): Readonly<TargetPoseSnapshot> {
    this.poseSnapshot.scale = this.renderedScale;
    this.poseSnapshot.visible = this.isTargetActive;
    return this.poseSnapshot;
  }

  private setState(next: TrackingState): void {
    if (this.state === next) return;
    this.state = next;
    this.callbacks.onStateChange(next);
  }

  private isValidPoseDetail(detail: XR8ImageTargetEventDetail, nextScale: number): boolean {
    const p = detail.position;
    const r = detail.rotation;
    if (
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      !Number.isFinite(p.z) ||
      !Number.isFinite(r.x) ||
      !Number.isFinite(r.y) ||
      !Number.isFinite(r.z) ||
      !Number.isFinite(r.w) ||
      !Number.isFinite(nextScale)
    ) {
      return false;
    }
    const { minValidScale, maxValidScale } = REDBULL_CONFIG.tracking.stability;
    if (nextScale < minValidScale || nextScale > maxValidScale) {
      return false;
    }
    const qLenSq = r.x * r.x + r.y * r.y + r.z * r.z + r.w * r.w;
    return qLenSq > 1e-6;
  }

  private snapFiltersToCandidate(nextScale: number): void {
    this.targetPos.copy(this.candidatePos);
    this.targetQuat.copy(this.candidateQuat);
    this.targetScale = nextScale;

    this.filteredPos.copy(this.candidatePos);
    this.filteredQuat.copy(this.candidateQuat);
    this.filteredScale = nextScale;

    this.renderedPos.copy(this.candidatePos);
    this.renderedQuat.copy(this.candidateQuat);
    this.renderedScale = nextScale;

    this.posFilter.reset(this.candidatePos);
    this.quatFilter.reset(this.candidateQuat);
    this.scaleFilter.reset(nextScale);

    if (this.effectRoot) {
      this.effectRoot.position.copy(this.renderedPos);
      this.effectRoot.quaternion.copy(this.renderedQuat);
      this.effectRoot.scale.setScalar(this.renderedScale);
    }
  }

  private recordPose(detail: XR8ImageTargetEventDetail, isFoundEvent: boolean): void {
    const now = performance.now();
    if (!isFoundEvent && now <= this.lastDetectionMs) return;

    const nextScale = detail.scale > 0 ? detail.scale : 1;
    if (!this.isValidPoseDetail(detail, nextScale)) return;

    this.candidatePos.set(detail.position.x, detail.position.y, detail.position.z);
    this.candidateQuat.set(detail.rotation.x, detail.rotation.y, detail.rotation.z, detail.rotation.w).normalize();

    // Reject 180-deg inverted planar flips
    this.scratchNormal.set(0, 0, 1).applyQuaternion(this.candidateQuat);
    this.scratchToCam.copy(this.candidatePos).negate();
    const toCamLen = this.scratchToCam.length();
    if (toCamLen > 1e-4) {
      this.scratchToCam.multiplyScalar(1 / toCamLen);
      if (this.scratchNormal.dot(this.scratchToCam) < REDBULL_CONFIG.tracking.stability.minFrontFacingDot) {
        return;
      }
    }

    const { filterResetLossMs, maxScaleRatioPerFrame } = REDBULL_CONFIG.tracking.stability;
    if (this.lastDetectionMs > 0) {
      const interval = now - this.lastDetectionMs;
      this.poseUpdateIntervalMs =
        this.poseUpdateIntervalMs === 0 ? interval : this.poseUpdateIntervalMs * 0.75 + interval * 0.25;
    }

    const wasLostLong =
      (this.lostSinceMs !== null && now - this.lostSinceMs > filterResetLossMs) ||
      (this.lastDetectionMs > 0 && now - this.lastDetectionMs > filterResetLossMs);

    if (!this.hasPose || wasLostLong) {
      this.snapFiltersToCandidate(nextScale);
      this.hasPose = true;
      this.isTargetActive = true;
      this.degradedSinceMs = null;
      this.lostSinceMs = null;
      this.lastDetectionMs = now;

      if (!this.hasEverDetected) {
        this.hasEverDetected = true;
        this.setState('DETECTED');
        this.callbacks.onTargetFirstDetected();
      } else {
        this.setState('RECOVERING');
      }
      return;
    }

    if (
      isFoundEvent ||
      this.state === 'TEMPORARILY_LOST' ||
      this.state === 'TRACKING_LOST' ||
      this.state === 'RECOVERING'
    ) {
      this.snapFiltersToCandidate(nextScale);
      this.isTargetActive = true;
      this.degradedSinceMs = null;
      this.lostSinceMs = null;
      this.lastDetectionMs = now;
      this.setState(this.state === 'TEMPORARILY_LOST' ? 'RECOVERING' : 'TRACKING');
      return;
    }

    const clampedScale =
      this.targetScale > 0
        ? THREE.MathUtils.clamp(
            nextScale,
            this.targetScale / maxScaleRatioPerFrame,
            this.targetScale * maxScaleRatioPerFrame,
          )
        : nextScale;

    this.targetPos.copy(this.candidatePos);
    this.targetQuat.copy(this.candidateQuat);
    this.targetScale = clampedScale;
    this.isTargetActive = true;
    this.degradedSinceMs = null;
    this.lostSinceMs = null;
    this.lastDetectionMs = now;
    this.setState('TRACKING');
  }

  private stepTrackingFrame(): void {
    const now = performance.now();
    const dtSec = Math.min(Math.max((now - this.lastUpdateMs) / 1000, 1 / 120), 0.05);
    this.lastUpdateMs = now;

    if (this.degradedSinceMs !== null) {
      const lostElapsed = now - this.degradedSinceMs;
      if (lostElapsed > REDBULL_CONFIG.tracking.stability.lostGraceMs) {
        this.degradedSinceMs = null;
        this.lostSinceMs = now;
        this.isTargetActive = false;
        this.setState('TRACKING_LOST');
      }
    }

    if (this.hasPose && this.isTargetActive && this.effectRoot) {
      this.posFilter.filterInto(this.targetPos, dtSec, this.filteredPos);
      this.quatFilter.filterInto(this.targetQuat, dtSec, this.filteredQuat);
      this.filteredScale = this.scaleFilter.filter(this.targetScale, dtSec);

      // Only extrapolate short-horizon velocity when actively tracking (not during TEMPORARILY_LOST)
      const isActivelyTracking = this.state === 'TRACKING' || this.state === 'DETECTED';
      const ageSec = isActivelyTracking
        ? Math.min(
            Math.max(0, (now - this.lastDetectionMs) / 1000),
            REDBULL_CONFIG.tracking.smoothing.maxPredictionMs / 1000,
          )
        : 0;
      this.posFilter.getVelocityInto(this.scratchVelocity);
      this.renderedPos.copy(this.filteredPos).addScaledVector(this.scratchVelocity, ageSec);
      this.renderedQuat.copy(this.filteredQuat);
      this.renderedScale = this.filteredScale;

      this.effectRoot.position.copy(this.renderedPos);
      this.effectRoot.quaternion.copy(this.renderedQuat);
      this.effectRoot.scale.setScalar(this.renderedScale);
    }

    this.callbacks.onFrame(dtSec, this.isTargetActive);
  }

  public async initialize(canvas: HTMLCanvasElement): Promise<void> {
    if (this.running) return;
    this.canvasEl = canvas;
    this.setState('INITIALIZING');

    this.contextLostHandler = (e: Event) => {
      e.preventDefault();
      this.isTargetActive = false;
      this.setState('TRACKING_LOST');
    };
    this.contextRestoredHandler = () => {
      this.lastUpdateMs = performance.now();
      this.setState('SEARCHING');
    };
    canvas.addEventListener('webglcontextlost', this.contextLostHandler);
    canvas.addEventListener('webglcontextrestored', this.contextRestoredHandler);

    window.THREE = THREE;

    const [xr8, targetRes] = await Promise.all([
      XR8Promise as Promise<XR8Global>,
      fetch(REDBULL_CONFIG.tracking.targetMetadataUrl),
    ]);

    if (!targetRes.ok) {
      throw new Error(`Failed to load Red Bull image target (${targetRes.status})`);
    }
    const targetMetadata = await targetRes.json();
    this.xr8 = xr8;

    xr8.XrController.configure({
      disableWorldTracking: true,
      imageTargetData: [targetMetadata],
    });

    const applyHiDpiCanvasSize = (targetCanvas: HTMLCanvasElement) => {
      const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
      const cssW = targetCanvas.clientWidth || window.innerWidth;
      const cssH = targetCanvas.clientHeight || window.innerHeight;
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (Math.abs(targetCanvas.width - w) > 2 || Math.abs(targetCanvas.height - h) > 2) {
        targetCanvas.width = w;
        targetCanvas.height = h;
      }
    };

    const syncOrientationSize = (targetCanvas: HTMLCanvasElement, orientation: number) => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (
        ((orientation === 0 || orientation === 180) && w > h) ||
        ((orientation === 90 || orientation === -90) && h > w)
      ) {
        window.requestAnimationFrame(() => syncOrientationSize(targetCanvas, orientation));
        return;
      }
      applyHiDpiCanvasSize(targetCanvas);
    };

    applyHiDpiCanvasSize(canvas);
    const hiDpiCanvasModule = {
      name: 'redbull-hidpi-canvas',
      onAttach: ({ canvas: c, orientation }: { canvas: HTMLCanvasElement; orientation: number }) => {
        syncOrientationSize(c, orientation);
        if (this.resizeHandler) {
          window.removeEventListener('resize', this.resizeHandler);
        }
        this.resizeHandler = () => applyHiDpiCanvasSize(c);
        window.addEventListener('resize', this.resizeHandler);
      },
      onDeviceOrientationChange: ({ orientation }: { orientation: number }) => {
        syncOrientationSize(canvas, orientation);
      },
      onDetach: () => {
        if (this.resizeHandler) {
          window.removeEventListener('resize', this.resizeHandler);
          this.resizeHandler = null;
        }
      },
    };

    xr8.clearCameraPipelineModules();
    xr8.addCameraPipelineModules([
      xr8.GlTextureRenderer.pipelineModule(),
      xr8.Threejs.pipelineModule(),
      xr8.XrController.pipelineModule(),
      hiDpiCanvasModule,
      {
        name: 'redbull-image-tracking',
        onStart: () => {
          const { scene, camera, renderer } = xr8.Threejs.xrScene();
          this.threeScene = scene;
          this.threeRenderer = renderer;

          renderer.outputColorSpace = THREE.SRGBColorSpace;
          renderer.shadowMap.enabled = false;
          scene.background = null;
          camera.position.set(0, 0, 0);
          camera.quaternion.set(0, 0, 0, 1);
          xr8.XrController.updateCameraProjectionMatrix?.({
            origin: camera.position,
            facing: camera.quaternion,
          });

          this.callbacks.onSceneReady(scene, renderer, camera);
          this.setState('SEARCHING');
        },
        onUpdate: () => {
          this.stepTrackingFrame();
        },
        onCameraStatusChange: ({ status, stream }: { status: string; stream?: MediaStream }) => {
          if (status === 'hasVideo') {
            this.videoTrack = stream?.getVideoTracks()?.[0] ?? null;
            if (this.videoTrack) {
              this.applyCameraConstraints(this.videoTrack);
            }
          } else if (status === 'failed') {
            this.callbacks.onError?.(
              'Camera access failed or was denied. Ensure HTTPS is active and camera permission is granted.',
            );
          }
        },
        listeners: [
          {
            event: 'reality.imagescanning',
            process: () => this.setState('SEARCHING'),
          },
          {
            event: 'reality.imagefound',
            process: (e: { detail: XR8ImageTargetEventDetail | Record<string, unknown> }) => {
              this.recordPose(e.detail as XR8ImageTargetEventDetail, true);
            },
          },
          {
            event: 'reality.imageupdated',
            process: (e: { detail: XR8ImageTargetEventDetail | Record<string, unknown> }) => {
              this.recordPose(e.detail as XR8ImageTargetEventDetail, false);
            },
          },
          {
            event: 'reality.imagelost',
            process: () => {
              if (!this.isTargetActive) return;
              this.posFilter.getVelocityInto(this.scratchVelocity);
              const linearSpeed = this.scratchVelocity.length();
              const angularSpeed = this.quatFilter.getLastAngVel();
              const isCalm =
                linearSpeed < REDBULL_CONFIG.tracking.stability.maxMicroHoldLinearSpeed &&
                angularSpeed < REDBULL_CONFIG.tracking.stability.maxMicroHoldAngularSpeed;

              if (isCalm) {
                if (this.degradedSinceMs === null) {
                  this.degradedSinceMs = performance.now();
                }
                this.setState('TEMPORARILY_LOST');
              } else {
                this.degradedSinceMs = null;
                this.lostSinceMs = performance.now();
                this.isTargetActive = false;
                this.setState('TRACKING_LOST');
              }
            },
          },
        ],
      },
    ]);

    const isMobileDevice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    xr8.run({
      canvas,
      cameraConfig: { direction: xr8.XrConfig.camera().BACK },
      allowedDevices: xr8.XrConfig.device().ANY,
      webgl2: true,
      glContextConfig: {
        alpha: false,
        antialias: !isMobileDevice,
        powerPreference: 'high-performance',
      },
    });

    this.running = true;
  }

  public resetSessionState(): void {
    this.hasEverDetected = false;
    if (this.isTargetActive) {
      this.setState('DETECTED');
      this.callbacks.onTargetFirstDetected();
    } else {
      this.setState('SEARCHING');
    }
  }

  public getScene(): THREE.Scene | null {
    return this.threeScene;
  }

  public getRenderer(): THREE.WebGLRenderer | null {
    return this.threeRenderer;
  }

  public stop(): void {
    if (!this.running) return;
    this.running = false;
    try {
      this.xr8?.stop();
      this.xr8?.clearCameraPipelineModules();
    } catch {
      // Ignore cleanup errors if XR8 already stopped
    }
    if (this.resizeHandler) {
      window.removeEventListener('resize', this.resizeHandler);
      this.resizeHandler = null;
    }
    if (this.canvasEl) {
      if (this.contextLostHandler) {
        this.canvasEl.removeEventListener('webglcontextlost', this.contextLostHandler);
        this.contextLostHandler = null;
      }
      if (this.contextRestoredHandler) {
        this.canvasEl.removeEventListener('webglcontextrestored', this.contextRestoredHandler);
        this.contextRestoredHandler = null;
      }
      this.canvasEl = null;
    }
    this.threeScene = null;
    this.threeRenderer = null;
    this.videoTrack = null;
    this.zoomSupported = false;
    this.zoomLevel = 1;
    this.xr8 = null;
    this.effectRoot = null;
    this.hasPose = false;
    this.isTargetActive = false;
    this.hasEverDetected = false;
  }
}
