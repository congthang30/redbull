import * as THREE from 'three';

export function createShockwaveMaterial(
  goldColor: THREE.Color,
  blueColor: THREE.Color,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uOpacity: { value: 0 },
      uGoldColor: { value: goldColor.clone() },
      uBlueColor: { value: blueColor.clone() },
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
      uniform float uProgress;
      uniform float uOpacity;
      uniform vec3 uGoldColor;
      uniform vec3 uBlueColor;

      varying vec2 vUv;

      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float dist = length(centered);
        if (dist > 1.0) discard;

        float angle = atan(centered.y, centered.x);
        float ripple = 0.018 * sin(angle * 10.0 - uTime * 8.0);
        float radius = clamp(uProgress, 0.0, 1.0);
        float ring = exp(-pow((dist - radius + ripple) * 14.0, 2.0));
        float innerGlow = exp(-pow((dist - radius * 0.72) * 8.0, 2.0)) * 0.45;

        float fadeOut = (1.0 - smoothstep(0.65, 1.0, uProgress)) * smoothstep(0.0, 0.08, uProgress);
        vec3 col = mix(uBlueColor, uGoldColor, ring);

        float alpha = (ring + innerGlow) * fadeOut * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}
