import * as THREE from "three";
import type { CameraMode } from "../types";

const DEG = Math.PI / 180;
const TWO_PI = Math.PI * 2;

// Chase orbit limits
export const CHASE_MIN_PITCH = 5 * DEG;
export const CHASE_MAX_PITCH = 75 * DEG;
export const CHASE_MIN_DIST = 7;
export const CHASE_MAX_DIST = 28;
const CHASE_DEFAULT_PITCH = 8 * DEG;
const CHASE_DEFAULT_DIST = 27;

// Cab free-look limits
export const CAB_MIN_PITCH = -35 * DEG;
export const CAB_MAX_PITCH = 45 * DEG;
const CAB_DEFAULT_PITCH = -2 * DEG;

const clamp = THREE.MathUtils.clamp;

/**
 * Smooth 360° mouse / touch look-around for both Chase (orbit) and Cab (free-look) views.
 * Listens only on the WebGL canvas so HUD clicks never start a camera drag.
 */
export class LookAroundCamera {
  // Chase orbit (relative to tram heading; 0 = behind the tram looking forward)
  private chaseYaw = 0;
  private chaseYawT = 0;
  private chasePitch = CHASE_DEFAULT_PITCH;
  private chasePitchT = CHASE_DEFAULT_PITCH;
  private chaseDist = CHASE_DEFAULT_DIST;
  private chaseDistT = CHASE_DEFAULT_DIST;

  // Cab head (relative to tram heading; 0 = straight ahead)
  private cabYaw = 0;
  private cabYawT = 0;
  private cabPitch = CAB_DEFAULT_PITCH;
  private cabPitchT = CAB_DEFAULT_PITCH;

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private dragging = false;
  private pinchDist = 0;
  private mode: CameraMode = "chase";
  private camInitialized = false;
  private lastMode: CameraMode | null = null;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpCenter = new THREE.Vector3();

