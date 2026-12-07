import * as THREE from 'three';

const LABEL_GLOW_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LABEL_GLOW_FRAGMENT = /* glsl */ `
  uniform sampler2D uMaskMap;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uPulse;
  uniform float uBullGlowMult;
  uniform vec3 uBullGlowColor;
  uniform vec3 uTextGlowColor;

  varying vec2 vUv;

  void main() {
    vec4 mask = texture2D(uMaskMap, vUv);
    float bullsMask = mask.r * uBullGlowMult;
    float textMask = mask.g;
    float totalMask = max(bullsMask, textMask);

    if (totalMask < 0.05) discard;

    // Traveling luminous energy wave across ONLY the 2 bulls and typography
    float sweep = 0.5 + 0.5 * sin(vUv.y * 10.0 - uTime * 3.8);
    float shimmer = 0.8 + 0.2 * sin(uTime * 5.2 + vUv.x * 8.0);
    float intensity = (0.7 + 0.3 * uPulse + 0.3 * sweep) * shimmer;

    vec3 bullCol = mix(uBullGlowColor, vec3(1.0, 0.9, 0.45), 0.35 * sweep + 0.25 * uPulse);
    vec3 textCol = mix(uTextGlowColor, vec3(0.8, 0.98, 1.0), 0.4 * sweep + 0.25 * uPulse);

    vec3 finalColor = mix(textCol, bullCol, smoothstep(0.1, 0.6, bullsMask)) * intensity * 1.5;
    float alpha = clamp(totalMask * (0.78 + 0.22 * uPulse) * uOpacity, 0.0, 1.0);

    if (alpha < 0.02) discard;
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

/**
 * Isolates and illuminates ONLY the twin Red Bull emblems and Thai/English typography
 * directly over the tracked physical can using a pre-extracted RGBA mask (zero background glow).
 */
export class LabelGlowEffect {
  public readonly group = new THREE.Group();
  private readonly geometry: THREE.CylinderGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly texture: THREE.Texture;
  private readonly mesh: THREE.Mesh;

  constructor(maskTextureUrl = '/targets/redbull-250ml/redbull-250ml_mask.png') {
    this.group.name = 'LabelGlowEffect';

    const loader = new THREE.TextureLoader();
    this.texture = loader.load(maskTextureUrl);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;

    // Curved cylindrical arc matching the physical 250ml can (radius ~0.503 in target units)
    // so glowing text and bulls hug the round surface of the can instead of floating flat.
    const canRadius = 0.503;
    const thetaLength = 1.683;
    this.geometry = new THREE.CylinderGeometry(
      canRadius,
      canRadius,
      1.0,
      28,
      1,
      true,
      -thetaLength / 2,
      thetaLength,
    );
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uMaskMap: { value: this.texture },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uPulse: { value: 0 },
        uBullGlowMult: { value: 1.0 },
        uBullGlowColor: { value: new THREE.Color(1.0, 0.25, 0.12) },
        uTextGlowColor: { value: new THREE.Color(0.15, 0.78, 1.0) },
      },
      vertexShader: LABEL_GLOW_VERTEX,
      fragmentShader: LABEL_GLOW_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    // Cylinder center is at z = -canRadius + 0.008 so its frontmost surface sits right on the can
    this.mesh.position.set(0, 0, -canRadius + 0.008);
    this.group.add(this.mesh);
  }

  public update(
    elapsed: number,
    masterOpacity: number,
    glowStrength: number,
    pulse: number,
    bullGlowMult = 1.0,
  ): void {
    const effective = masterOpacity * glowStrength;
    this.group.visible = effective > 0.01;
    if (!this.group.visible) return;

    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uOpacity.value = effective;
    this.material.uniforms.uPulse.value = pulse;
    this.material.uniforms.uBullGlowMult.value = bullGlowMult;
  }

  public dispose(): void {
    this.texture.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
