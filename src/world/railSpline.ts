import * as THREE from "three";
import type { TrackId } from "../types";
import { CORRIDOR_LENGTH_M } from "../data/bourkeCorridor";

export interface RailPose {
  position: THREE.Vector3;
  heading: number; // radians, 0 = +Z eastbound
  tangent: THREE.Vector3;
}

// Track lateral offsets from Bourke St centerline (X = 0)
// Eastbound tram runs on the left side of the road in Australia (-X = North side, Wait: facing +Z eastbound, left is +X! Let's check Three.js right-handed coords.)
// In Three.js right-handed coordinates:
//   +Y = up, +Z = forward (East along Bourke St).
//   Facing +Z: Left is +X, Right is -X.
//   In Australia (left-hand traffic), Eastbound trams run on the LEFT (+X = +2.15 m),
//   Westbound trams run on the RIGHT (-X = -2.15 m).
export const EASTBOUND_X = 2.15;
export const WESTBOUND_X = -2.15;

// Swanston-Russell bypass turnout: starts at z = 1215m, swings onto parallel bypass track at X = +6.2m around broken-down tram at z = 1285m, rejoins at z = 1365m.
export const BYPASS_START_Z = 1215;
export const BYPASS_END_Z = 1365;
export const BYPASS_PEAK_X = 6.35;

export class BourkeRailSpline {
  private readonly eastCurve: THREE.CatmullRomCurve3;
  private readonly westCurve: THREE.CatmullRomCurve3;
  private readonly bypassCurve: THREE.CatmullRomCurve3;

  constructor() {
    // Gentle authentic Bourke St longitudinal profile (subtle climb toward Parliament Hill)
    const eastPts: THREE.Vector3[] = [];
    const westPts: THREE.Vector3[] = [];
    for (let z = 0; z <= CORRIDOR_LENGTH_M + 40; z += 50) {
      const y = this.elevationAt(z);
      eastPts.push(new THREE.Vector3(EASTBOUND_X, y, z));
      westPts.push(new THREE.Vector3(WESTBOUND_X, y, z));
    }
    this.eastCurve = new THREE.CatmullRomCurve3(eastPts, false, "centripetal");
    this.westCurve = new THREE.CatmullRomCurve3(westPts, false, "centripetal");

    // Bypass loop around the broken-down tram between Swanston St (1205m) and Russell St (1415m)
    const bypassPts: THREE.Vector3[] = [
      new THREE.Vector3(EASTBOUND_X, this.elevationAt(BYPASS_START_Z), BYPASS_START_Z),
      new THREE.Vector3(EASTBOUND_X + 1.4, this.elevationAt(1235), 1235),
      new THREE.Vector3(BYPASS_PEAK_X, this.elevationAt(1260), 1260),
      new THREE.Vector3(BYPASS_PEAK_X, this.elevationAt(1290), 1290),
      new THREE.Vector3(BYPASS_PEAK_X, this.elevationAt(1320), 1320),
      new THREE.Vector3(EASTBOUND_X + 1.4, this.elevationAt(1345), 1345),
      new THREE.Vector3(EASTBOUND_X, this.elevationAt(BYPASS_END_Z), BYPASS_END_Z)
    ];
    this.bypassCurve = new THREE.CatmullRomCurve3(bypassPts, false, "centripetal");
  }

  public elevationAt(z: number): number {
    // Subtle Melbourne CBD topography: slight dip at Elizabeth St creek valley (~975m), rise up Parliament Hill (1500..1850m)
    const dip = -0.35 * Math.exp(-Math.pow((z - 975) / 220, 2));
    const hill = z > 1350 ? ((z - 1350) / 500) * 2.2 : 0;
    return dip + hill;
  }

  public getPoseAt(distanceMeters: number, trackId: TrackId = "eastbound"): RailPose {
    const z = THREE.MathUtils.clamp(distanceMeters, 0, CORRIDOR_LENGTH_M + 20);

    if (trackId === "bypass" && z >= BYPASS_START_Z && z <= BYPASS_END_Z) {
      const t = THREE.MathUtils.clamp((z - BYPASS_START_Z) / (BYPASS_END_Z - BYPASS_START_Z), 0, 1);
      const pos = this.bypassCurve.getPointAt(t);
      const tan = this.bypassCurve.getTangentAt(t).normalize();
      const heading = Math.atan2(tan.x, tan.z);
      return { position: pos, heading, tangent: tan };
    }

    const totalLen = CORRIDOR_LENGTH_M + 40;
    const u = THREE.MathUtils.clamp(z / totalLen, 0, 1);
    const curve = trackId === "westbound" ? this.westCurve : this.eastCurve;
    const pos = curve.getPointAt(u);
    const tan = curve.getTangentAt(u).normalize();
    if (trackId === "westbound") {
      tan.negate();
    }
    const heading = Math.atan2(tan.x, tan.z);
    return { position: pos, heading, tangent: tan };
  }

  public sampleTrackPoints(trackId: TrackId, stepMeters = 8): THREE.Vector3[] {
    const pts: THREE.Vector3[] = [];
    if (trackId === "bypass") {
      for (let z = BYPASS_START_Z; z <= BYPASS_END_Z; z += 4) {
        pts.push(this.getPoseAt(z, "bypass").position);
      }
      return pts;
    }
    for (let z = 0; z <= CORRIDOR_LENGTH_M + 20; z += stepMeters) {
      pts.push(this.getPoseAt(z, trackId).position);
    }
    return pts;
  }
}
