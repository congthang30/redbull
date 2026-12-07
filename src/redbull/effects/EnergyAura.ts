import * as THREE from 'three';
import { REDBULL_CONFIG } from '../RedBullConfig';
import {
  createFresnelAuraMaterial,
  createHolographicScanMaterial,
} from '../shaders/energyGlow';

/**
 * Combines EnergyCore (base glow + optional depth occluder),
 * EnergyAura (Fresnel cylinder + holographic scan shell),
 * and GroundEnergyEffect (subtle radiant base disc beneath the can).
 */
export class EnergyAura {
  public readonly coreGroup = new THREE.Group();
  public readonly auraGroup = new THREE.Group();
  public readonly groundGroup = new THREE.Group();

  private readonly auraMaterial: THREE.ShaderMaterial;
  private readonly scanMaterial: THREE.ShaderMaterial;
  private readonly groundMaterial: THREE.ShaderMaterial;
  private readonly scanRingMesh: THREE.Mesh;
  private readonly auraMesh: THREE.Mesh;
  private readonly scanMesh: THREE.Mesh;
  private readonly groundMesh: THREE.Mesh;
  private readonly occluderMesh?: THREE.Mesh;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor() {
    this.coreGroup.name = 'EnergyCore';
    this.auraGroup.name = 'EnergyAura';
    this.groundGroup.name = 'GroundEnergyEffect';

    const { radius, height, enableDepthOccluder } = REDBULL_CONFIG.can;
    const { gold, brightGold, electricBlue, cyan } = REDBULL_CONFIG.palette;

    // 1. Optional depth-only occluder so rear effects wrap behind the physical can
    if (enableDepthOccluder) {
      const occGeo = new THREE.CylinderGeometry(radius * 0.88, radius * 0.88, height * 0.92, 24);
      const occMat = new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
      });
      this.occluderMesh = new THREE.Mesh(occGeo, occMat);
      this.occluderMesh.renderOrder = -1;
      this.coreGroup.add(this.occluderMesh);
      this.geometries.push(occGeo);
      this.materials.push(occMat);
    }

    // 2. Fresnel Energy Aura cylinder hugging outside the can
    const auraGeo = new THREE.CylinderGeometry(radius * 1.12, radius * 1.14, height * 1.04, 32, 1, true);
    this.auraMaterial = createFresnelAuraMaterial(gold, electricBlue);
    this.auraMesh = new THREE.Mesh(auraGeo, this.auraMaterial);
    this.auraGroup.add(this.auraMesh);
    this.geometries.push(auraGeo);
    this.materials.push(this.auraMaterial);

    // 3. Holographic Scan shell + Phase 01 circular energy indicator
    const scanGeo = new THREE.CylinderGeometry(radius * 1.06, radius * 1.06, height * 0.98, 32, 1, true);
    this.scanMaterial = createHolographicScanMaterial(brightGold, cyan);
    this.scanMesh = new THREE.Mesh(scanGeo, this.scanMaterial);
    this.auraGroup.add(this.scanMesh);
    this.geometries.push(scanGeo);
    this.materials.push(this.scanMaterial);

    // Circular energy indicator ring for Phase 01 (0% -> 100%)
    const ringGeo = new THREE.RingGeometry(radius * 1.24, radius * 1.32, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: gold,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.scanRingMesh = new THREE.Mesh(ringGeo, ringMat);
    this.scanRingMesh.position.set(0, -height * 0.48, 0);
    this.scanRingMesh.rotation.x = Math.PI / 2;
    this.coreGroup.add(this.scanRingMesh);
    this.geometries.push(ringGeo);
    this.materials.push(ringMat);

    // 4. Ground energy disc beneath the can
    const groundGeo = new THREE.PlaneGeometry(radius * 4.4, radius * 4.4);
    this.groundMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uPulse: { value: 0 },
        uGold: { value: gold.clone() },
        uBlue: { value: electricBlue.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform float uPulse;
        uniform vec3 uGold;
        uniform vec3 uBlue;
        varying vec2 vUv;

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r > 1.0) discard;

          float angle = atan(p.y, p.x);
          float ring1 = exp(-pow((r - 0.48) * 14.0, 2.0));
          float ring2 = exp(-pow((r - 0.78) * 16.0, 2.0));
          float rays = 0.5 + 0.5 * sin(angle * 8.0 + uTime * 2.2);
          float core = exp(-r * r * 3.8);

          vec3 col = mix(uBlue, uGold, ring1 + core * 0.65);
          float alpha = (core * 0.5 + (ring1 + ring2 * 0.7) * (0.55 + 0.45 * rays)) * (1.0 - smoothstep(0.75, 1.0, r));
          alpha *= uOpacity * (1.0 + uPulse * 0.5);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, this.groundMaterial);
    this.groundMesh.position.set(0, -height * 0.51, 0);
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundGroup.add(this.groundMesh);
    this.geometries.push(groundGeo);
    this.materials.push(this.groundMaterial);
  }

  public setGroundEnabled(enabled: boolean): void {
    this.groundGroup.visible = enabled;
  }

  public update(
    elapsed: number,
    masterOpacity: number,
    params: {
      auraOpacity: number;
      scanOpacity: number;
      scanProgress: number;
      pulse: number;
      groundOpacity: number;
    },
  ): void {
    this.auraMaterial.uniforms.uTime.value = elapsed;
    this.auraMaterial.uniforms.uOpacity.value = masterOpacity * params.auraOpacity;
    this.auraMaterial.uniforms.uPulse.value = params.pulse;
    this.auraMesh.visible = masterOpacity * params.auraOpacity > 0.01;

    this.scanMaterial.uniforms.uTime.value = elapsed;
    this.scanMaterial.uniforms.uOpacity.value = masterOpacity * params.scanOpacity;
    this.scanMaterial.uniforms.uScanProgress.value = params.scanProgress;
    this.scanMesh.visible = masterOpacity * params.scanOpacity > 0.01;

    const ringMat = this.scanRingMesh.material as THREE.MeshBasicMaterial;
    ringMat.opacity = masterOpacity * params.scanOpacity * 0.85;
    const s = 0.75 + 0.35 * params.scanProgress;
    this.scanRingMesh.scale.set(s, s, 1);
    this.scanRingMesh.visible = ringMat.opacity > 0.01;

    this.groundMaterial.uniforms.uTime.value = elapsed;
    this.groundMaterial.uniforms.uOpacity.value = masterOpacity * params.groundOpacity;
    this.groundMaterial.uniforms.uPulse.value = params.pulse;
    this.groundMesh.visible = this.groundGroup.visible && masterOpacity * params.groundOpacity > 0.01;
  }

  public dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
