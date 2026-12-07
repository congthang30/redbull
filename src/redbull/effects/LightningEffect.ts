import * as THREE from 'three';
import { QualityProfile, REDBULL_CONFIG } from '../RedBullConfig';
import { createLightningMaterial } from '../shaders/lightning';

interface BoltSlot {
  line: THREE.Line;
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  material: THREE.ShaderMaterial;
  life: number;
  maxLife: number;
  active: boolean;
}

/**
 * LightningSystem: procedural intermittent electrical discharges & arcs
 * surrounding the Red Bull can in the target's local coordinate system.
 */
export class LightningSystem {
  public readonly group = new THREE.Group();
  private readonly maxBolts = 6;
  private readonly maxSegments = 14;
  private activeBoltLimit: number;
  private activeSegmentCount: number;
  private readonly bolts: BoltSlot[] = [];
  private nextStrikeTimer = 0.25;
  private onStrikeCallback: (() => void) | null = null;

  constructor(profile: QualityProfile) {
    this.group.name = 'LightningSystem';
    this.activeBoltLimit = Math.min(profile.lightningBolts, this.maxBolts);
    this.activeSegmentCount = Math.min(profile.lightningSegments, this.maxSegments);

    const { whiteGold, cyan } = REDBULL_CONFIG.palette;

    for (let i = 0; i < this.maxBolts; i++) {
      const vertexCount = this.maxSegments + 1;
      const positions = new Float32Array(vertexCount * 3);
      const uvs = new Float32Array(vertexCount * 2);
      for (let s = 0; s < vertexCount; s++) {
        uvs[s * 2] = s / this.maxSegments;
        uvs[s * 2 + 1] = 0.5;
      }

      const geometry = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(positions, 3);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('position', posAttr);
      geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

      const material = createLightningMaterial(whiteGold, cyan);
      const line = new THREE.Line(geometry, material);
      line.visible = false;
      line.frustumCulled = false;

      this.group.add(line);
      this.bolts.push({
        line,
        geometry,
        positions,
        material,
        life: 0,
        maxLife: 0.16,
        active: false,
      });
    }
  }

  public onStrike(cb: () => void): void {
    this.onStrikeCallback = cb;
  }

  public setQuality(profile: QualityProfile): void {
    this.activeBoltLimit = Math.min(profile.lightningBolts, this.maxBolts);
    this.activeSegmentCount = Math.min(profile.lightningSegments, this.maxSegments);
  }

  public triggerBurst(count = 3): void {
    let spawned = 0;
    for (let i = 0; i < this.activeBoltLimit && spawned < count; i++) {
      if (!this.bolts[i].active) {
        this.spawnBolt(this.bolts[i]);
        spawned++;
      }
    }
    if (spawned > 0) {
      this.onStrikeCallback?.();
    }
  }

  private spawnBolt(slot: BoltSlot): void {
    const { radius, height } = REDBULL_CONFIG.can;
    const segs = this.activeSegmentCount;

    const startAngle = Math.random() * Math.PI * 2;
    const endAngle = startAngle + (Math.random() - 0.5) * 1.8;
    const r1 = radius * (1.08 + Math.random() * 0.25);
    const r2 = radius * (1.22 + Math.random() * 0.45);
    const y1 = (Math.random() - 0.5) * height * 0.85;
    const y2 = y1 + (Math.random() - 0.5) * height * 0.6;

    const sx = Math.cos(startAngle) * r1;
    const sz = Math.sin(startAngle) * r1;
    const ex = Math.cos(endAngle) * r2;
    const ez = Math.sin(endAngle) * r2;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const envelope = Math.sin(t * Math.PI);
      const jitter = 0.055 * envelope;

      slot.positions[s * 3] = sx + (ex - sx) * t + (Math.random() - 0.5) * jitter;
      slot.positions[s * 3 + 1] = y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter;
      slot.positions[s * 3 + 2] = sz + (ez - sz) * t + (Math.random() - 0.5) * jitter;
    }

    slot.geometry.setDrawRange(0, segs + 1);
    (slot.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    slot.maxLife = 0.1 + Math.random() * 0.14;
    slot.life = slot.maxLife;
    slot.active = true;
    slot.line.visible = true;
  }

  public reset(): void {
    for (const b of this.bolts) {
      b.active = false;
      b.line.visible = false;
    }
    this.nextStrikeTimer = 0.2;
  }

  public update(
    dt: number,
    elapsed: number,
    masterOpacity: number,
    activityLevel: number,
    intervalRange: [number, number] = [0.25, 0.85],
  ): void {
    if (masterOpacity * activityLevel <= 0.01) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    this.nextStrikeTimer -= dt;
    if (this.nextStrikeTimer <= 0) {
      const [minInt, maxInt] = intervalRange;
      this.nextStrikeTimer = minInt + Math.random() * (maxInt - minInt);
      const strikeCount = Math.random() < 0.35 ? 2 : 1;
      let spawned = 0;
      for (let i = 0; i < this.activeBoltLimit && spawned < strikeCount; i++) {
        if (!this.bolts[i].active) {
          this.spawnBolt(this.bolts[i]);
          spawned++;
        }
      }
      if (spawned > 0) {
        this.onStrikeCallback?.();
      }
    }

    for (let i = 0; i < this.maxBolts; i++) {
      const b = this.bolts[i];
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.active = false;
        b.line.visible = false;
        continue;
      }
      const frac = b.life / b.maxLife;
      b.material.uniforms.uTime.value = elapsed;
      b.material.uniforms.uOpacity.value = frac * masterOpacity * activityLevel;
    }
  }

  public dispose(): void {
    this.bolts.forEach((b) => {
      b.geometry.dispose();
      b.material.dispose();
    });
  }
}
