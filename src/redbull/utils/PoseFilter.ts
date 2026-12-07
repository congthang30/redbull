import * as THREE from 'three';

function smoothingFactor(dt: number, cutoffHz: number): number {
  const r = 2 * Math.PI * cutoffHz * dt;
  return r / (r + 1);
}

/**
 * Lightweight 1D One Euro Filter for jitter-free, low-latency tracking.
 */
export class OneEuroScalar {
  private prevRaw = 0;
  private prevFiltered = 0;
  private prevDeriv = 0;
  private initialized = false;

  constructor(
    private readonly minCutoff: number,
    private readonly beta: number,
    private readonly dCutoff = 1.0
  ) {}

  public reset(value?: number): void {
    if (value !== undefined) {
      this.prevRaw = value;
      this.prevFiltered = value;
      this.prevDeriv = 0;
      this.initialized = true;
    } else {
      this.prevRaw = 0;
      this.prevFiltered = 0;
      this.prevDeriv = 0;
      this.initialized = false;
    }
  }

  public filter(value: number, dtSec: number): number {
    if (!this.initialized || dtSec <= 0) {
      this.prevRaw = value;
      this.prevFiltered = value;
      this.prevDeriv = 0;
      this.initialized = true;
      return value;
    }

    const dt = Math.max(1 / 240, Math.min(0.1, dtSec));
    const deriv = (value - this.prevRaw) / dt;
    const alphaD = smoothingFactor(dt, this.dCutoff);
    const filteredDeriv = this.prevDeriv + alphaD * (deriv - this.prevDeriv);

    const cutoff = this.minCutoff + this.beta * Math.abs(filteredDeriv);
    const alpha = smoothingFactor(dt, cutoff);
    const filtered = this.prevFiltered + alpha * (value - this.prevFiltered);

    this.prevRaw = value;
    this.prevFiltered = filtered;
    this.prevDeriv = filteredDeriv;
    return filtered;
  }
}

/**
 * Isotropic 3D One Euro Filter with zero per-frame heap allocations.
 * Uses 3D Euclidean speed magnitude for cutoff adaptation so diagonal motion
 * has uniform responsiveness without axis-dependent lag.
 */
export class OneEuroVec3 {
  private readonly prevRaw = new THREE.Vector3();
  private readonly prevFiltered = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private filteredSpeed = 0;
  private lastCutoffHz = 0;
  private initialized = false;

  constructor(
    private readonly minCutoff = 3.5,
    private readonly beta = 22.0,
    private readonly dCutoff = 4.0
  ) {
    this.lastCutoffHz = minCutoff;
  }

  public getLastCutoffHz(): number {
    return this.lastCutoffHz;
  }

  public getVelocityInto(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.velocity);
  }

  public reset(v?: THREE.Vector3): void {
    if (v) {
      this.prevRaw.copy(v);
      this.prevFiltered.copy(v);
      this.velocity.set(0, 0, 0);
      this.filteredSpeed = 0;
      this.lastCutoffHz = this.minCutoff;
      this.initialized = true;
    } else {
      this.prevRaw.set(0, 0, 0);
      this.prevFiltered.set(0, 0, 0);
      this.velocity.set(0, 0, 0);
      this.filteredSpeed = 0;
      this.lastCutoffHz = this.minCutoff;
      this.initialized = false;
    }
  }

  public filterInto(raw: THREE.Vector3, dtSec: number, out: THREE.Vector3): THREE.Vector3 {
    if (!this.initialized || dtSec <= 0) {
      this.prevRaw.copy(raw);
      this.prevFiltered.copy(raw);
      this.velocity.set(0, 0, 0);
      this.filteredSpeed = 0;
      this.lastCutoffHz = this.minCutoff;
      this.initialized = true;
      return out.copy(raw);
    }

    const dt = Math.max(1 / 240, Math.min(0.1, dtSec));
    const dx = raw.x - this.prevRaw.x;
    const dy = raw.y - this.prevRaw.y;
    const dz = raw.z - this.prevRaw.z;
    const speed = Math.sqrt(dx * dx + dy * dy + dz * dz) / dt;

    const alphaD = smoothingFactor(dt, this.dCutoff);
    this.filteredSpeed = this.filteredSpeed + alphaD * (speed - this.filteredSpeed);
    this.velocity.set(
      this.velocity.x + alphaD * (dx / dt - this.velocity.x),
      this.velocity.y + alphaD * (dy / dt - this.velocity.y),
      this.velocity.z + alphaD * (dz / dt - this.velocity.z)
    );

    const cutoff = this.minCutoff + this.beta * this.filteredSpeed;
    this.lastCutoffHz = cutoff;
    const alpha = smoothingFactor(dt, cutoff);

    this.prevFiltered.lerp(raw, alpha);
    this.prevRaw.copy(raw);
    return out.copy(this.prevFiltered);
  }
}

/**
 * Velocity-adaptive shortest-path quaternion filter with smoothed angular velocity.
 */
export class AdaptiveQuatFilter {
  private readonly current = new THREE.Quaternion();
  private readonly prevRaw = new THREE.Quaternion();
  private readonly aligned = new THREE.Quaternion();
  private filteredAngVel = 0;
  private lastCutoffHz = 0;
  private initialized = false;

  constructor(
    private readonly minCutoffHz = 4.0,
    private readonly speedGain = 10.0,
    private readonly dCutoff = 4.0
  ) {
    this.lastCutoffHz = minCutoffHz;
  }

  public getLastCutoffHz(): number {
    return this.lastCutoffHz;
  }

  public getLastAngVel(): number {
    return this.filteredAngVel;
  }

  public reset(q?: THREE.Quaternion): void {
    if (q) {
      this.current.copy(q).normalize();
      this.prevRaw.copy(this.current);
      this.filteredAngVel = 0;
      this.initialized = true;
    } else {
      this.current.identity();
      this.prevRaw.identity();
      this.filteredAngVel = 0;
      this.initialized = false;
    }
  }

  public filterInto(raw: THREE.Quaternion, dtSec: number, out: THREE.Quaternion): THREE.Quaternion {
    if (!this.initialized || dtSec <= 0) {
      this.current.copy(raw).normalize();
      this.prevRaw.copy(this.current);
      this.filteredAngVel = 0;
      this.initialized = true;
      return out.copy(this.current);
    }

    const dt = Math.max(1 / 240, Math.min(0.1, dtSec));
    this.aligned.copy(raw).normalize();
    if (this.current.dot(this.aligned) < 0) {
      this.aligned.set(-this.aligned.x, -this.aligned.y, -this.aligned.z, -this.aligned.w);
    }

    // Measure raw angular speed relative to previous raw sample (prevents filter lag feedback)
    if (this.prevRaw.dot(this.aligned) < 0) {
      this.prevRaw.set(-this.prevRaw.x, -this.prevRaw.y, -this.prevRaw.z, -this.prevRaw.w);
    }
    const rawAngle = this.prevRaw.angleTo(this.aligned);
    const rawAngVel = rawAngle / dt;

    const alphaD = smoothingFactor(dt, this.dCutoff);
    this.filteredAngVel = this.filteredAngVel + alphaD * (rawAngVel - this.filteredAngVel);

    const cutoff = this.minCutoffHz + this.speedGain * this.filteredAngVel;
    this.lastCutoffHz = cutoff;
    const alpha = smoothingFactor(dt, cutoff);

    this.current.slerp(this.aligned, alpha).normalize();
    this.prevRaw.copy(this.aligned);
    return out.copy(this.current);
  }
}
