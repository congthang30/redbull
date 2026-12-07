import { ExperiencePhase, QualityTier, TrackingState } from './RedBullConfig';
import { RedBullTrackingAdapter } from './RedBullTrackingAdapter';
import { RedBullScene } from './RedBullScene';
import { RedBullAnimationController } from './RedBullAnimationController';
import { RedBullAudioController } from './RedBullAudioController';
import { PerformanceManager } from './utils/performanceManager';
import type { DevPerfMonitor } from './utils/DevPerfMonitor';

export interface ExperienceUIHandlers {
  onTrackingStateChange: (state: TrackingState) => void;
  onPhaseChange: (phase: ExperiencePhase, scanPercent: number) => void;
  onQualityChange: (tier: QualityTier) => void;
  onZoomAvailability?: (supported: boolean, maxZoom: number) => void;
  onError: (message: string) => void;
}

/**
 * Top-level coordinator for the Red Bull Energy Awakening WebAR experience.
 * Driven by 8th Wall's single camera pipeline render loop.
 */
export class RedBullExperience {
  private readonly canvas: HTMLCanvasElement;
  private readonly ui: ExperienceUIHandlers;

  private readonly tracking: RedBullTrackingAdapter;
  private readonly audio: RedBullAudioController;
  private readonly perf: PerformanceManager;

  private sceneEffects: RedBullScene | null = null;
  private animator: RedBullAnimationController | null = null;

  private isRunning = false;
  private isPaused = false;
  private lastReportedPhase: ExperiencePhase = 'IDLE_WAITING';
  private lastReportedScan = -1;

  private unsubscribePerf: (() => void) | null = null;
  private devMonitor: DevPerfMonitor | null = null;

  constructor(canvas: HTMLCanvasElement, ui: ExperienceUIHandlers) {
    this.canvas = canvas;
    this.ui = ui;

    this.audio = new RedBullAudioController();
    this.perf = new PerformanceManager();
    this.tracking = new RedBullTrackingAdapter({
      onStateChange: (state) => this.ui.onTrackingStateChange(state),
      onTargetFirstDetected: () => {
        this.sceneEffects?.calibrateForTarget(0);
        this.animator?.startSequence();
      },
      onSceneReady: (scene, renderer, camera) => {
        const profile = this.perf.getProfile();
        this.sceneEffects = new RedBullScene(scene, profile);
        this.sceneEffects.calibrateForTarget(0);
        this.sceneEffects.precompileShaders(scene, renderer, camera);
        this.tracking.setEffectRoot(this.sceneEffects.effectRoot);
        this.animator = new RedBullAnimationController(this.sceneEffects, this.audio);

        this.unsubscribePerf = this.perf.onTierChange((nextProfile) => {
          this.tracking.setMaxDpr(nextProfile.maxPixelRatio);
          this.sceneEffects?.applyQuality(nextProfile);
          this.ui.onQualityChange(nextProfile.tier);
        });
        this.ui.onQualityChange(profile.tier);

        if (import.meta.env.DEV) {
          void import('./utils/DevPerfMonitor').then(({ DevPerfMonitor }) => {
            if (this.isRunning && !this.devMonitor) {
              this.devMonitor = new DevPerfMonitor();
            }
          });
        }
      },
      onFrame: (dtSec, isTrackingVisible) => {
        this.handleFrame(dtSec, isTrackingVisible);
      },
      onZoomAvailability: (supported, maxZoom) => {
        this.ui.onZoomAvailability?.(supported, maxZoom);
      },
      onError: (msg) => {
        this.ui.onError(msg);
      },
    });
  }

  public async start(): Promise<void> {
    if (this.isRunning) return;

    this.audio.unlock();
    this.perf.reset();
    this.tracking.setMaxDpr(this.perf.getProfile().maxPixelRatio);

    try {
      await this.tracking.initialize(this.canvas);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Camera permission is required to start the Red Bull AR experience.';
      this.ui.onError(msg);
      return;
    }

    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.isRunning = true;
    this.isPaused = false;
  }

  private handleFrame(dtSec: number, isTrackingVisible: boolean): void {
    if (!this.isRunning || this.isPaused || !this.sceneEffects || !this.animator) return;

    this.perf.recordFrame(dtSec, performance.now() / 1000);

    const snap = this.animator.update(dtSec, isTrackingVisible);
    if (snap.phase !== this.lastReportedPhase || snap.scanPercent !== this.lastReportedScan) {
      this.lastReportedPhase = snap.phase;
      this.lastReportedScan = snap.scanPercent;
      this.ui.onPhaseChange(snap.phase, snap.scanPercent);
    }

    if (import.meta.env.DEV && this.devMonitor) {
      this.devMonitor.update({
        dtSec,
        state: this.tracking.getState(),
        lastDetectionMs: this.tracking.getLastDetectionMs(),
        poseIntervalMs: this.tracking.getPoseUpdateIntervalMs(),
        renderer: this.tracking.getRenderer(),
        tier: this.perf.getTier(),
      });
    }
  }

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.isPaused = true;
      this.audio.setTrackingPresence(0);
    } else {
      this.isPaused = false;
    }
  };

  public toggleMute(): boolean {
    return this.audio.toggleMute();
  }

  public async toggleZoom(): Promise<number> {
    const next = this.tracking.getZoom() > 1.2 ? 1.0 : 2.0;
    return this.tracking.setZoom(next);
  }

  public isMuted(): boolean {
    return this.audio.isMuted();
  }

  public restartAnimation(): void {
    if (!this.isRunning || !this.animator) return;
    this.animator.reset();
    this.lastReportedPhase = 'IDLE_WAITING';
    this.lastReportedScan = -1;
    this.tracking.resetSessionState();
  }

  public dispose(): void {
    if (!this.isRunning) return;
    this.isRunning = false;

    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.unsubscribePerf?.();
    this.unsubscribePerf = null;

    const scene = this.tracking.getScene();
    if (scene) {
      this.sceneEffects?.dispose(scene);
    }

    this.animator?.reset();
    this.sceneEffects = null;
    this.animator = null;

    this.tracking.stop();
    this.audio.dispose();
    this.devMonitor?.dispose();
    this.devMonitor = null;
  }
}
