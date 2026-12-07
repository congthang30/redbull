import * as THREE from 'three';
import { CylinderCoordinateModel } from './CylinderCoordinateModel';

/**
 * Debug-only 3D visualization for cylinder tracking verification:
 * 1. Wireframe cylinder matching physical Red Bull 250ml dimensions
 * 2. Center coordinate axes (X=Red, Y=Green, Z=Blue)
 * 3. Front-facing reference marker at angle = 0 (+Z) + 160-deg tracked arc highlight
 */
export class CylinderDebugView {
  public readonly root = new THREE.Group();
  public readonly cylinderGroup = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(model: CylinderCoordinateModel) {
    this.root.name = 'RedBullCylinderDebugRoot';
    this.root.visible = false;

    this.cylinderGroup.name = 'CylinderModelSpace';
    this.cylinderGroup.position.copy(model.config.originOffset);
    this.root.add(this.cylinderGroup);

    const r = model.normalizedRadius;
    const h = model.normalizedHeight;

    // 1. Wireframe cylinder matching physical can
    const cylGeo = new THREE.CylinderGeometry(r, r, h, 24, 6, true);
    const wireGeo = new THREE.WireframeGeometry(cylGeo);
    const wireMat = new THREE.LineBasicMaterial({
      color: 0x00e5ff,
      transparent: true,
      opacity: 0.78,
    });
    const wireframe = new THREE.LineSegments(wireGeo, wireMat);
    this.cylinderGroup.add(wireframe);
    this.geometries.push(cylGeo, wireGeo);
    this.materials.push(wireMat);

    // Top & bottom rim rings
    const rimGeo = new THREE.RingGeometry(r * 0.98, r * 1.02, 32);
    const rimMat = new THREE.MeshBasicMaterial({
      color: 0xffc700,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const topRim = new THREE.Mesh(rimGeo, rimMat);
    topRim.rotation.x = Math.PI / 2;
    topRim.position.y = h / 2;
    const botRim = new THREE.Mesh(rimGeo, rimMat);
    botRim.rotation.x = Math.PI / 2;
    botRim.position.y = -h / 2;
    this.cylinderGroup.add(topRim, botRim);
    this.geometries.push(rimGeo);
    this.materials.push(rimMat);

    // 2. Center coordinate axes
    const axes = new THREE.AxesHelper(r * 1.6);
    this.cylinderGroup.add(axes);

    // 3. Front-facing reference marker (angle = 0, +Z surface)
    const markerGroup = new THREE.Group();
    const coneGeo = new THREE.ConeGeometry(0.045, 0.14, 12);
    const coneMat = new THREE.MeshBasicMaterial({ color: 0x2ef29b });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.rotation.x = Math.PI / 2;
    cone.position.z = 0.07;

    const ringGeo = new THREE.RingGeometry(0.055, 0.075, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x2ef29b,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    markerGroup.add(cone, ring);

    model.placeOnSurface(markerGroup, 0, 0, 0.002);
    this.cylinderGroup.add(markerGroup);
    this.geometries.push(coneGeo, ringGeo);
    this.materials.push(coneMat, ringMat);

    // 4. Target arc highlight showing the active 160-deg front region
    const arcRad = THREE.MathUtils.degToRad(model.config.targetArcDeg);
    const arcGeo = new THREE.CylinderGeometry(
      r * 1.008,
      r * 1.008,
      h * 0.84,
      20,
      1,
      true,
      -arcRad / 2,
      arcRad,
    );
    const arcMat = new THREE.MeshBasicMaterial({
      color: 0xffc700,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const arcMesh = new THREE.Mesh(arcGeo, arcMat);
    this.cylinderGroup.add(arcMesh);
    this.geometries.push(arcGeo);
    this.materials.push(arcMat);
  }

  public dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
