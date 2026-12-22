import * as THREE from "three";
import "./style.css";
import { BourkeRailSpline } from "./world/railSpline";
import { BourkeWorld } from "./world/bourkeWorld";
import { createTramMesh, type TramMeshRig } from "./world/tramModels";
import { TramAudio } from "./audio/tramAudio";
import { TramSimulation } from "./sim/simulation";
import { TramHud } from "./ui/hud";
import { TRAM_SPECS } from "./data/bourkeCorridor";
import type { TramClassId } from "./types";
import { LookAroundCamera } from "./sim/lookCamera";

const canvas = document.getElementById("scene-canvas") as HTMLCanvasElement;
const hudRoot = document.getElementById("hud-root") as HTMLElement;

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance",
  preserveDrawingBuffer: true
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 650);

const spline = new BourkeRailSpline();
const world = new BourkeWorld(scene, spline);
const audio = new TramAudio();
const sim = new TramSimulation(audio, world.osmSource);

let playerTram: TramMeshRig = createTramMesh(sim.tramClass);
scene.add(playerTram.root);

function swapTramModel(cls: TramClassId): void {
  if (playerTram.tramClass === cls) return;
  scene.remove(playerTram.root);
  playerTram.dispose();
  playerTram = createTramMesh(cls);
  scene.add(playerTram.root);
}

const hud = new TramHud(hudRoot, {
  onSelectTram: (cls) => {
    sim.setTramClass(cls);
    swapTramModel(cls);
  },
  onToggleCamera: () => sim.toggleCamera(),
  onToggleRideAlong: () => sim.toggleRideAlong(),
  onThrottle: (delta) => sim.adjustThrottle(delta),
  onEmergencyBrake: () => sim.emergencyBrake(),
  onToggleDoors: () => sim.toggleDoors(),
  onBell: () => sim.ringBell(),
  onHorn: () => sim.soundHorn(),
  onWipers: () => sim.toggleWipers(),
  onFlipPoints: () => sim.flipTrackPoints(),
  onRestart: () => sim.resetShift(),
  onTriggerRain: () => sim.triggerSuddenRain(),
  onTriggerCrowd: () => sim.triggerCrowdSurge(),
  onTriggerDiversion: () => sim.triggerDiversion(),
  onToggleMute: () => audio.toggleMute()
});

// Keyboard controls
window.addEventListener("keydown", (e) => {
  if (e.repeat && !["KeyW", "KeyS", "ArrowUp", "ArrowDown"].includes(e.code)) return;
  switch (e.code) {
    case "KeyW":
    case "ArrowUp":
      sim.adjustThrottle(1);
      break;
    case "KeyS":
    case "ArrowDown":
      sim.adjustThrottle(-1);
      break;
    case "Space":
      e.preventDefault();
      sim.emergencyBrake();
      break;
    case "Digit1":
      sim.setSpeedHold(10);
      break;
    case "Digit2":
      sim.setSpeedHold(20);
      break;
    case "Digit3":
      sim.setSpeedHold(30);
      break;
    case "Digit4":
      sim.setSpeedHold(40);
      break;
    case "Digit0":
      sim.setSpeedHold(null);
      break;
    case "KeyO":
    case "KeyD":
      sim.toggleDoors();
      break;
    case "KeyB":
      sim.ringBell();
      break;
    case "KeyH":
      sim.soundHorn();
      break;
    case "KeyG":
      sim.toggleCamera();
      break;
    case "KeyL":
      sim.toggleRideAlong();
      break;
    case "KeyV":
      sim.toggleWipers();
      break;
    case "KeyX":
      sim.flipTrackPoints();
      break;
    case "KeyR":
      sim.resetShift();
      break;
    case "KeyC":
      lookCam.setMode(sim.cameraMode);
      lookCam.recenter();
      break;
  }
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const lookCam = new LookAroundCamera(canvas);
const cabOverlayEl = () => document.getElementById("cab-overlay");

let lastTime = performance.now();

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  sim.step(dt);

  const pose = spline.getPoseAt(sim.distanceMeters, sim.trackId);
  playerTram.root.position.copy(pose.position);
  playerTram.root.rotation.y = pose.heading;
  playerTram.setDoorOpen(sim.doorProgress);
  playerTram.setBraking(sim.throttleNotch < 0 || sim.speedMs < 0.2);

  // Hide exterior tram mesh slightly in cab view so windshield is unobstructed
  playerTram.root.visible = sim.cameraMode === "chase";

  const spec = TRAM_SPECS[sim.tramClass];
  lookCam.update(camera, dt, sim.cameraMode, pose.position, pose.heading, spec.lengthMeters);

  // Fade the front windshield / wiper overlay when the driver looks away from straight ahead
  const overlay = cabOverlayEl();
  if (overlay && sim.cameraMode === "cab") {
    const op = lookCam.getCabOverlayOpacity();
    overlay.style.opacity = op.toFixed(3);
    overlay.style.visibility = op <= 0.01 ? "hidden" : "visible";
  }

  world.update(dt, sim.elapsedSec, sim.distanceMeters, sim.chaos, sim.hazards);
  hud.update(sim.getSnapshot(), dt);
  renderer.render(scene, camera);
}

// Expose deterministic inspection handle for automated testing
(window as unknown as Record<string, unknown>).__TRAM_SIM__ = {
  sim,
  lookCam,
  getSnapshot: () => sim.getSnapshot(),
  getLookState: () => lookCam.getState(),
  setTramClass: (cls: TramClassId) => {
    sim.setTramClass(cls);
    swapTramModel(cls);
  }
};

requestAnimationFrame(animate);
