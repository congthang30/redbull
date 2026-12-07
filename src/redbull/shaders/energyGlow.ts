import * as THREE from 'three';

const NOISE_GLSL = /* glsl */ `
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3D(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);

    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);

    float nxy0 = mix(nx00, nx10, f.y);
    float nxy1 = mix(nx01, nx11, f.y);

    return mix(nxy0, nxy1, f.z);
  }
`;

export function createFresnelAuraMaterial(
  primaryColor: THREE.Color,
  secondaryColor: THREE.Color,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uPulse: { value: 0 },
      uPrimaryColor: { value: primaryColor.clone() },
      uSecondaryColor: { value: secondaryColor.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying vec3 vLocalPos;

      void main() {
        vUv = uv;
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uPulse;
      uniform vec3 uPrimaryColor;
      uniform vec3 uSecondaryColor;

      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying vec3 vLocalPos;

      ${NOISE_GLSL}

      void main() {
        float ndotv = abs(dot(normalize(vNormalWorld), normalize(vViewDir)));
        // Fresnel rim: keep center transparent so physical can branding stays sharp
        float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), 2.4);

        float flow = noise3D(vec3(vLocalPos.x * 6.0, vLocalPos.y * 5.0 - uTime * 1.4, uTime * 0.6));
        float wave = 0.5 + 0.5 * sin(vLocalPos.y * 12.0 - uTime * 3.5 + flow * 4.0);

        vec3 col = mix(uSecondaryColor, uPrimaryColor, clamp(wave * 0.75 + fresnel * 0.35, 0.0, 1.0));
        col += vec3(1.0, 0.92, 0.65) * uPulse * 0.5;

        // Soft vertical fade at top & bottom caps
        float vFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
        float alpha = fresnel * (0.45 + 0.55 * flow) * vFade * uOpacity * (1.0 + uPulse * 0.6);

        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export function createHolographicScanMaterial(
  goldColor: THREE.Color,
  cyanColor: THREE.Color,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uScanProgress: { value: 0 },
      uGoldColor: { value: goldColor.clone() },
      uCyanColor: { value: cyanColor.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uScanProgress;
      uniform vec3 uGoldColor;
      uniform vec3 uCyanColor;

      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;

      void main() {
        float scanY = fract(uScanProgress);
        float dist = abs(vUv.y - scanY);
        float beam = exp(-dist * 28.0);
        float fineGrid = 0.5 + 0.5 * sin(vUv.y * 120.0 + uTime * 8.0);
        float ndotv = abs(dot(normalize(vNormalWorld), normalize(vViewDir)));
        float rim = pow(1.0 - clamp(ndotv, 0.0, 1.0), 1.6);

        vec3 col = mix(uCyanColor, uGoldColor, beam);
        float alpha = (beam * 0.85 + rim * 0.25 * fineGrid) * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.9));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export function createEnergyTrailMaterial(
  colorA: THREE.Color,
  colorB: THREE.Color,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uPulse: { value: 0 },
      uSpeed: { value: 1.0 },
      uColorA: { value: colorA.clone() },
      uColorB: { value: colorB.clone() },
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
      uniform float uSpeed;
      uniform vec3 uColorA;
      uniform vec3 uColorB;

      varying vec2 vUv;

      void main() {
        // Traveling plasma streaks along ring circumference (vUv.x)
        float t = uTime * uSpeed;
        float streak1 = pow(0.5 + 0.5 * sin((vUv.x * 6.2831853) * 2.0 - t * 3.2), 4.0);
        float streak2 = pow(0.5 + 0.5 * sin((vUv.x * 6.2831853) * 3.0 + t * 2.1), 6.0);
        float coreBand = exp(-pow((vUv.y - 0.5) * 3.6, 2.0));

        float energy = (0.28 + 0.72 * max(streak1, streak2)) * coreBand;
        vec3 col = mix(uColorA, uColorB, streak1);
        col += vec3(1.0, 0.95, 0.8) * (streak2 * 0.45 + uPulse * 0.6);

        float alpha = energy * uOpacity * (1.0 + uPulse * 0.5);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}
