import * as THREE from 'three';
import { XR8Promise } from '@8thwall/engine';
import type { XR8Global, XR8ImageTargetEventDetail } from '../types/eighthwall';
import { AdaptiveQuatFilter, OneEuroScalar, OneEuroVec3 } from '../redbull/utils/PoseFilter';
import { CylinderCoordinateModel } from './CylinderCoordinateModel';
import { CylinderDebugView } from './CylinderDebugView';

export type CylinderTrackingState =
  | 'INITIALIZING'
  | 'SEARCHING'
  | 'FOUND'
  | 'TRACKING'
  | 'TEMPORARILY_LOST'
  | 'RECOVERING'
  | 'TRACKING_LOST'
  | 'ERROR';

export interface CylinderDebugTelemetry {
  state: CylinderTrackingState;
  // Native data directly from 8th Wall XR8 events / timestamps
  nativeTargetName: string;
  nativeTargetType: string;
  nativeScale: number;
  position: { x: number; y: number; z: number };
  rotationDeg: { x: number; y: number; z: number };
  poseAgeMs: number;
  poseIntervalMs: number;
  lostCount: number;
  reacquireCount: number;
  // Estimated client-side diagnostics
  estimatedFps: number;
  estimatedFrameMs: number;
}

const TARGET_URL = '/targets/ar-redbull/redbull-250ml-cylinder.json';

export class ArRedbullTracker {
  private xr8: XR8Global | null = null;
  private threeScene: THREE.Scene | null = null;
  private canvasEl: HTMLCanvasElement | null = null;
  private resizeHandler: (() => void) | null = null;
  private contextLostHandler: ((e: Event) => void) | null = null;
  private contextRestoredHandler: (() => void) | null = null;

  private readonly model = new CylinderCoordinateModel();
  private debugView: CylinderDebugView | null = null;

  private state: CylinderTrackingState = 'INITIALIZING';
  private running = false;
  private hasPose = false;
  private isTargetVisible = false;

  // Pre-allocated scratch math objects (zero per-frame allocations)
  private readonly candidatePos = new THREE.Vector3();
  private readonly candidateQuat = new THREE.Quaternion();
  private readonly targetPos = new THREE.Vector3();
  private readonly targetQuat = new THREE.Quaternion();
  private readonly filteredPos = new THREE.Vector3();
  private readonly filteredQuat = new THREE.Quaternion();
  private readonly scratchEuler = new THREE.Euler();

  private readonly posFilter = new OneEuroVec3(6.0, 45.0, 6.0);
  private readonly quatFilter = new AdaptiveQuatFilter(6.5, 25.0, 6.0);
  private readonly scaleFilter = new OneEuroScalar(4.5, 15.0);

  private targetScale = 1;
  private filteredScale = 1;

  private lastUpdateMs = performance.now();
  private lastDetectionMs = 0;
  private degradedSinceMs: number | null = null;
  private lostSinceMs: number | null = null;

  private nativeTargetName = '-';
  private nativeTargetType = 'CYLINDER';
  private poseIntervalMs = 0;
  private lostCount = 0;
  private reacquireCount = 0;

  private accumDt = 0;
  private frameCounter = 0;
  private estimatedFps = 0;
  private estimatedFrameMs = 0;
  private lastTelemetryEmitMs = 0;

  private readonly onTelemetry: (t: CylinderDebugTelemetry) => void;
  private readonly onError: (msg: string) => void;

  constructor(
    onTelemetry: (t: CylinderDebugTelemetry) => void,
    onError: (msg: string) => void,
  ) {
    this.onTelemetry = onTelemetry;
    this.onError = onError;
  }

  private setState(next: CylinderTrackingState): void {
    if (this.state === next) return;
    this.state = next;
    this.emitTelemetry(true);
  }