  constructor(private readonly canvas: HTMLCanvasElement) {
    canvas.style.cursor = "grab";
    canvas.style.touchAction = "none";

    canvas.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    canvas.addEventListener("pointermove", (e) => this.onPointerMove(e));
    canvas.addEventListener("pointerup", (e) => this.onPointerUp(e));
    canvas.addEventListener("pointercancel", (e) => this.onPointerUp(e));
    canvas.addEventListener("lostpointercapture", (e) => this.onPointerUp(e));
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (this.mode !== "chase") return;
        const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        this.chaseDistT = clamp(this.chaseDistT * Math.exp(dy * 0.0012), CHASE_MIN_DIST, CHASE_MAX_DIST);
      },
      { passive: false }
    );
    canvas.addEventListener("dblclick", (e) => {
      e.preventDefault();
      this.recenter();
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  public setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  /** Smoothly return the current view to its default forward framing. */
  public recenter(): void {
    // Snap the accumulated target to the nearest equivalent forward angle so we never unwind many turns
    if (this.mode === "cab") {
      this.cabYawT = 0;
      this.cabYaw = this.cabYaw - Math.round(this.cabYaw / TWO_PI) * TWO_PI;
      this.cabPitchT = CAB_DEFAULT_PITCH;
    } else {
      this.chaseYaw = this.chaseYaw - Math.round(this.chaseYaw / TWO_PI) * TWO_PI;
      this.chaseYawT = 0;
      this.chasePitchT = CHASE_DEFAULT_PITCH;
      this.chaseDistT = CHASE_DEFAULT_DIST;
    }
  }

  public getState() {
    return {
      mode: this.mode,
      dragging: this.dragging,
      chaseYaw: this.chaseYaw,
      chaseYawTarget: this.chaseYawT,
      chasePitch: this.chasePitch,
      chaseDistance: this.chaseDist,
      cabYaw: this.cabYaw,
      cabYawTarget: this.cabYawT,
      cabPitch: this.cabPitch
    };
  }

  /** 0..1 opacity for the front windshield/wiper overlay: fades out as the driver looks away from straight ahead. */
  public getCabOverlayOpacity(): number {
    const wrapped = Math.abs(this.cabYaw - Math.round(this.cabYaw / TWO_PI) * TWO_PI);
    const fadeStart = 35 * DEG;
    const fadeEnd = 80 * DEG;
    return clamp(1 - (wrapped - fadeStart) / (fadeEnd - fadeStart), 0, 1);
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (this.pointers.size === 1) {
      this.dragging = true;
      this.canvas.style.cursor = "grabbing";
    } else if (this.pointers.size === 2) {
      this.pinchDist = this.currentPinchDistance();
    }
    e.preventDefault();
  }

  private onPointerMove(e: PointerEvent): void {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;

    if (this.pointers.size >= 2) {
      const d = this.currentPinchDistance();
      if (this.pinchDist > 0 && d > 0 && this.mode === "chase") {
        this.chaseDistT = clamp(this.chaseDistT * (this.pinchDist / d), CHASE_MIN_DIST, CHASE_MAX_DIST);
      }
      this.pinchDist = d;
      return;
    }
    if (!this.dragging) return;

    const sens = e.pointerType === "touch" ? 0.0062 : 0.0052;
    if (this.mode === "cab") {
      // Drag right -> look right; drag up -> look up
      this.cabYawT -= dx * sens;
      this.cabPitchT = clamp(this.cabPitchT - dy * sens, CAB_MIN_PITCH, CAB_MAX_PITCH);
    } else {
      // Grab-style orbit: drag right swings camera around to the tram's right side
      this.chaseYawT -= dx * sens;
      this.chasePitchT = clamp(this.chasePitchT + dy * sens, CHASE_MIN_PITCH, CHASE_MAX_PITCH);
    }
  }

  private onPointerUp(e: PointerEvent): void {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinchDist = 0;
    if (this.pointers.size === 0) {
      this.dragging = false;
      this.canvas.style.cursor = "grab";
    }
  }

  private currentPinchDistance(): number {
    const pts = Array.from(this.pointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  private smooth(current: number, target: number, dt: number, lambda = 14): number {
    return current + (target - current) * (1 - Math.exp(-lambda * dt));
  }

  /**
   * Update and apply the camera for this frame.
   * @param tramPos world position of tram origin (on rails)
   * @param heading tram heading (radians)
   * @param length tram length in meters
   */
  public update(
    camera: THREE.PerspectiveCamera,
    dt: number,
    mode: CameraMode,
    tramPos: THREE.Vector3,
    heading: number,
    length: number
  ): void {
    this.mode = mode;
    const modeChanged = this.lastMode !== mode;
    this.lastMode = mode;

    const fwdX = Math.sin(heading);
    const fwdZ = Math.cos(heading);

    if (mode === "cab") {
      this.cabYaw = this.smooth(this.cabYaw, this.cabYawT, dt, 16);
      this.cabPitch = this.smooth(this.cabPitch, this.cabPitchT, dt, 16);

      const nose = length * 0.48;
      camera.position.set(tramPos.x + fwdX * nose, tramPos.y + 2.35, tramPos.z + fwdZ * nose);

      const yaw = heading + this.cabYaw;
      const cp = Math.cos(this.cabPitch);
      this.tmpLook.set(
        camera.position.x + Math.sin(yaw) * cp * 30,
        camera.position.y + Math.sin(this.cabPitch) * 30,
        camera.position.z + Math.cos(yaw) * cp * 30
      );
      camera.up.set(0, 1, 0);
      camera.lookAt(this.tmpLook);
      this.camInitialized = true;
      return;
    }

    // Chase orbit
    this.chaseYaw = this.smooth(this.chaseYaw, this.chaseYawT, dt, 14);
    this.chasePitch = this.smooth(this.chasePitch, this.chasePitchT, dt, 14);
    this.chaseDist = this.smooth(this.chaseDist, this.chaseDistT, dt, 10);

    const center = this.tmpCenter.set(tramPos.x, tramPos.y + 2.0, tramPos.z);
    const orbitYaw = heading + this.chaseYaw;
    const horiz = Math.cos(this.chasePitch) * this.chaseDist;
    this.tmpPos.set(
      center.x - Math.sin(orbitYaw) * horiz,
      center.y + Math.sin(this.chasePitch) * this.chaseDist,
      center.z - Math.cos(orbitYaw) * horiz
    );
    // Keep camera above the street surface
    this.tmpPos.y = Math.max(this.tmpPos.y, tramPos.y + 1.2);

    if (!this.camInitialized || modeChanged) {
      camera.position.copy(this.tmpPos);
      this.camInitialized = true;
    } else {
      // Gentle positional follow so the orbit tracks the moving tram without jitter
      camera.position.lerp(this.tmpPos, 1 - Math.exp(-12 * dt));
    }
    camera.up.set(0, 1, 0);
    // Default framing (behind, yaw ~0) aims slightly ahead of the tram so it sits nicely in the lower frame;
    // as the orbit swings to the sides/front the aim recenters on the tram itself.
    const wrappedYaw = this.chaseYaw - Math.round(this.chaseYaw / TWO_PI) * TWO_PI;
    const behindness = Math.max(0, Math.cos(wrappedYaw));
    const ahead = 7 * behindness * behindness;
    this.tmpLook.set(center.x + Math.sin(heading) * ahead, center.y, center.z + Math.cos(heading) * ahead);
    camera.lookAt(this.tmpLook);
  }
}
