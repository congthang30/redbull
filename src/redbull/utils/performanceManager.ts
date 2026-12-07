import { QUALITY_PROFILES, QualityProfile, QualityTier } from '../RedBullConfig';

/**
 * Evaluates device capability and dynamically adapts visual quality
 * to maintain 30-60 FPS on mobile browsers without hurting tracking.
 */
export class PerformanceManager {
  private currentTier: QualityTier;
  private frameTimes: number[] = [];
  private readonly sampleWindow = 45;
  private lastEvaluationTime = 0;
  private readonly listeners = new Set<(profile: QualityProfile) => void>();

  constructor(initialTier?: QualityTier) {
    this.currentTier = initialTier ?? this.detectInitialTier();
  }

  private detectInitialTier(): QualityTier {
    const cores = navigator.hardwareConcurrency ?? 4;
    const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    if (cores <= 2 || deviceMemory <= 2) {
      return 'low';
    }
    if (isMobile && (cores <= 4 || deviceMemory <= 4)) {
      return 'medium';
    }
    return 'high';
  }

  public getProfile(): QualityProfile {
    return QUALITY_PROFILES[this.currentTier];
  }

  public getTier(): QualityTier {
    return this.currentTier;
  }

  public onTierChange(cb: (profile: QualityProfile) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public recordFrame(dtSeconds: number, nowSeconds: number): void {
    if (dtSeconds <= 0 || dtSeconds > 0.5) return;
    this.frameTimes.push(dtSeconds);
    if (this.frameTimes.length > this.sampleWindow) {
      this.frameTimes.shift();
    }

    // Re-evaluate every 3 seconds once enough samples are collected
    if (this.frameTimes.length >= this.sampleWindow && nowSeconds - this.lastEvaluationTime > 3.0) {
      this.lastEvaluationTime = nowSeconds;
      const avgDt = this.frameTimes.reduce((sum, v) => sum + v, 0) / this.frameTimes.length;
      const avgFps = 1 / avgDt;

      if (avgFps < 26 && this.currentTier !== 'low') {
        this.setTier(this.currentTier === 'high' ? 'medium' : 'low');
      } else if (avgFps > 54 && this.currentTier === 'low') {
        this.setTier('medium');
      }
    }
  }

  public setTier(tier: QualityTier): void {
    if (this.currentTier === tier) return;
    this.currentTier = tier;
    this.frameTimes.length = 0;
    const profile = QUALITY_PROFILES[tier];
    this.listeners.forEach((cb) => cb(profile));
  }

  public reset(): void {
    this.frameTimes.length = 0;
    this.lastEvaluationTime = 0;
  }
}
