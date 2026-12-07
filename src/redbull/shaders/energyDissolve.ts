import * as THREE from 'three';

export function createEnergyDissolveMaterial(
  baseColor: THREE.Color,
  edgeColor: THREE.Color,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDissolve: { value: 1.0 }, // 1.0 = fully dissolved, 0.0 = solid energy
      uOpacity: { value: 0.0 },
      uBaseColor: { value: baseColor.clone() },
      uEdgeColor: { value: edgeColor.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;

      void main() {
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDissolve;
      uniform float uOpacity;
      uniform vec3 uBaseColor;
      uniform vec3 uEdgeColor;

      varying vec3 vLocalPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      void main() {
        float n = noise(vLocalPos * 14.0 + vec3(0.0, uTime * 1.2, 0.0));
        if (n < uDissolve) discard;

        float edge = 1.0 - smoothstep(uDissolve, uDissolve + 0.14, n);
        float ndotv = abs(dot(normalize(vNormalWorld), normalize(vViewDir)));
        float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), 1.7);

        vec3 col = mix(uBaseColor, uEdgeColor, clamp(edge + fresnel * 0.75, 0.0, 1.0)) * 1.45;
        float alpha = (0.78 + fresnel * 0.22) * uOpacity;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}