  private isValidPose(detail: XR8ImageTargetEventDetail, nextScale: number): boolean {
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
      !Number.isFinite(nextScale) ||
      nextScale < 0.01 ||
      nextScale > 200
    ) {
      return false;
    }
    return r.x * r.x + r.y * r.y + r.z * r.z + r.w * r.w > 1e-6;
  }

  private snapFilters(scale: number): void {
    this.targetPos.copy(this.candidatePos);
    this.targetQuat.copy(this.candidateQuat);
    this.targetScale = scale;

    this.filteredPos.copy(this.candidatePos);
    this.filteredQuat.copy(this.candidateQuat);
    this.filteredScale = scale;

    this.posFilter.reset(this.candidatePos);
    this.quatFilter.reset(this.candidateQuat);
    this.scaleFilter.reset(scale);

    if (this.debugView) {
      this.debugView.root.position.copy(this.filteredPos);
      this.debugView.root.quaternion.copy(this.filteredQuat);
      this.debugView.root.scale.setScalar(this.filteredScale);
    }
  }

  private handlePoseEvent(detail: XR8ImageTargetEventDetail, isFound: boolean): void {
    const now = performance.now();
    if (!isFound && now <= this.lastDetectionMs) return;

    const nextScale = detail.scale > 0 ? detail.scale : 1;
    if (!this.isValidPose(detail, nextScale)) return;

    this.nativeTargetName = detail.name || 'redbull-250ml-cylinder';
    this.nativeTargetType = detail.type || 'CYLINDER';

    this.candidatePos.set(detail.position.x, detail.position.y, detail.position.z);
    this.candidateQuat.set(detail.rotation.x, detail.rotation.y, detail.rotation.z, detail.rotation.w).normalize();

    if (this.lastDetectionMs > 0) {
      const interval = now - this.lastDetectionMs;
      this.poseIntervalMs = this.poseIntervalMs === 0 ? interval : this.poseIntervalMs * 0.75 + interval * 0.25;
    }

    const wasLostLong =
      (this.lostSinceMs !== null && now - this.lostSinceMs > 220) ||
      (this.lastDetectionMs > 0 && now - this.lastDetectionMs > 220);

    if (!this.hasPose || wasLostLong) {
      if (this.hasPose) this.reacquireCount += 1;
      this.snapFilters(nextScale);
      this.hasPose = true;
      this.isTargetVisible = true;
      this.degradedSinceMs = null;
      this.lostSinceMs = null;
      this.lastDetectionMs = now;
      this.setState(isFound ? 'FOUND' : 'RECOVERING');
      return;
    }

    if (
      isFound ||
      this.state === 'TEMPORARILY_LOST' ||
      this.state === 'TRACKING_LOST' ||
      this.state === 'RECOVERING'
    ) {
      this.reacquireCount += 1;
      this.snapFilters(nextScale);
      this.isTargetVisible = true;
      this.degradedSinceMs = null;
      this.lostSinceMs = null;
      this.lastDetectionMs = now;
      this.setState('RECOVERING');
      return;
    }

    this.targetPos.copy(this.candidatePos);
    this.targetQuat.copy(this.candidateQuat);
    this.targetScale = THREE.MathUtils.clamp(nextScale, this.targetScale / 1.8, this.targetScale * 1.8);
    this.isTargetVisible = true;
    this.degradedSinceMs = null;
    this.lostSinceMs = null;
    this.lastDetectionMs = now;
    this.setState('TRACKING');
  }

  private stepFrame(): void {
    const now = performance.now();
    const dt = Math.min(Math.max((now - this.lastUpdateMs) / 1000, 1 / 120), 0.05);
    this.lastUpdateMs = now;

    this.accumDt += dt;
    this.frameCounter += 1;
    if (this.accumDt >= 0.5) {
      this.estimatedFps = Math.round(this.frameCounter / this.accumDt);
      this.estimatedFrameMs = Number(((this.accumDt / this.frameCounter) * 1000).toFixed(1));
      this.accumDt = 0;
      this.frameCounter = 0;
    }

    if (this.state === 'TEMPORARILY_LOST' && this.degradedSinceMs !== null) {
      if (now - this.degradedSinceMs > 180) {
        this.degradedSinceMs = null;
        this.lostSinceMs = now;
        this.isTargetVisible = false;
        this.setState('TRACKING_LOST');
      }
    }

    if (this.debugView) {
      this.debugView.root.visible = this.hasPose && (this.isTargetVisible || this.state === 'TEMPORARILY_LOST');
      if (this.hasPose && this.isTargetVisible) {
        this.posFilter.filterInto(this.targetPos, dt, this.filteredPos);
        this.quatFilter.filterInto(this.targetQuat, dt, this.filteredQuat);
        this.filteredScale = this.scaleFilter.filter(this.targetScale, dt);

        this.debugView.root.position.copy(this.filteredPos);
        this.debugView.root.quaternion.copy(this.filteredQuat);
        this.debugView.root.scale.setScalar(this.filteredScale);
      }
    }

    if (now - this.lastTelemetryEmitMs >= 100) {
      this.lastTelemetryEmitMs = now;
      this.emitTelemetry(false);
    }
  }

  private emitTelemetry(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastTelemetryEmitMs < 90) return;

    this.scratchEuler.setFromQuaternion(this.filteredQuat, 'YXZ');
    const radToDeg = 180 / Math.PI;

    this.onTelemetry({
      state: this.state,
      nativeTargetName: this.nativeTargetName,
      nativeTargetType: this.nativeTargetType,
      nativeScale: Number(this.filteredScale.toFixed(3)),
      position: {
        x: Number(this.filteredPos.x.toFixed(3)),
        y: Number(this.filteredPos.y.toFixed(3)),
        z: Number(this.filteredPos.z.toFixed(3)),
      },
      rotationDeg: {
        x: Math.round(this.scratchEuler.x * radToDeg),
        y: Math.round(this.scratchEuler.y * radToDeg),
        z: Math.round(this.scratchEuler.z * radToDeg),
      },
      poseAgeMs: this.lastDetectionMs > 0 ? Math.round(now - this.lastDetectionMs) : -1,
      poseIntervalMs: Math.round(this.poseIntervalMs),
      lostCount: this.lostCount,
      reacquireCount: this.reacquireCount,
      estimatedFps: this.estimatedFps,
      estimatedFrameMs: this.estimatedFrameMs,
    });
  }

  public async start(canvas: HTMLCanvasElement): Promise<void> {
    if (this.running) return;
    this.canvasEl = canvas;
    this.setState('INITIALIZING');

    this.contextLostHandler = (e: Event) => {
      e.preventDefault();
      this.isTargetVisible = false;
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
      fetch(TARGET_URL),
    ]);
    if (!targetRes.ok) {
      throw new Error(`Failed to load cylinder target metadata (${targetRes.status})`);
    }
    const targetMetadata = await targetRes.json();
    this.xr8 = xr8;

    xr8.XrController.configure({
      disableWorldTracking: true,
      imageTargetData: [targetMetadata],
    });

    const applyHiDpiCanvasSize = (targetCanvas: HTMLCanvasElement) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.0);
      const cssW = targetCanvas.clientWidth || window.innerWidth;
      const cssH = targetCanvas.clientHeight || window.innerHeight;
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (Math.abs(targetCanvas.width - w) > 2 || Math.abs(targetCanvas.height - h) > 2) {
        targetCanvas.width = w;
        targetCanvas.height = h;
      }
    };

    applyHiDpiCanvasSize(canvas);
    const hiDpiModule = {
      name: 'ar-redbull-hidpi',
      onAttach: ({ canvas: c }: { canvas: HTMLCanvasElement }) => {
        applyHiDpiCanvasSize(c);
        this.resizeHandler = () => applyHiDpiCanvasSize(c);
        window.addEventListener('resize', this.resizeHandler);
      },
      onDeviceOrientationChange: () => {
        applyHiDpiCanvasSize(canvas);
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
      hiDpiModule,
      {
        name: 'ar-redbull-cylinder-debug',
        onStart: () => {
          const { scene, camera, renderer } = xr8.Threejs.xrScene();
          this.threeScene = scene;
          renderer.outputColorSpace = THREE.SRGBColorSpace;
          renderer.shadowMap.enabled = false;
          scene.background = null;
          camera.position.set(0, 0, 0);
          camera.quaternion.set(0, 0, 0, 1);
          xr8.XrController.updateCameraProjectionMatrix?.({
            origin: camera.position,
            facing: camera.quaternion,
          });

          this.debugView = new CylinderDebugView(this.model);
          scene.add(this.debugView.root);
          this.setState('SEARCHING');
        },
        onUpdate: () => {
          this.stepFrame();
        },
        onCameraStatusChange: ({ status }: { status: string }) => {
          if (status === 'failed') {
            this.setState('ERROR');
            this.onError('Camera access denied or unavailable. Ensure HTTPS is active.');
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
              this.handlePoseEvent(e.detail as XR8ImageTargetEventDetail, true);
            },
          },
          {
            event: 'reality.imageupdated',
            process: (e: { detail: XR8ImageTargetEventDetail | Record<string, unknown> }) => {
              this.handlePoseEvent(e.detail as XR8ImageTargetEventDetail, false);
            },
          },
          {
            event: 'reality.imagelost',
            process: () => {
              if (!this.isTargetVisible && this.state !== 'TRACKING' && this.state !== 'FOUND') return;
              this.lostCount += 1;
              if (this.degradedSinceMs === null) {
                this.degradedSinceMs = performance.now();
              }
              this.setState('TEMPORARILY_LOST');
            },
          },
        ],
      },
    ]);

    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    xr8.run({
      canvas,
      cameraConfig: { direction: xr8.XrConfig.camera().BACK },
      allowedDevices: xr8.XrConfig.device().ANY,
      webgl2: true,
      glContextConfig: {
        alpha: false,
        antialias: !isMobile,
        powerPreference: 'high-performance',
      },
    });

    this.running = true;
  }

  public stop(): void {
    if (!this.running) return;
    this.running = false;
    try {
      this.xr8?.stop();
      this.xr8?.clearCameraPipelineModules();
    } catch {
      // Ignore cleanup errors
    }
    if (this.threeScene && this.debugView) {
      this.threeScene.remove(this.debugView.root);
      this.debugView.dispose();
    }
    this.debugView = null;
    if (this.resizeHandler) {
      window.removeEventListener('resize', this.resizeHandler);
      this.resizeHandler = null;
    }
    if (this.canvasEl) {
      if (this.contextLostHandler) {
        this.canvasEl.removeEventListener('webglcontextlost', this.contextLostHandler);
      }
      if (this.contextRestoredHandler) {
        this.canvasEl.removeEventListener('webglcontextrestored', this.contextRestoredHandler);
      }
      this.canvasEl = null;
    }
    this.xr8 = null;
    this.threeScene = null;
  }
}
