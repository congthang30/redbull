import * as THREE from 'three';
import { QualityProfile, REDBULL_CONFIG } from '../RedBullConfig';
import { createEnergyDissolveMaterial } from '../shaders/energyDissolve';

/**
 * Creates an original, stylized charging-bull silhouette shape facing +X.
 * Mirrored via scale.x = -1 for the opposite bull so both face the can center.
 */
function createStylizedBullGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();

  // Stylized charging bull profile (local units ~0.22 wide x 0.14 tall)
  s.moveTo(-0.11, -0.045); // rear hoof
  s.lineTo(-0.085, 0.005); // rear leg
  s.quadraticCurveTo(-0.095, 0.045, -0.055, 0.055); // hip & tail base
  s.quadraticCurveTo(-0.11, 0.085, -0.085, 0.105); // raised tail whip
  s.quadraticCurveTo(-0.07, 0.085, -0.04, 0.06); // back
  s.quadraticCurveTo(0.01, 0.072, 0.052, 0.058); // muscular shoulder hump
  s.quadraticCurveTo(0.075, 0.055, 0.085, 0.035); // neck
  s.quadraticCurveTo(0.105, 0.065, 0.12, 0.075); // swept horn
  s.quadraticCurveTo(0.10, 0.042, 0.095, 0.02); // lowered brow
  s.lineTo(0.105, -0.005); // snout
  s.lineTo(0.075, -0.015); // jaw
  s.quadraticCurveTo(0.055, -0.025, 0.065, -0.055); // front charging leg
  s.lineTo(0.042, -0.055);
  s.lineTo(0.028, -0.022); // chest
  s.quadraticCurveTo(-0.015, -0.028, -0.048, -0.018); // belly
  s.lineTo(-0.068, -0.052); // rear inner leg
  s.lineTo(-0.11, -0.045);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.center();
  return geo;
}

/**
 * BullEnergySystem (Phase 05):
 * Two stylized red energy bull silhouettes positioned on each side of the can,
 * facing the center, dissolving in with golden energy particles, performing
 * a subtle charging/head-lowering motion, then dissolving back into particles.
 */
export class BullEnergySystem {
  public readonly group = new THREE.Group();

  private readonly leftBullPivot = new THREE.Group();
  private readonly rightBullPivot = new THREE.Group();
  private readonly leftBullMesh: THREE.Mesh;
  private readonly rightBullMesh: THREE.Mesh;

  private readonly bullGeometry: THREE.ExtrudeGeometry;
  private readonly bullMaterial: THREE.ShaderMaterial;

  // Golden energy particles surrounding the bull silhouettes
  private readonly maxParticles = 140;
  private activeParticles: number;
  private readonly particleGeometry: THREE.BufferGeometry;
  private readonly particleMaterial: THREE.PointsMaterial;
  private readonly particlePositions: Float32Array;
  private readonly particleAngles: Float32Array;
  private readonly particlePoints: THREE.Points;

  private readonly baseOffsetX: number;

  constructor(profile: QualityProfile) {
    this.group.name = 'BullEnergySystem';
    this.activeParticles = Math.min(profile.bullParticles, this.maxParticles);

    const { radius } = REDBULL_CONFIG.can;
    const { bullRed, gold } = REDBULL_CONFIG.palette;

    this.baseOffsetX = radius * 1.65;
    this.bullGeometry = createStylizedBullGeometry();
    this.bullMaterial = createEnergyDissolveMaterial(bullRed, gold);

    // Left bull faces +X (toward center)
    this.leftBullMesh = new THREE.Mesh(this.bullGeometry, this.bullMaterial);
    this.leftBullPivot.position.set(-this.baseOffsetX, 0.06, 0.04);
    this.leftBullPivot.add(this.leftBullMesh);

    // Right bull mirrored to face -X (toward center)
    this.rightBullMesh = new THREE.Mesh(this.bullGeometry, this.bullMaterial);
    this.rightBullMesh.scale.x = -1;
    this.rightBullPivot.position.set(this.baseOffsetX, 0.06, 0.04);
    this.rightBullPivot.add(this.rightBullMesh);

    this.group.add(this.leftBullPivot, this.rightBullPivot);

    // Golden particles around both bulls
    this.particleGeometry = new THREE.BufferGeometry();
    this.particlePositions = new Float32Array(this.maxParticles * 3);
    this.particleAngles = new Float32Array(this.maxParticles);

    for (let i = 0; i < this.maxParticles; i++) {
      this.particleAngles[i] = Math.random() * Math.PI * 2;
    }

    const posAttr = new THREE.BufferAttribute(this.particlePositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    this.particleGeometry.setAttribute('position', posAttr);

    this.particleMaterial = new THREE.PointsMaterial({
      color: gold,
      size: 0.018,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.particlePoints = new THREE.Points(this.particleGeometry, this.particleMaterial);
    this.particlePoints.frustumCulled = false;
    this.group.add(this.particlePoints);
  }

  public setQuality(profile: QualityProfile): void {
    this.activeParticles = Math.min(profile.bullParticles, this.maxParticles);
  }

  /**
   * @param progress 0..1 across Phase 05 duration
   */
  public update(elapsed: number, progress: number, masterOpacity: number, active: boolean): void {
    if (!active || masterOpacity <= 0.01) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    // Dissolve in (0..0.25), hold & charge (0.25..0.75), dissolve out (0.75..1.0)
    let dissolve = 0.0;
    let fade = 1.0;
    if (progress < 0.25) {
      const t = progress / 0.25;
      dissolve = 1.0 - t;
      fade = t;
    } else if (progress > 0.75) {
      const t = (progress - 0.75) / 0.25;
      dissolve = t;
      fade = 1.0 - t;
    }

    // Subtle charging & head-lowering motion toward center
    const chargeWave = Math.sin(progress * Math.PI);
    const chargeInset = chargeWave * 0.065;
    const headTilt = Math.sin(elapsed * 5.0) * 0.06 + chargeWave * 0.08;

    this.leftBullPivot.position.x = -this.baseOffsetX + chargeInset;
    this.leftBullPivot.rotation.z = -headTilt;
    this.rightBullPivot.position.x = this.baseOffsetX - chargeInset;
    this.rightBullPivot.rotation.z = headTilt;

    this.bullMaterial.uniforms.uTime.value = elapsed;
    this.bullMaterial.uniforms.uDissolve.value = dissolve;
    this.bullMaterial.uniforms.uOpacity.value = fade * masterOpacity;

    // Update golden silhouette particles around both bulls
    this.particleMaterial.opacity = fade * 0.85 * masterOpacity;
    for (let i = 0; i < this.activeParticles; i++) {
      const isLeft = i % 2 === 0;
      const center = isLeft ? this.leftBullPivot.position : this.rightBullPivot.position;
      const a = this.particleAngles[i] + elapsed * (1.8 + (i % 5) * 0.3);
      const rx = 0.13 + 0.04 * Math.sin(a * 2.0);
      const ry = 0.08 + 0.03 * Math.cos(a * 3.0);

      this.particlePositions[i * 3] = center.x + Math.cos(a) * rx;
      this.particlePositions[i * 3 + 1] = center.y + Math.sin(a) * ry;
      this.particlePositions[i * 3 + 2] = center.z + Math.sin(a * 1.5) * 0.05;
    }
    this.particleGeometry.setDrawRange(0, this.activeParticles);
    (this.particleGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose(): void {
    this.bullGeometry.dispose();
    this.bullMaterial.dispose();
    this.particleGeometry.dispose();
    this.particleMaterial.dispose();
  }
}
