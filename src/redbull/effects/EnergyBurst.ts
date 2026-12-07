import * as THREE from 'three';
import { REDBULL_CONFIG } from '../RedBullConfig';

/**
 * EnergyBurst: Phase 02 cinematic awakening effect.
 * - Bright golden light emerging from the bottom of the can
 * - Blue and golden light streaks emerging from the center
 * - Brief white-gold flash
 */
export class EnergyBurst {
  public readonly group = new THREE.Group();

  private readonly bottomGlowMesh: THREE.Mesh;
  private readonly flashMesh: THREE.Mesh;
  private readonly streakGroup = new THREE.Group();
  private readonly streaks: { mesh: THREE.Mesh; speed: number; baseY: number }[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor() {
    this.group.name = 'EnergyBurst';
    const { radius, height } = REDBULL_CONFIG.can;
    const { gold, whiteGold, electricBlue, cyan } = REDBULL_CONFIG.palette;

    // 1. Golden rising light cone/dome at bottom of the can
    const bottomGeo = new THREE.SphereGeometry(radius * 1.35, 24, 16);
    const bottomMat = new THREE.MeshBasicMaterial({
      color: gold,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.bottomGlowMesh = new THREE.Mesh(bottomGeo, bottomMat);
    this.bottomGlowMesh.position.set(0, -height * 0.48, 0);
    this.bottomGlowMesh.scale.set(1.1, 0.45, 1.1);
    this.group.add(this.bottomGlowMesh);
    this.geometries.push(bottomGeo);
    this.materials.push(bottomMat);

    // 2. White-gold flash sphere
    const flashGeo = new THREE.SphereGeometry(radius * 1.9, 20, 16);
    const flashMat = new THREE.MeshBasicMaterial({
      color: whiteGold,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.flashMesh = new THREE.Mesh(flashGeo, flashMat);
    this.group.add(this.flashMesh);
    this.geometries.push(flashGeo);
    this.materials.push(flashMat);

    // 3. Upward blue & golden light streaks surrounding the can
    const streakGeo = new THREE.PlaneGeometry(0.022, height * 0.42);
    this.geometries.push(streakGeo);
    const streakCount = 12;

    for (let i = 0; i < streakCount; i++) {
      const isGold = i % 2 === 0;
      const mat = new THREE.MeshBasicMaterial({
        color: isGold ? gold : i % 3 === 0 ? cyan : electricBlue,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.materials.push(mat);

      const mesh = new THREE.Mesh(streakGeo, mat);
      const angle = (i / streakCount) * Math.PI * 2;
      const r = radius * (1.22 + (i % 3) * 0.14);
      mesh.position.set(Math.cos(angle) * r, -height * 0.35, Math.sin(angle) * r);
      mesh.rotation.y = -angle + Math.PI / 2;

      this.streakGroup.add(mesh);
      this.streaks.push({
        mesh,
        speed: 0.75 + (i % 4) * 0.22,
        baseY: -height * 0.42,
      });
    }
    this.group.add(this.streakGroup);
  }

  /**
   * @param progress 0..1 across Phase 02 (Energy Awakening)
   */
  public update(progress: number, masterOpacity: number, active: boolean): void {
    if (!active || masterOpacity <= 0.01) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    const { height } = REDBULL_CONFIG.can;

    // Bottom golden emergence peaks early (0.15..0.55)
    const bottomCurve = Math.sin(Math.min(1, progress / 0.75) * Math.PI);
    const bottomMat = this.bottomGlowMesh.material as THREE.MeshBasicMaterial;
    bottomMat.opacity = bottomCurve * 0.65 * masterOpacity;
    const bScale = 0.8 + progress * 0.9;
    this.bottomGlowMesh.scale.set(bScale, 0.35 + progress * 0.55, bScale);
    this.bottomGlowMesh.position.y = -height * 0.48 + progress * height * 0.25;

    // Brief white-gold flash around progress 0.48..0.68
    const flashCenter = 0.54;
    const flashDist = Math.abs(progress - flashCenter) / 0.12;
    const flashIntensity = Math.max(0, 1 - flashDist * flashDist);
    const flashMat = this.flashMesh.material as THREE.MeshBasicMaterial;
    flashMat.opacity = flashIntensity * 0.55 * masterOpacity;
    const fScale = 0.7 + (1 - flashIntensity) * 0.8;
    this.flashMesh.scale.setScalar(fScale);
    this.flashMesh.visible = flashMat.opacity > 0.01;

    // Upward light streaks
    const streakFade = Math.sin(progress * Math.PI);
    for (let i = 0; i < this.streaks.length; i++) {
      const s = this.streaks[i];
      const travel = (progress * s.speed) % 1.0;
      s.mesh.position.y = s.baseY + travel * height * 0.95;
      const mat = s.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = streakFade * Math.sin(travel * Math.PI) * 0.75 * masterOpacity;
    }
  }

  public dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
