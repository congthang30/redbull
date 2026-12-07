import * as THREE from 'three';

export interface CylinderDimensionsConfig {
  /** Measured physical can height in meters (105 mm) */
  heightM: number;
  /** Measured physical can radius in meters (33 mm) */
  radiusM: number;
  /** Measured physical circumference in meters (2 * PI * 0.033 = 0.20735 m) */
  circumferenceM: number;
  /** Physical height covered by the cropped label target in meters (~88 mm) */
  labelHeightM: number;
  /** Arc angle covered by the current target image in degrees */
  targetArcDeg: number;
  /** Local coordinate origin offset relative to 8th Wall's CYLINDER anchor */
  originOffset: THREE.Vector3;
}

export const REDBULL_CYLINDER_CONFIG: CylinderDimensionsConfig = {
  heightM: 0.105,
  radiusM: 0.033,
  circumferenceM: 0.20735,
  labelHeightM: 0.088,
  targetArcDeg: 160,
  originOffset: new THREE.Vector3(0, 0.02, 0),
};

/**
 * Physical 3D cylindrical coordinate model for the Red Bull 250ml can.
 * - Y: vertical axis along the cylinder (-height/2 .. +height/2)
 * - angleRad: angular position around Y (0 = front +Z face, +angle = right/+X)
 * - radialOffsetM: radial offset outward from the physical cylinder surface
 */
export class CylinderCoordinateModel {
  public readonly config: CylinderDimensionsConfig;
  /** Normalized radius in 8th Wall target units (where 1.0 unit = labelHeightM) */
  public readonly normalizedRadius: number;
  /** Normalized full can height in 8th Wall target units */
  public readonly normalizedHeight: number;

  constructor(config: CylinderDimensionsConfig = REDBULL_CYLINDER_CONFIG) {
    this.config = config;
    this.normalizedRadius = config.radiusM / config.labelHeightM;
    this.normalizedHeight = config.heightM / config.labelHeightM;
  }

  /**
   * Converts cylindrical coordinates (angleRad, yNorm in [-0.5..0.5], radialOffsetM)
   * into local 3D Cartesian coordinates in the cylinder's normalized frame.
   */
  public cylindricalToLocal(
    angleRad: number,
    yNorm: number,
    radialOffsetM: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    const r = this.normalizedRadius + radialOffsetM / this.config.labelHeightM;
    const x = Math.sin(angleRad) * r;
    const z = Math.cos(angleRad) * r;
    const y = yNorm * this.normalizedHeight;
    return out.set(x, y, z);
  }

  /**
   * Attaches and orients a 3D Object3D onto the cylindrical surface facing outward.
   */
  public placeOnSurface(
    obj: THREE.Object3D,
    angleRad: number,
    yNorm: number,
    radialOffsetM = 0,
  ): void {
    this.cylindricalToLocal(angleRad, yNorm, radialOffsetM, obj.position);
    obj.rotation.set(0, angleRad, 0);
  }
}
