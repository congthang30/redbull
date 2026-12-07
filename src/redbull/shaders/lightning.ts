import * as THREE from 'three';

export function createLightningMaterial(
  coreColor: THREE.Color,
  highlightColor: THREE.Color,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uCoreColor: { value: coreColor.clone() },
      uHighlightColor: { value: highlightColor.clone() },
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
      uniform vec3 uCoreColor;
      uniform vec3 uHighlightColor;

      varying vec2 vUv;

      void main() {
        float flicker = 0.72 + 0.28 * sin(uTime * 55.0 + vUv.x * 20.0);
        float edgeFade = smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
        vec3 col = mix(uHighlightColor, uCoreColor, 0.6 + 0.4 * flicker);
        float alpha = edgeFade * flicker * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
