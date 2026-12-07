import * as THREE from 'three';
import { createShockwaveMaterial } from '../shaders/shockwave';
import { createLightningMaterial } from '../shaders/lightning';

const FLARE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLARE_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float core = exp(-r * r * 14.0);
    float halo = exp(-r * r * 3.5) * 0.55;

    float angle = atan(p.y, p.x);
    float rays = pow(0.5 + 0.5 * cos(angle * 6.0 + uTime * 2.4), 3.0) * exp(-r * 2.8) * 0.65;
    float edgeFade = 1.0 - smoothstep(0.62, 1.0, r);

    vec3 col = mix(vec3(1.0, 0.72, 0.12), vec3(1.0, 0.98, 0.88), core);
    float alpha = (core + halo + rays) * edgeFade * uOpacity;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

const BULL_SPRITE_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uChargePower;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.04) discard;

    // Molten golden-orange energy ripple surging through the bull during charge
    float wave = 0.5 + 0.5 * sin(vUv.x * 12.0 - uTime * 9.0 + vUv.y * 5.0);
    vec3 fireBoost = vec3(1.0, 0.72, 0.18) * wave * uChargePower * 0.55;
    vec3 col = tex.rgb * (1.0 + uChargePower * 0.32) + fireBoost;

    gl_FragColor = vec4(col, tex.a * uOpacity);
  }
`;

const SPARK_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  varying vec3 vColor;
  uniform float uOpacity;
  varying float vOpacity;

  void main() {
    vColor = aColor;
    vOpacity = uOpacity;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (210.0 / max(0.35, -mvPos.z));
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SPARK_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float core = exp(-d * d * 4.5);
    float halo = pow(1.0 - d, 2.0) * 0.55;
    float alpha = (core + halo) * vOpacity;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vColor * (1.0 + core * 0.65), clamp(alpha, 0.0, 1.0));
  }
`;

interface ArcSlot {
  line: THREE.Line;
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  material: THREE.ShaderMaterial;
  life: number;
  maxLife: number;
}

/**
 * Commercial-grade Bull Clash VFX:
 * 1. Hides printed bulls on the physical can with a seamless sun/gold patch.
 * 2. Launches both bulls outward with molten fiery shader energy.
 * 3. Charges & collides head-to-head with dual staggered shockwaves (gold + cyan),
 *    starburst flare, 4 crackling electric arcs, and 120 soft glowing embers.
 */
export class BullClashEffect {
  public readonly group = new THREE.Group();

  private readonly bullHideMesh: THREE.Mesh;
  private readonly bullHideMat: THREE.MeshBasicMaterial;

  private readonly leftBullMesh: THREE.Mesh;
  private readonly leftBullMat: THREE.ShaderMaterial;
  private readonly rightBullMesh: THREE.Mesh;
  private readonly rightBullMat: THREE.ShaderMaterial;

  private readonly impactFlareMesh: THREE.Mesh;
  private readonly impactFlareMat: THREE.ShaderMaterial;
  private readonly shockwaveGoldMesh: THREE.Mesh;
  private readonly shockwaveGoldMat: THREE.ShaderMaterial;
  private readonly shockwaveCyanMesh: THREE.Mesh;
  private readonly shockwaveCyanMat: THREE.ShaderMaterial;

  private readonly arcs: ArcSlot[] = [];
  private readonly arcSegments = 10;

  private readonly sparkCount = 120;
  private readonly sparkGeo: THREE.BufferGeometry;
  private readonly sparkMat: THREE.ShaderMaterial;
  private readonly sparkPositions: Float32Array;
  private readonly sparkVel: Float32Array;
  private readonly sparkPoints: THREE.Points;

  private readonly textures: THREE.Texture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private cycleTime = 0;
  private readonly cycleDuration = 4.8;
  private impactTriggeredThisCycle = false;
  private arcRefreshTimer = 0;
  private onImpactCallback: (() => void) | null = null;

