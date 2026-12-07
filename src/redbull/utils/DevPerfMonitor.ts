import * as THREE from 'three';
import { QualityTier, TrackingState } from '../RedBullConfig';

/**
 * Development-only performance monitor overlay.
 * Tree-shaken out of production builds via `import.meta.env.DEV`.
 */
export class DevPerfMonitor {
  private readonly el: HTMLDivElement;
  private lastRenderMs = 0;
  private accumDt = 0;
  private frames = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.style.cssText =
      'position:fixed;left:10px;bottom:10px;z-index:50;padding:8px 10px;' +
      'border-radius:8px;background:rgba(4,10,28,0.82);color:#9ef7ff;' +
      'font:11px/1.35 monospace;pointer-events:none;border:1px solid rgba(0,229,255,0.3);';
    document.body.appendChild(this.el);
  }

  public update(params: {
    dtSec: number;
    state: TrackingState;
    lastDetectionMs: number;
    poseIntervalMs: number;
    renderer: THREE.WebGLRenderer | null;
    tier: QualityTier;
  }): void {
    this.accumDt += params.dtSec;
    this.frames += 1;

    const now = performance.now();
    if (now - this.lastRenderMs < 500) return;
    this.lastRenderMs = now;

    const fps = this.accumDt > 0 ? Math.round(this.frames / this.accumDt) : 0;
    const frameMs = this.frames > 0 ? ((this.accumDt / this.frames) * 1000).toFixed(1) : '0.0';
    this.accumDt = 0;
    this.frames = 0;

    const ageMs = params.lastDetectionMs > 0 ? Math.round(now - params.lastDetectionMs) : -1;
    const poseInt = Math.round(params.poseIntervalMs);
    const info = params.renderer?.info;

    this.el.textContent =
      `FPS: ${fps} (${frameMs}ms) | ${params.tier.toUpperCase()}\n` +
      `State: ${params.state} | PoseAge: ${ageMs}ms | PoseInt: ${poseInt}ms\n` +
      `Calls: ${info?.render.calls ?? 0} | Tris: ${info?.render.triangles ?? 0} | ` +
      `Geo: ${info?.memory.geometries ?? 0} | Tex: ${info?.memory.textures ?? 0}`;
    this.el.style.whiteSpace = 'pre';
  }

  public dispose(): void {
    this.el.remove();
  }
}
