import * as THREE from 'three';
import { REDBULL_CONFIG } from '../RedBullConfig';
import { createShockwaveMaterial } from '../shaders/shockwave';

interface ShockwaveInstance {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  active: boolean;
  progress: number;
  duration: number;
  maxScale: number;
}

/**
 * ShockwaveSystem: manages expanding circular energy shockwaves
 * for Phase 02 awakening, Phase 05 bull appearance, and gentle idle pulses.
 */
export class ShockwaveSystem {
  public readonly group = new THREE.Group();
  private readonly waves: ShockwaveInstance[] = [];
  private readonly geometry: THREE.PlaneGeometry;

  constructor() {
    this.group.name = 'ShockwaveSystem';
    const { radius } = REDBULL_CONFIG.can;
    const { gold, electricBlue } = REDBULL_CONFIG.palette;

    this.geometry = new THREE.PlaneGeometry(radius * 2.2, radius * 2.2);

    // Pool of 3 reusable shockwave planes
    for (let i = 0; i < 3; i++) {
      const material = createShockwaveMaterial(gold, electricBlue);
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.group.add(mesh);

      this.waves.push({
        mesh,
        material,
        active: false,
        progress: 0,
        duration: 1.2,
        maxScale: 2.2,
      });
    }
  }

  public trigger(options?: { yOffset?: number; maxScale?: number; duration?: number; tilted?: boolean }): void {
    const slot = this.waves.find((w) => !w.active) ?? this.waves[0];
    slot.active = true;
    slot.progress = 0;
    slot.duration = options?.duration ?? 1.25;
    slot.maxScale = options?.maxScale ?? 2.4;
    slot.mesh.position.set(0, options?.yOffset ?? -REDBULL_CONFIG.can.height * 0.42, 0);
    slot.mesh.rotation.set(options?.tilted ? -Math.PI / 3 : -Math.PI / 2, 0, 0);
    slot.mesh.scale.setScalar(0.5);
    slot.mesh.visible = true;
  }

  public reset(): void {
    for (const w of this.waves) {
      w.active = false;
      w.mesh.visible = false;
    }
  }

  public update(dt: number, elapsed: number, masterOpacity: number): void {
    let anyActive = false;
    for (const w of this.waves) {
      if (!w.active) continue;
      w.progress += dt / w.duration;
      if (w.progress >= 1.0) {
        w.active = false;
        w.mesh.visible = false;
        continue;
      }
      anyActive = true;
      const s = 0.55 + w.progress * (w.maxScale - 0.55);
      w.mesh.scale.setScalar(s);
      w.material.uniforms.uTime.value = elapsed;
      w.material.uniforms.uProgress.value = w.progress;
      w.material.uniforms.uOpacity.value = masterOpacity;
    }
    this.group.visible = anyActive && masterOpacity > 0.01;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.waves.forEach((w) => w.material.dispose());
  }
}
