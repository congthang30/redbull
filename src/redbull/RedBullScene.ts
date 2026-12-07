import * as THREE from 'three';
import { QualityProfile } from './RedBullConfig';
import { LabelGlowEffect } from './effects/LabelGlow';
import { BullClashEffect } from './effects/BullClashEffect';
import { EnergyAura } from './effects/EnergyAura';

/**
 * Owns the dedicated RedBullAREffect 3D hierarchy anchored to the tracked Red Bull can:
 * - LabelGlowEffect: curved glowing typography & 2 bulls hugging the can
 * - BullClashEffect: 2 bulls leaping off, head-butting with starburst, dual shockwaves, arcs & embers
 * - GroundEnergyEffect: ground energy portal beneath the can
 */
export class RedBullScene {
  public readonly effectRoot = new THREE.Group();
  public readonly orbitSpace = new THREE.Group();

  public readonly labelGlow: LabelGlowEffect;
  public readonly bullClash: BullClashEffect;
  public readonly energyAura: EnergyAura;

  private readonly occluderGeo: THREE.CylinderGeometry;
  private readonly occluderMat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, profile: QualityProfile) {
    this.effectRoot.name = 'RedBullAREffect';
    this.effectRoot.visible = false;

    this.labelGlow = new LabelGlowEffect();
    this.bullClash = new BullClashEffect();
    this.effectRoot.add(this.labelGlow.group, this.bullClash.group);

    // Align 3D orbital rings & ground portal to the physical cylinder center (radius 0.503 at z = -0.503)
    // Base EnergyOrbit/EnergyAura were built for can.radius = 0.2804, so scale = 0.503 / 0.2804 = 1.794
    this.orbitSpace.name = 'CanOrbitSpace';
    this.orbitSpace.position.set(0, 0.02, -0.503);
    this.orbitSpace.scale.setScalar(1.794);

    // Depth-only cylinder occluder so the back half of orbital rings passes behind the physical can
    this.occluderGeo = new THREE.CylinderGeometry(0.268, 0.268, 1.15, 24);
    this.occluderMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
    });
    const occluderMesh = new THREE.Mesh(this.occluderGeo, this.occluderMat);
    occluderMesh.renderOrder = -1;
    this.orbitSpace.add(occluderMesh);

    this.energyAura = new EnergyAura();
    this.energyAura.setGroundEnabled(profile.enableGroundEffect);

    // Add ground energy portal beneath the can (orbital rings removed)
    this.orbitSpace.add(this.energyAura.groundGroup);
    this.effectRoot.add(this.orbitSpace);

    scene.add(this.effectRoot);
  }

  public applyQuality(profile: QualityProfile): void {
    this.energyAura.setGroundEnabled(profile.enableGroundEffect);
  }

  public calibrateForTarget(_targetIndex: number): void {
    // Already calibrated to the 3:4 PLANAR target (radius 0.503 at z = -0.503)
  }

  public precompileShaders(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
  ): void {
    const prevVisible = this.effectRoot.visible;
    this.effectRoot.visible = true;
    renderer.compile(scene, camera);
    this.effectRoot.visible = prevVisible;
  }

  public dispose(scene: THREE.Scene): void {
    this.labelGlow.dispose();
    this.bullClash.dispose();
    this.energyAura.dispose();
    this.occluderGeo.dispose();
    this.occluderMat.dispose();
    scene.remove(this.effectRoot);
  }
}
