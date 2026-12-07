import * as THREE from 'three';
import { QualityProfile, REDBULL_CONFIG } from '../RedBullConfig';

const PARTICLE_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;

  varying float vAlpha;
  varying vec3 vColor;

  uniform float uPixelRatio;
  uniform float uMasterOpacity;

  void main() {
    vAlpha = aAlpha * uMasterOpacity;
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (180.0 / max(0.35, -mvPosition.z));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c) * 2.0;
    if (d > 1.0) discard;

    float core = exp(-d * d * 4.5);
    float halo = pow(1.0 - d, 2.0) * 0.55;
    float intensity = core + halo;
    gl_FragColor = vec4(vColor * (1.0 + core * 0.6), clamp(intensity * vAlpha, 0.0, 1.0));
  }
`;

function createPointCloud(maxCount: number): {
  points: THREE.Points;
  geometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
  positions: Float32Array;
  sizes: Float32Array;
  alphas: Float32Array;
  colors: Float32Array;
} {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(maxCount * 3);
  const sizes = new Float32Array(maxCount);
  const alphas = new Float32Array(maxCount);
  const colors = new Float32Array(maxCount * 3);

  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  const alphaAttr = new THREE.BufferAttribute(alphas, 1);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);
  const colorAttr = new THREE.BufferAttribute(colors, 3);
  colorAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('aSize', sizeAttr);
  geometry.setAttribute('aAlpha', alphaAttr);
  geometry.setAttribute('aColor', colorAttr);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uMasterOpacity: { value: 1.0 },
    },
    vertexShader: PARTICLE_VERTEX_SHADER,
    fragmentShader: PARTICLE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;

  return { points, geometry, material, positions, sizes, alphas, colors };
}

export class ParticleSystems {
  public readonly group = new THREE.Group();

  private readonly maxRising = 180;
  private readonly maxOrbit = 200;
  private readonly maxBurst = 260;
  private readonly maxSpark = 130;

  private activeRising: number;
  private activeOrbit: number;
  private activeBurst: number;
  private activeSpark: number;

  private risingCloud;
  private orbitCloud;
  private burstCloud;
  private sparkCloud;

  // Pooled particle state arrays
  private readonly risingAngles: Float32Array;
  private readonly risingRadii: Float32Array;
  private readonly risingSpeeds: Float32Array;
  private readonly risingPhases: Float32Array;

  private readonly orbitAngles: Float32Array;
  private readonly orbitRingIdx: Uint8Array;
  private readonly orbitSpeeds: Float32Array;

  private readonly burstVel: Float32Array;
  private readonly burstLife: Float32Array;
  private readonly burstMaxLife: Float32Array;
  private burstTriggered = false;

  private readonly sparkLife: Float32Array;
  private readonly sparkMaxLife: Float32Array;
  private readonly sparkVel: Float32Array;

  constructor(profile: QualityProfile) {
    this.group.name = 'ParticleSystems';

    this.activeRising = Math.min(profile.risingParticles, this.maxRising);
    this.activeOrbit = Math.min(profile.orbitParticles, this.maxOrbit);
    this.activeBurst = Math.min(profile.burstParticles, this.maxBurst);
    this.activeSpark = Math.min(profile.sparkParticles, this.maxSpark);

    this.risingCloud = createPointCloud(this.maxRising);
    this.risingCloud.points.name = 'RisingParticles';
    this.orbitCloud = createPointCloud(this.maxOrbit);
    this.orbitCloud.points.name = 'OrbitParticles';
    this.burstCloud = createPointCloud(this.maxBurst);
    this.burstCloud.points.name = 'BurstParticles';
    this.sparkCloud = createPointCloud(this.maxSpark);
    this.sparkCloud.points.name = 'SparkParticles';

    this.group.add(
      this.risingCloud.points,
      this.orbitCloud.points,
      this.burstCloud.points,
      this.sparkCloud.points,
    );

    this.risingAngles = new Float32Array(this.maxRising);
    this.risingRadii = new Float32Array(this.maxRising);
    this.risingSpeeds = new Float32Array(this.maxRising);
    this.risingPhases = new Float32Array(this.maxRising);

    this.orbitAngles = new Float32Array(this.maxOrbit);
    this.orbitRingIdx = new Uint8Array(this.maxOrbit);
    this.orbitSpeeds = new Float32Array(this.maxOrbit);

    this.burstVel = new Float32Array(this.maxBurst * 3);
    this.burstLife = new Float32Array(this.maxBurst);
    this.burstMaxLife = new Float32Array(this.maxBurst);

    this.sparkLife = new Float32Array(this.maxSpark);
    this.sparkMaxLife = new Float32Array(this.maxSpark);
    this.sparkVel = new Float32Array(this.maxSpark * 3);

    this.initPools();
  }

  private initPools(): void {
    const { radius, height } = REDBULL_CONFIG.can;
    const { gold, brightGold, electricBlue, cyan, whiteGold } = REDBULL_CONFIG.palette;

    // Rising particles spiral upward around the can
    for (let i = 0; i < this.maxRising; i++) {
      this.risingAngles[i] = Math.random() * Math.PI * 2;
      this.risingRadii[i] = radius * (1.08 + Math.random() * 0.52);
      this.risingSpeeds[i] = 0.35 + Math.random() * 0.55;
      this.risingPhases[i] = Math.random();
      this.risingCloud.sizes[i] = 0.018 + Math.random() * 0.022;

      const c = Math.random() < 0.65 ? (Math.random() < 0.5 ? gold : brightGold) : (Math.random() < 0.5 ? electricBlue : cyan);
      this.risingCloud.colors[i * 3] = c.r;
      this.risingCloud.colors[i * 3 + 1] = c.g;
      this.risingCloud.colors[i * 3 + 2] = c.b;
      this.risingCloud.positions[i * 3 + 1] = (this.risingPhases[i] - 0.5) * height * 1.15;
    }

    // Orbit particles travel along the 3 tilted ring planes
    for (let i = 0; i < this.maxOrbit; i++) {
      this.orbitAngles[i] = Math.random() * Math.PI * 2;
      this.orbitRingIdx[i] = i % 3;
      this.orbitSpeeds[i] = (0.9 + Math.random() * 1.1) * (i % 2 === 0 ? 1 : -1);
      this.orbitCloud.sizes[i] = 0.015 + Math.random() * 0.02;

      const c = i % 3 === 0 ? gold : i % 3 === 1 ? electricBlue : cyan;
      this.orbitCloud.colors[i * 3] = c.r;
      this.orbitCloud.colors[i * 3 + 1] = c.g;
      this.orbitCloud.colors[i * 3 + 2] = c.b;
    }

    // Burst & Spark colors
    for (let i = 0; i < this.maxBurst; i++) {
      this.burstCloud.sizes[i] = 0.02 + Math.random() * 0.028;
      const c = Math.random() < 0.6 ? gold : Math.random() < 0.5 ? whiteGold : cyan;
      this.burstCloud.colors[i * 3] = c.r;
      this.burstCloud.colors[i * 3 + 1] = c.g;
      this.burstCloud.colors[i * 3 + 2] = c.b;
    }

    for (let i = 0; i < this.maxSpark; i++) {
      this.sparkCloud.sizes[i] = 0.014 + Math.random() * 0.016;
      const c = Math.random() < 0.55 ? cyan : whiteGold;
      this.sparkCloud.colors[i * 3] = c.r;
      this.sparkCloud.colors[i * 3 + 1] = c.g;
      this.sparkCloud.colors[i * 3 + 2] = c.b;
      this.respawnSpark(i, true);
    }
  }

  private respawnSpark(i: number, randomStart = false): void {
    const { radius, height } = REDBULL_CONFIG.can;
    const angle = Math.random() * Math.PI * 2;
    const r = radius * (1.05 + Math.random() * 0.65);
    this.sparkCloud.positions[i * 3] = Math.cos(angle) * r;
    this.sparkCloud.positions[i * 3 + 1] = (Math.random() - 0.5) * height * 1.1;
    this.sparkCloud.positions[i * 3 + 2] = Math.sin(angle) * r;

    this.sparkVel[i * 3] = (Math.random() - 0.5) * 0.35;
    this.sparkVel[i * 3 + 1] = 0.1 + Math.random() * 0.35;
    this.sparkVel[i * 3 + 2] = (Math.random() - 0.5) * 0.35;

    this.sparkMaxLife[i] = 0.35 + Math.random() * 0.55;
    this.sparkLife[i] = randomStart ? Math.random() * this.sparkMaxLife[i] : this.sparkMaxLife[i];
  }

  public triggerBurst(): void {
    this.burstTriggered = true;
    const { radius, height } = REDBULL_CONFIG.can;
    for (let i = 0; i < this.activeBurst; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI * 0.75;
      const r = radius * (0.4 + Math.random() * 0.4);

      this.burstCloud.positions[i * 3] = Math.cos(theta) * r;
      this.burstCloud.positions[i * 3 + 1] = -height * 0.42 + Math.random() * height * 0.35;
      this.burstCloud.positions[i * 3 + 2] = Math.sin(theta) * r;

      const speed = 0.45 + Math.random() * 0.95;
      this.burstVel[i * 3] = Math.cos(theta) * Math.cos(phi) * speed;
      this.burstVel[i * 3 + 1] = (0.45 + Math.random() * 0.9) * speed;
      this.burstVel[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * speed;

      this.burstMaxLife[i] = 1.0 + Math.random() * 1.0;
      this.burstLife[i] = this.burstMaxLife[i];
    }
  }

  public resetBurst(): void {
    this.burstTriggered = false;
    this.burstLife.fill(0);
    this.burstCloud.alphas.fill(0);
    (this.burstCloud.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  public setQuality(profile: QualityProfile): void {
    this.activeRising = Math.min(profile.risingParticles, this.maxRising);
    this.activeOrbit = Math.min(profile.orbitParticles, this.maxOrbit);
    this.activeBurst = Math.min(profile.burstParticles, this.maxBurst);
    this.activeSpark = Math.min(profile.sparkParticles, this.maxSpark);

    const pr = Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio);
    this.risingCloud.material.uniforms.uPixelRatio.value = pr;
    this.orbitCloud.material.uniforms.uPixelRatio.value = pr;
    this.burstCloud.material.uniforms.uPixelRatio.value = pr;
    this.sparkCloud.material.uniforms.uPixelRatio.value = pr;
  }

  public update(
    dt: number,
    elapsed: number,
    masterOpacity: number,
    weights: { rising: number; orbit: number; spark: number },
  ): void {
    const { radius, height } = REDBULL_CONFIG.can;

    // 1. Rising particles
    this.risingCloud.material.uniforms.uMasterOpacity.value = masterOpacity * weights.rising;
    if (weights.rising > 0.01 && masterOpacity > 0.01) {
      this.risingCloud.points.visible = true;
      for (let i = 0; i < this.activeRising; i++) {
        this.risingPhases[i] = (this.risingPhases[i] + dt * this.risingSpeeds[i]) % 1.0;
        const p = this.risingPhases[i];
        const angle = this.risingAngles[i] + elapsed * 1.15 + p * 2.4;
        const r = this.risingRadii[i] * (1.0 + 0.14 * Math.sin(p * Math.PI));

        this.risingCloud.positions[i * 3] = Math.cos(angle) * r;
        this.risingCloud.positions[i * 3 + 1] = (p - 0.5) * height * 1.25;
        this.risingCloud.positions[i * 3 + 2] = Math.sin(angle) * r;
        this.risingCloud.alphas[i] = Math.sin(p * Math.PI) * 0.9;
      }
      this.risingCloud.geometry.setDrawRange(0, this.activeRising);
      (this.risingCloud.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.risingCloud.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    } else {
      this.risingCloud.points.visible = false;
    }

    // 2. Orbit particles
    this.orbitCloud.material.uniforms.uMasterOpacity.value = masterOpacity * weights.orbit;
    if (weights.orbit > 0.01 && masterOpacity > 0.01) {
      this.orbitCloud.points.visible = true;
      for (let i = 0; i < this.activeOrbit; i++) {
        this.orbitAngles[i] += dt * this.orbitSpeeds[i];
        const a = this.orbitAngles[i];
        const ring = this.orbitRingIdx[i];

        if (ring === 0) {
          const r = radius * 1.48;
          this.orbitCloud.positions[i * 3] = Math.cos(a) * r;
          this.orbitCloud.positions[i * 3 + 1] = Math.sin(a) * r * 0.34;
          this.orbitCloud.positions[i * 3 + 2] = Math.sin(a) * r * 0.94;
        } else if (ring === 1) {
          const r = radius * 1.72;
          this.orbitCloud.positions[i * 3] = Math.cos(a) * r * 0.92;
          this.orbitCloud.positions[i * 3 + 1] = Math.cos(a) * r * 0.42;
          this.orbitCloud.positions[i * 3 + 2] = Math.sin(a) * r;
        } else {
          const r = radius * 1.95;
          this.orbitCloud.positions[i * 3] = Math.cos(a) * r * 0.85;
          this.orbitCloud.positions[i * 3 + 1] = -Math.sin(a) * r * 0.48;
          this.orbitCloud.positions[i * 3 + 2] = Math.sin(a) * r * 0.88;
        }
        this.orbitCloud.alphas[i] = 0.65 + 0.35 * Math.sin(elapsed * 4.0 + i);
      }
      this.orbitCloud.geometry.setDrawRange(0, this.activeOrbit);
      (this.orbitCloud.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.orbitCloud.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    } else {
      this.orbitCloud.points.visible = false;
    }

    // 3. Burst particles
    this.burstCloud.material.uniforms.uMasterOpacity.value = masterOpacity;
    if (this.burstTriggered && masterOpacity > 0.01) {
      let anyAlive = false;
      for (let i = 0; i < this.activeBurst; i++) {
        if (this.burstLife[i] <= 0) {
          this.burstCloud.alphas[i] = 0;
          continue;
        }
        anyAlive = true;
        this.burstLife[i] -= dt;
        const lifeFrac = Math.max(0, this.burstLife[i] / this.burstMaxLife[i]);
        const drag = Math.pow(0.92, dt * 60);

        this.burstVel[i * 3] *= drag;
        this.burstVel[i * 3 + 1] *= drag;
        this.burstVel[i * 3 + 2] *= drag;

        this.burstCloud.positions[i * 3] += this.burstVel[i * 3] * dt;
        this.burstCloud.positions[i * 3 + 1] += this.burstVel[i * 3 + 1] * dt;
        this.burstCloud.positions[i * 3 + 2] += this.burstVel[i * 3 + 2] * dt;
        this.burstCloud.alphas[i] = lifeFrac;
      }
      this.burstCloud.points.visible = anyAlive;
      if (anyAlive) {
        this.burstCloud.geometry.setDrawRange(0, this.activeBurst);
        (this.burstCloud.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (this.burstCloud.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
      } else {
        this.burstTriggered = false;
      }
    } else {
      this.burstCloud.points.visible = false;
    }

    // 4. Spark particles
    this.sparkCloud.material.uniforms.uMasterOpacity.value = masterOpacity * weights.spark;
    if (weights.spark > 0.01 && masterOpacity > 0.01) {
      this.sparkCloud.points.visible = true;
      for (let i = 0; i < this.activeSpark; i++) {
        this.sparkLife[i] -= dt;
        if (this.sparkLife[i] <= 0) {
          this.respawnSpark(i);
        }
        this.sparkCloud.positions[i * 3] += this.sparkVel[i * 3] * dt;
        this.sparkCloud.positions[i * 3 + 1] += this.sparkVel[i * 3 + 1] * dt;
        this.sparkCloud.positions[i * 3 + 2] += this.sparkVel[i * 3 + 2] * dt;
        this.sparkCloud.alphas[i] = Math.sin((this.sparkLife[i] / this.sparkMaxLife[i]) * Math.PI);
      }
      this.sparkCloud.geometry.setDrawRange(0, this.activeSpark);
      (this.sparkCloud.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.sparkCloud.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    } else {
      this.sparkCloud.points.visible = false;
    }
  }

  public dispose(): void {
    [this.risingCloud, this.orbitCloud, this.burstCloud, this.sparkCloud].forEach((c) => {
      c.geometry.dispose();
      c.material.dispose();
    });
  }
}
