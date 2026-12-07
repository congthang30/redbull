import * as THREE from 'three';
import { REDBULL_CONFIG } from '../RedBullConfig';
import { createEnergyTrailMaterial } from '../shaders/energyGlow';

interface RingEntry {
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  node: THREE.Mesh;
  radius: number;
  speedX: number;
  speedY: number;
  speedZ: number;
  nodeSpeed: number;
}

/**
 * Phase 03 & Idle: Three independent 3D orbital energy rings surrounding the can
 * on distinct tilted axes with animated shader trails and traveling glowing nodes.
 */
export class EnergyOrbit {
  public readonly group = new THREE.Group();
  private readonly rings: RingEntry[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor() {
    this.group.name = 'EnergyRings';

    const { radius } = REDBULL_CONFIG.can;
    const { gold, electricBlue, cyan, whiteGold } = REDBULL_CONFIG.palette;

    const ringConfigs = [
      {
        name: 'InnerRing',
        r: radius * 1.48,
        tube: 0.012,
        tilt: new THREE.Euler(0.38, 0.0, 0.32),
        speed: { x: 0.15, y: 1.45, z: 0.08 },
        nodeSpeed: 2.8,
        colorA: gold,
        colorB: whiteGold,
      },
      {
        name: 'MiddleRing',
        r: radius * 1.72,
        tube: 0.014,
        tilt: new THREE.Euler(-0.46, 0.2, -0.38),
        speed: { x: -0.12, y: -1.05, z: 0.14 },
        nodeSpeed: -2.2,
        colorA: electricBlue,
        colorB: cyan,
      },
      {
        name: 'OuterRing',
        r: radius * 1.98,
        tube: 0.011,
        tilt: new THREE.Euler(0.24, -0.15, -0.58),
        speed: { x: 0.08, y: 0.72, z: -0.11 },
        nodeSpeed: 1.7,
        colorA: cyan,
        colorB: gold,
      },
    ];

    const nodeGeo = new THREE.SphereGeometry(0.02, 10, 10);
    this.geometries.push(nodeGeo);

    for (const cfg of ringConfigs) {
      const pivot = new THREE.Group();
      pivot.name = cfg.name;
      pivot.rotation.copy(cfg.tilt);

      const torusGeo = new THREE.TorusGeometry(cfg.r, cfg.tube, 10, 72);
      const trailMat = createEnergyTrailMaterial(cfg.colorA, cfg.colorB);
      const mesh = new THREE.Mesh(torusGeo, trailMat);
      mesh.rotation.x = Math.PI / 2;

      const nodeMat = new THREE.MeshBasicMaterial({
        color: cfg.colorB,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const node = new THREE.Mesh(nodeGeo, nodeMat);
      node.position.set(cfg.r, 0, 0);

      pivot.add(mesh, node);
      this.group.add(pivot);

      this.geometries.push(torusGeo);
      this.materials.push(trailMat, nodeMat);

      this.rings.push({
        pivot,
        mesh,
        material: trailMat,
        node,
        radius: cfg.r,
        speedX: cfg.speed.x,
        speedY: cfg.speed.y,
        speedZ: cfg.speed.z,
        nodeSpeed: cfg.nodeSpeed,
      });
    }
  }

  public update(
    dt: number,
    elapsed: number,
    masterOpacity: number,
    orbitOpacity: number,
    speedMultiplier: number,
    pulse: number,
  ): void {
    const effectiveOpacity = masterOpacity * orbitOpacity;
    this.group.visible = effectiveOpacity > 0.01;
    if (!this.group.visible) return;

    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i];
      ring.pivot.rotation.x += ring.speedX * dt * speedMultiplier;
      ring.pivot.rotation.y += ring.speedY * dt * speedMultiplier;
      ring.pivot.rotation.z += ring.speedZ * dt * speedMultiplier;

      ring.material.uniforms.uTime.value = elapsed;
      ring.material.uniforms.uOpacity.value = effectiveOpacity;
      ring.material.uniforms.uPulse.value = pulse;
      ring.material.uniforms.uSpeed.value = speedMultiplier;

      const nodeAngle = elapsed * ring.nodeSpeed * speedMultiplier + i * 2.1;
      ring.node.position.set(
        Math.cos(nodeAngle) * ring.radius,
        0,
        Math.sin(nodeAngle) * ring.radius,
      );
      const nodeMat = ring.node.material as THREE.MeshBasicMaterial;
      nodeMat.opacity = effectiveOpacity * (0.75 + 0.25 * pulse);
    }
  }

  public dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