  constructor() {
    this.group.name = 'BullClashEffect';

    const loader = new THREE.TextureLoader();

    // 1. Curved yellow-gold cover patch hugging the round can surface,
    // hiding ONLY the 2 printed bulls on the physical can
    const hideTex = loader.load('/targets/redbull-250ml/redbull-250ml_bull_hide.png');
    hideTex.colorSpace = THREE.SRGBColorSpace;
    const canRadius = 0.503;
    const thetaLength = 1.683;
    const hideGeo = new THREE.CylinderGeometry(
      canRadius,
      canRadius,
      1.0,
      28,
      1,
      true,
      -thetaLength / 2,
      thetaLength,
    );
    this.bullHideMat = new THREE.MeshBasicMaterial({
      map: hideTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.bullHideMesh = new THREE.Mesh(hideGeo, this.bullHideMat);
    this.bullHideMesh.position.set(0, 0, -canRadius + 0.005);
    this.group.add(this.bullHideMesh);

    // 2. Fiery Left & Right Bull Sprites
    const leftTex = loader.load('/assets/bull-left.png');
    leftTex.colorSpace = THREE.SRGBColorSpace;
    const rightTex = loader.load('/assets/bull-right.png');
    rightTex.colorSpace = THREE.SRGBColorSpace;

    const bullGeo = new THREE.PlaneGeometry(0.34, 0.225);
    this.leftBullMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: leftTex },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
        uChargePower: { value: 0 },
      },
      vertexShader: FLARE_VERTEX,
      fragmentShader: BULL_SPRITE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.rightBullMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: rightTex },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
        uChargePower: { value: 0 },
      },
      vertexShader: FLARE_VERTEX,
      fragmentShader: BULL_SPRITE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.leftBullMesh = new THREE.Mesh(bullGeo, this.leftBullMat);
    this.rightBullMesh = new THREE.Mesh(bullGeo, this.rightBullMat);
    this.group.add(this.leftBullMesh, this.rightBullMesh);

    // 3. Starburst Flare & Dual Staggered Shockwaves (Gold + Cyan)
    const flareGeo = new THREE.PlaneGeometry(1.25, 1.25);
    this.impactFlareMat = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 } },
      vertexShader: FLARE_VERTEX,
      fragmentShader: FLARE_FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.impactFlareMesh = new THREE.Mesh(flareGeo, this.impactFlareMat);
    this.impactFlareMesh.position.set(0, 0.25, 0.095);
    this.group.add(this.impactFlareMesh);

    const waveGeo = new THREE.PlaneGeometry(1.5, 1.5);
    this.shockwaveGoldMat = createShockwaveMaterial(
      new THREE.Color(1.0, 0.84, 0.16),
      new THREE.Color(1.0, 0.45, 0.1),
    );
    this.shockwaveGoldMesh = new THREE.Mesh(waveGeo, this.shockwaveGoldMat);
    this.shockwaveGoldMesh.position.set(0, 0.25, 0.085);

    this.shockwaveCyanMat = createShockwaveMaterial(
      new THREE.Color(0.2, 0.9, 1.0),
      new THREE.Color(0.05, 0.45, 1.0),
    );
    this.shockwaveCyanMesh = new THREE.Mesh(waveGeo, this.shockwaveCyanMat);
    this.shockwaveCyanMesh.position.set(0, 0.25, 0.088);
    this.group.add(this.shockwaveGoldMesh, this.shockwaveCyanMesh);

    // 4. Crackling Electric Arcs radiating from horn clash
    for (let i = 0; i < 4; i++) {
      const vCount = this.arcSegments + 1;
      const positions = new Float32Array(vCount * 3);
      const uvs = new Float32Array(vCount * 2);
      for (let s = 0; s < vCount; s++) {
        uvs[s * 2] = s / this.arcSegments;
        uvs[s * 2 + 1] = 0.5;
      }
      const arcGeo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(positions, 3);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      arcGeo.setAttribute('position', posAttr);
      arcGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

      const arcMat = createLightningMaterial(
        new THREE.Color(1.0, 0.96, 0.8),
        new THREE.Color(0.15, 0.88, 1.0),
      );
      const line = new THREE.Line(arcGeo, arcMat);
      line.visible = false;
      line.frustumCulled = false;
      this.group.add(line);
      this.arcs.push({ line, geometry: arcGeo, positions, material: arcMat, life: 0, maxLife: 0.14 });
      this.geometries.push(arcGeo);
      this.materials.push(arcMat);
    }

    // 5. Soft Glowing Embers (Gold + Cyan)
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkPositions = new Float32Array(this.sparkCount * 3);
    this.sparkVel = new Float32Array(this.sparkCount * 3);
    const sparkSizes = new Float32Array(this.sparkCount);
    const sparkColors = new Float32Array(this.sparkCount * 3);

    for (let i = 0; i < this.sparkCount; i++) {
      sparkSizes[i] = 0.02 + Math.random() * 0.028;
      const isCyan = i % 4 === 0;
      sparkColors[i * 3] = isCyan ? 0.2 : 1.0;
      sparkColors[i * 3 + 1] = isCyan ? 0.9 : 0.78 + Math.random() * 0.18;
      sparkColors[i * 3 + 2] = isCyan ? 1.0 : 0.18;
    }

    const posAttr = new THREE.BufferAttribute(this.sparkPositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    this.sparkGeo.setAttribute('position', posAttr);
    this.sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(sparkSizes, 1));
    this.sparkGeo.setAttribute('aColor', new THREE.BufferAttribute(sparkColors, 3));

    this.sparkMat = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 } },
      vertexShader: SPARK_VERTEX,
      fragmentShader: SPARK_FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.group.add(this.sparkPoints);

    this.textures.push(hideTex, leftTex, rightTex);
    this.geometries.push(hideGeo, bullGeo, flareGeo, waveGeo, this.sparkGeo);
    this.materials.push(
      this.bullHideMat,
      this.leftBullMat,
      this.rightBullMat,
      this.impactFlareMat,
      this.shockwaveGoldMat,
      this.shockwaveCyanMat,
      this.sparkMat,
    );
  }

  public onImpact(cb: () => void): void {
    this.onImpactCallback = cb;
  }

  public reset(): void {
    this.cycleTime = 0;
    this.impactTriggeredThisCycle = false;
    this.arcRefreshTimer = 0;
    this.bullHideMat.opacity = 0;
    this.leftBullMat.uniforms.uOpacity.value = 0;
    this.rightBullMat.uniforms.uOpacity.value = 0;
    this.impactFlareMat.uniforms.uOpacity.value = 0;
    this.shockwaveGoldMat.uniforms.uOpacity.value = 0;
    this.shockwaveCyanMat.uniforms.uOpacity.value = 0;
    this.sparkMat.uniforms.uOpacity.value = 0;
    this.arcs.forEach((a) => {
      a.line.visible = false;
      a.life = 0;
    });
  }

  private spawnSparks(): void {
    for (let i = 0; i < this.sparkCount; i++) {
      this.sparkPositions[i * 3] = (Math.random() - 0.5) * 0.08;
      this.sparkPositions[i * 3 + 1] = 0.25 + (Math.random() - 0.5) * 0.08;
      this.sparkPositions[i * 3 + 2] = 0.095;

      const angle = Math.random() * Math.PI * 2;
      const speed = 0.45 + Math.random() * 1.25;
      this.sparkVel[i * 3] = Math.cos(angle) * speed;
      this.sparkVel[i * 3 + 1] = Math.sin(angle) * speed * 0.8;
      this.sparkVel[i * 3 + 2] = (Math.random() - 0.2) * 0.35;
    }
    (this.sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  private spawnArcs(): void {
    for (let i = 0; i < this.arcs.length; i++) {
      const a = this.arcs[i];
      const angle = (i / this.arcs.length) * Math.PI * 2 + (Math.random() - 0.5) * 0.7;
      const len = 0.32 + Math.random() * 0.32;
      const ex = Math.cos(angle) * len;
      const ey = 0.25 + Math.sin(angle) * len * 0.75;
      const ez = 0.09 + (Math.random() - 0.5) * 0.08;

      for (let s = 0; s <= this.arcSegments; s++) {
        const frac = s / this.arcSegments;
        const jitter = 0.045 * Math.sin(frac * Math.PI);
        a.positions[s * 3] = ex * frac + (Math.random() - 0.5) * jitter;
        a.positions[s * 3 + 1] = 0.25 + (ey - 0.25) * frac + (Math.random() - 0.5) * jitter;
        a.positions[s * 3 + 2] = 0.09 + (ez - 0.09) * frac + (Math.random() - 0.5) * jitter;
      }
      (a.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      a.maxLife = 0.1 + Math.random() * 0.08;
      a.life = a.maxLife;
      a.line.visible = true;
    }
  }

  public update(dt: number, masterOpacity: number, active: boolean): number {
    if (!active || masterOpacity <= 0.01) {
      this.group.visible = false;
      return 0;
    }
    this.group.visible = true;

    this.cycleTime += dt;
    if (this.cycleTime >= this.cycleDuration) {
      this.cycleTime %= this.cycleDuration;
      this.impactTriggeredThisCycle = false;
    }

    const t = this.cycleTime;
    let hideAmount = 0;
    let bullOpacity = 0;
    let chargePower = 0;
    let xOffset = 0.19;
    let yOffset = 0.25;
    let zOffset = 0.025;
    let scale = 1.0;
    let tilt = 0;
    let impactAmt = 0;

    if (t < 0.6) {
      const p = t / 0.6;
      const ease = 1 - Math.pow(1 - p, 3);
      hideAmount = Math.min(1, p * 2.0);
      bullOpacity = Math.min(1, p * 2.5);
      chargePower = p * 0.5;
      xOffset = 0.19 + ease * 0.42;
      yOffset = 0.25 + Math.sin(p * Math.PI) * 0.05;
      zOffset = 0.025 + ease * 0.045;
      scale = 1.0 + ease * 0.42;
      tilt = ease * 0.14;
    } else if (t < 1.35) {
      const p = (t - 0.6) / 0.75;
      hideAmount = 1.0;
      bullOpacity = 1.0;
      chargePower = 0.5 + 0.5 * p;
      xOffset = 0.61 + Math.sin(p * Math.PI) * 0.04;
      yOffset = 0.24 - Math.sin(p * Math.PI) * 0.03;
      zOffset = 0.07;
      scale = 1.42;
      tilt = 0.14 + Math.sin(p * Math.PI) * 0.08;
    } else if (t < 1.85) {
      const p = (t - 1.35) / 0.5;
      const easeIn = p * p;
      hideAmount = 1.0;
      bullOpacity = 1.0;
      chargePower = 1.0;
      // Stop at +/- 0.265 so horn tips meet cleanly at center like on the Red Bull can
      xOffset = 0.61 - easeIn * 0.345;
      yOffset = 0.24 + Math.sin(p * Math.PI) * 0.04;
      zOffset = 0.07 + easeIn * 0.02;
      scale = 1.42 + easeIn * 0.06;
      tilt = 0.18 - easeIn * 0.22;
    } else if (t < 3.1) {
      const p = (t - 1.85) / 1.25;
      if (!this.impactTriggeredThisCycle) {
        this.impactTriggeredThisCycle = true;
        this.spawnSparks();
        this.spawnArcs();
        this.arcRefreshTimer = 0.12;
        this.onImpactCallback?.();
      }
      hideAmount = 1.0;
      const recoil = Math.sin(Math.min(1, p * 2.2) * Math.PI) * 0.06;
      bullOpacity = 1.0 - Math.max(0, (p - 0.45) / 0.55);
      chargePower = Math.max(0, 1.0 - p * 1.2);
      xOffset = 0.265 + recoil;
      yOffset = 0.25;
      zOffset = 0.09;
      scale = 1.48 - p * 0.22;
      tilt = -0.05;
      impactAmt = Math.max(0, 1 - p * 1.35);
    } else if (t < 3.9) {
      const p = (t - 3.1) / 0.8;
      hideAmount = 1.0 - p;
      bullOpacity = 0;
    } else {
      hideAmount = 0;
      bullOpacity = 0;
    }

    this.bullHideMat.opacity = hideAmount * masterOpacity;
    this.bullHideMesh.visible = this.bullHideMat.opacity > 0.01;

    const effBullOpacity = bullOpacity * masterOpacity;
    const showBulls = effBullOpacity > 0.01;
    this.leftBullMesh.visible = showBulls;
    this.rightBullMesh.visible = showBulls;

    if (showBulls) {
      this.leftBullMat.uniforms.uOpacity.value = effBullOpacity;
      this.leftBullMat.uniforms.uTime.value = t;
      this.leftBullMat.uniforms.uChargePower.value = chargePower;

      this.rightBullMat.uniforms.uOpacity.value = effBullOpacity;
      this.rightBullMat.uniforms.uTime.value = t;
      this.rightBullMat.uniforms.uChargePower.value = chargePower;

      this.leftBullMesh.position.set(-xOffset, yOffset, zOffset);
      this.leftBullMesh.scale.setScalar(scale);
      this.leftBullMesh.rotation.z = -tilt;

      this.rightBullMesh.position.set(xOffset, yOffset, zOffset);
      this.rightBullMesh.scale.setScalar(scale);
      this.rightBullMesh.rotation.z = tilt;
    }

    // Starburst flare
    this.impactFlareMat.uniforms.uOpacity.value = impactAmt * 0.98 * masterOpacity;
    this.impactFlareMat.uniforms.uTime.value = t;
    this.impactFlareMesh.visible = impactAmt * masterOpacity > 0.01;
    this.impactFlareMesh.scale.setScalar(0.55 + (1 - impactAmt) * 1.05);

    // Gold Shockwave
    if (t >= 1.85 && t < 3.05 && masterOpacity > 0.01) {
      const wp = (t - 1.85) / 1.2;
      this.shockwaveGoldMat.uniforms.uTime.value = t;
      this.shockwaveGoldMat.uniforms.uProgress.value = wp;
      this.shockwaveGoldMat.uniforms.uOpacity.value = masterOpacity * 0.9;
      this.shockwaveGoldMesh.visible = true;
    } else {
      this.shockwaveGoldMesh.visible = false;
    }

    // Cyan Secondary Shockwave (staggered +0.14s)
    if (t >= 1.99 && t < 3.19 && masterOpacity > 0.01) {
      const wp2 = (t - 1.99) / 1.2;
      this.shockwaveCyanMat.uniforms.uTime.value = t;
      this.shockwaveCyanMat.uniforms.uProgress.value = wp2;
      this.shockwaveCyanMat.uniforms.uOpacity.value = masterOpacity * 0.72;
      this.shockwaveCyanMesh.visible = true;
    } else {
      this.shockwaveCyanMesh.visible = false;
    }

    // Crackling Electric Arcs (0.65s window after impact)
    if (t >= 1.85 && t < 2.5 && masterOpacity > 0.01) {
      this.arcRefreshTimer -= dt;
      if (this.arcRefreshTimer <= 0) {
        this.arcRefreshTimer = 0.11;
        this.spawnArcs();
      }
    }
    for (let i = 0; i < this.arcs.length; i++) {
      const a = this.arcs[i];
      if (!a.line.visible) continue;
      a.life -= dt;
      if (a.life <= 0) {
        a.line.visible = false;
        continue;
      }
      a.material.uniforms.uTime.value = t;
      a.material.uniforms.uOpacity.value = (a.life / a.maxLife) * masterOpacity;
    }

    // Soft Glowing Embers
    if (t >= 1.85 && t < 3.35 && masterOpacity > 0.01) {
      const spFrac = 1 - (t - 1.85) / 1.5;
      this.sparkMat.uniforms.uOpacity.value = Math.max(0, spFrac) * masterOpacity;
      this.sparkPoints.visible = true;
      const drag = Math.pow(0.95, dt * 60);
      for (let i = 0; i < this.sparkCount; i++) {
        this.sparkVel[i * 3] *= drag;
        this.sparkVel[i * 3 + 1] = this.sparkVel[i * 3 + 1] * drag - 0.25 * dt;
        this.sparkVel[i * 3 + 2] *= drag;
        this.sparkPositions[i * 3] += this.sparkVel[i * 3] * dt;
        this.sparkPositions[i * 3 + 1] += this.sparkVel[i * 3 + 1] * dt;
        this.sparkPositions[i * 3 + 2] += this.sparkVel[i * 3 + 2] * dt;
      }
      (this.sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    } else {
      this.sparkPoints.visible = false;
    }

    return hideAmount;
  }

  public dispose(): void {
    this.textures.forEach((t) => t.dispose());
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
