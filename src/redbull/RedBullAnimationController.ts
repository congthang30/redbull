import { ExperiencePhase, REDBULL_CONFIG } from './RedBullConfig';
import { RedBullScene } from './RedBullScene';
import { RedBullAudioController } from './RedBullAudioController';

export interface AnimationSnapshot {
  phase: ExperiencePhase;
  scanPercent: number;
  masterOpacity: number;
}

export class RedBullAnimationController {
  private phase: ExperiencePhase = 'IDLE_WAITING';
  private phaseElapsed = 0;
  private totalElapsed = 0;
  private masterOpacity = 0;
  private impactBoost = 0;

  private readonly sceneEffects: RedBullScene;
  private readonly audio: RedBullAudioController;

  constructor(sceneEffects: RedBullScene, audio: RedBullAudioController) {
    this.sceneEffects = sceneEffects;
    this.audio = audio;

    this.sceneEffects.bullClash.onImpact(() => {
      this.impactBoost = 1.0;
      if (this.masterOpacity > 0.25) {
        this.audio.playBurstImpact();
      }
    });
  }

  public getPhase(): ExperiencePhase {
    return this.phase;
  }

  public startSequence(): void {
    if (this.phase !== 'IDLE_WAITING') return;
    this.phase = 'PHASE_01_DETECTION';
    this.phaseElapsed = 0;
    this.audio.playTargetDetected();
  }

  public reset(): void {
    this.phase = 'IDLE_WAITING';
    this.phaseElapsed = 0;
    this.totalElapsed = 0;
    this.masterOpacity = 0;
    this.sceneEffects.bullClash.reset();
    this.audio.stopIdleAmbience();
  }

  public update(dt: number, isTrackingVisible: boolean): AnimationSnapshot {
    const { timing, tracking } = REDBULL_CONFIG;

    if (isTrackingVisible) {
      this.masterOpacity = Math.min(1, this.masterOpacity + dt / tracking.recoverFadeDurationSec);
    } else {
      this.masterOpacity = Math.max(0, this.masterOpacity - dt / tracking.lostFadeDurationSec);
    }

    this.audio.setTrackingPresence(this.masterOpacity);

    if (this.masterOpacity <= 0.005) {
      this.sceneEffects.effectRoot.visible = false;
      return {
        phase: this.phase,
        scanPercent: 0,
        masterOpacity: 0,
      };
    }

    this.sceneEffects.effectRoot.visible = true;

    if (isTrackingVisible) {
      this.totalElapsed += dt;
      this.phaseElapsed += dt;
      this.impactBoost = Math.max(0, this.impactBoost - dt * 1.4);
    }

    const pulse = Math.min(1, 0.5 + 0.5 * Math.sin(this.totalElapsed * 3.0) + this.impactBoost * 0.65);
    let scanPercent = 100;
    let glowStrength = 1.0;
    let orbitOpacity = 0.85;

    if (this.phase === 'IDLE_WAITING') {
      scanPercent = 0;
      glowStrength = 0;
      orbitOpacity = 0;
    } else if (this.phase === 'PHASE_01_DETECTION') {
      const p = Math.min(1, this.phaseElapsed / timing.phase01DetectionSec);
      scanPercent = Math.round(p * 100);
      glowStrength = 0.35 + 0.65 * p;
      orbitOpacity = p * 0.7;
      if (p >= 1) {
        this.phase = 'PHASE_06_AURA';
        this.phaseElapsed = 0;
      }
    }

    const clashActive = this.phase === 'PHASE_06_AURA';
    const hidePrintedBulls = this.sceneEffects.bullClash.update(
      isTrackingVisible ? dt : 0,
      this.masterOpacity,
      clashActive,
    );

    this.sceneEffects.labelGlow.update(
      this.totalElapsed,
      this.masterOpacity,
      glowStrength,
      pulse,
      1.0 - hidePrintedBulls,
    );

    this.sceneEffects.energyAura.update(this.totalElapsed, this.masterOpacity, {
      auraOpacity: 0,
      scanOpacity: 0,
      scanProgress: 1,
      pulse,
      groundOpacity: orbitOpacity * (0.75 + this.impactBoost * 0.45),
    });

    return {
      phase: this.phase,
      scanPercent,
      masterOpacity: this.masterOpacity,
    };
  }
}
