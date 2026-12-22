import * as THREE from "three";
import buildingsJson from "../data/bourkeBuildings.json";
import {
  BOURKE_STOPS,
  CORRIDOR_LENGTH_M,
  CROSS_STREETS,
  TRAFFIC_SIGNALS,
  getSignalState
} from "../data/bourkeCorridor";
import {
  BourkeRailSpline,
  BYPASS_START_Z,
  EASTBOUND_X,
  WESTBOUND_X
} from "./railSpline";
import { createTramMesh, type TramMeshRig } from "./tramModels";
import type { ActiveHazard, BuildingDataset, BuildingStyle, ChaosEventState } from "../types";

const DATASET = buildingsJson as BuildingDataset;

export interface SignalVisual {
  id: string;
  proceedMat: THREE.MeshStandardMaterial;
  cautionMat: THREE.MeshStandardMaterial;
  stopMat: THREE.MeshStandardMaterial;
}

export class BourkeWorld {
  public readonly group = new THREE.Group();
  public readonly osmSource = DATASET.source;

  private readonly spline: BourkeRailSpline;
  private readonly skyColorSunny = new THREE.Color(0x8ec5ea);
  private readonly skyColorRain = new THREE.Color(0x475569);
  private readonly fogColorSunny = new THREE.Color(0xb8d8ef);
  private readonly fogColorRain = new THREE.Color(0x5b6b7c);

  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly scene: THREE.Scene;

  private readonly signalVisuals: SignalVisual[] = [];
  private readonly oncomingTrams: { rig: TramMeshRig; z: number; speed: number }[] = [];
  private readonly crowdMeshes: THREE.Group[] = [];

  // Diversion visuals: broken-down tram + glowing points arrow
  private readonly brokenTram: TramMeshRig;
  private readonly pointsArrow: THREE.Group;
  private readonly pointsArrowMat: THREE.MeshStandardMaterial;

  // Dynamic hazards pool
  private readonly hazardGroup = new THREE.Group();
  private readonly hazardMeshes = new Map<string, THREE.Object3D>();

  // 3D Rain particles
  private readonly rainPoints: THREE.Points;
  private readonly rainPositions: Float32Array;
  private readonly rainCount = 950;

  constructor(scene: THREE.Scene, spline: BourkeRailSpline) {
    this.scene = scene;
    this.spline = spline;

    scene.background = this.skyColorSunny.clone();
    scene.fog = new THREE.FogExp2(this.fogColorSunny.getHex(), 0.0022);

    this.hemiLight = new THREE.HemisphereLight(0xeef6ff, 0x475569, 0.95);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 1.45);
    this.sunLight.position.set(80, 140, 60);
    scene.add(this.sunLight);

    this.buildCorridorGroundAndTracks();
    this.buildInstancedBuildings();
    this.buildHeroLandmarks();
    this.buildOverheadCatenary();
    this.buildStopsAndSignals();
    this.buildStreetTrees();

    // Oncoming westbound trams
    const oncomingSpecs: Array<{ cls: "W8" | "B2" | "E"; z: number; speed: number }> = [
      { cls: "E", z: 420, speed: 8.5 },
      { cls: "W8", z: 1080, speed: 6.2 },
      { cls: "B2", z: 1620, speed: 8.0 }
    ];
    for (const item of oncomingSpecs) {
      const rig = createTramMesh(item.cls);
      this.group.add(rig.root);
      this.oncomingTrams.push({ rig, z: item.z, speed: item.speed });
    }

    // Broken-down tram for Track-Switch Diversion event (hidden until event active)
    this.brokenTram = createTramMesh("B2");
    this.brokenTram.root.visible = false;
    this.group.add(this.brokenTram.root);

    // Glowing track-points chevron at Swanston-Russell turnout
    this.pointsArrow = new THREE.Group();
    this.pointsArrowMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.8
    });
    const arrowCone = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.2, 4), this.pointsArrowMat);
    arrowCone.rotation.x = Math.PI / 2;
    this.pointsArrow.add(arrowCone);
    const arrowPole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, 3.2, 6),
      new THREE.MeshStandardMaterial({ color: 0x334155 })
    );
    arrowPole.position.y = -1.6;
    this.pointsArrow.add(arrowPole);
    this.pointsArrow.visible = false;
    this.group.add(this.pointsArrow);

    this.group.add(this.hazardGroup);

    // Rain particle field
    this.rainPositions = new Float32Array(this.rainCount * 3);
    for (let i = 0; i < this.rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 48;
      this.rainPositions[i * 3 + 1] = Math.random() * 26;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 85;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute("position", new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xcbd5e1,
      size: 0.24,
      transparent: true,
      opacity: 0.65
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = false;
    scene.add(this.rainPoints);

    scene.add(this.group);
  }

  private buildCorridorGroundAndTracks(): void {
    // Segmented ground plane following Bourke St elevation profile
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x333a44, roughness: 0.88 });
    const mallMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.78 });
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x56606d, roughness: 0.82 }); // Melbourne bluestone
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x3f4752, roughness: 0.95 });

    const segLen = 50;
    for (let z = -50; z < CORRIDOR_LENGTH_M + 100; z += segLen) {
      const zMid = z + segLen / 2;
      const y = this.spline.elevationAt(Math.max(0, Math.min(CORRIDOR_LENGTH_M, zMid)));
      const nextY = this.spline.elevationAt(Math.max(0, Math.min(CORRIDOR_LENGTH_M, z + segLen)));
      const prevY = this.spline.elevationAt(Math.max(0, Math.min(CORRIDOR_LENGTH_M, z)));
      const slope = Math.atan2(nextY - prevY, segLen);

      const isMall = zMid >= 910 && zMid <= 1225;
      const road = new THREE.Mesh(
        new THREE.BoxGeometry(16, 0.2, segLen + 0.5),
        isMall ? mallMat : roadMat
      );
      road.position.set(0, y - 0.1, zMid);
      road.rotation.x = -slope;
      this.group.add(road);

      // Bluestone sidewalks
      for (const side of [-1, 1]) {
        const sw = new THREE.Mesh(new THREE.BoxGeometry(8, 0.34, segLen + 0.5), sidewalkMat);
        sw.position.set(side * 12, y - 0.02, zMid);
        sw.rotation.x = -slope;
        this.group.add(sw);
      }

      // Outer CBD ground apron
      const apron = new THREE.Mesh(new THREE.BoxGeometry(320, 0.2, segLen + 0.5), groundMat);
      apron.position.set(0, y - 0.24, zMid);
      apron.rotation.x = -slope;
      this.group.add(apron);
    }

    // Cross-streets & zebra stripes
    const crossMat = new THREE.MeshStandardMaterial({ color: 0x2d333d, roughness: 0.9 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 });
    const yellowLineMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 });

    for (const cs of CROSS_STREETS) {
      const y = this.spline.elevationAt(cs.z);
      const crossRoad = new THREE.Mesh(new THREE.BoxGeometry(180, 0.22, 16), crossMat);
      crossRoad.position.set(0, y - 0.08, cs.z);
      this.group.add(crossRoad);

      // Pedestrian zebra markings
      for (let x = -6.5; x <= 6.5; x += 1.6) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.04, 2.4), stripeMat);
        stripe.position.set(x, y + 0.02, cs.z - 9.5);
        this.group.add(stripe);
      }

      // Yellow hook-turn box hint on right side
      const hookBox = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.04, 4.2), yellowLineMat);
      hookBox.position.set(-5.8, y + 0.02, cs.z - 3.5);
      this.group.add(hookBox);
    }

    // Steel rails for Eastbound, Westbound, and Bypass tracks
    const railMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.75, roughness: 0.3 });
    const buildRails = (trackId: "eastbound" | "westbound" | "bypass") => {
      const pts = this.spline.sampleTrackPoints(trackId, 6);
      const gaugeHalf = 0.72;
      for (const offset of [-gaugeHalf, gaugeHalf]) {
        const shifted = pts.map((p) => new THREE.Vector3(p.x + offset, p.y + 0.04, p.z));
        const curve = new THREE.CatmullRomCurve3(shifted);
        const geo = new THREE.TubeGeometry(curve, Math.max(24, pts.length * 2), 0.055, 4, false);
        const mesh = new THREE.Mesh(geo, railMat);
        this.group.add(mesh);
      }
    };
    buildRails("eastbound");
    buildRails("westbound");
    buildRails("bypass");
  }

  private buildInstancedBuildings(): void {
    const palette: Record<BuildingStyle, number> = {
      glass: 0x3b6e9c,
      sandstone: 0xd6c39c,
      brick: 0x9c4f3b,
      heritage: 0xb9aa96,
      concrete: 0x7c8794
    };

    const grouped: Record<BuildingStyle, typeof DATASET.buildings> = {
      glass: [],
      sandstone: [],
      brick: [],
      heritage: [],
      concrete: []
    };

    for (const b of DATASET.buildings) {
      grouped[b.style]?.push(b);
    }

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    (Object.keys(grouped) as BuildingStyle[]).forEach((style) => {
      const list = grouped[style];
      if (!list.length) return;
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: style === "glass" ? 0.25 : 0.75,
        metalness: style === "glass" ? 0.55 : 0.08
      });
      const inst = new THREE.InstancedMesh(boxGeo, mat, list.length);
      list.forEach((b, idx) => {
        const baseY = this.spline.elevationAt(Math.max(0, Math.min(CORRIDOR_LENGTH_M, b.z)));
        dummy.position.set(b.x, baseY + b.h / 2, b.z);
        dummy.scale.set(b.w, b.h, b.d);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);

        // Subtle per-building shade variation
        color.setHex(palette[style]);
        const shade = 0.88 + ((idx * 37) % 24) / 100;
        color.multiplyScalar(shade);
        inst.setColorAt(idx, color);
      });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.group.add(inst);
    });
  }

  private buildHeroLandmarks(): void {
    // 1. Southern Cross Station wavy roof canopy (Stop 1, right/-X side near z = 30)
    const scGroup = new THREE.Group();
    const scY = this.spline.elevationAt(30);
    scGroup.position.set(-28, scY, 35);
    const waveMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.4 });
    const colMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.5 });
    for (let i = 0; i < 6; i++) {
      const wave = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 22, 12, 1, false, 0, Math.PI), waveMat);
      wave.rotation.z = Math.PI / 2;
      wave.scale.set(0.32, 1, 1);
      wave.position.set(0, 12.5, -36 + i * 14.5);
      scGroup.add(wave);

      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.7, 12.5, 6), colMat);
      pillar.position.set(8, 6.2, -36 + i * 14.5);
      scGroup.add(pillar);
    }
    this.group.add(scGroup);

    // 2. GPO / Bourke St Mall heritage sandstone facade + clock tower (Stop 5, left/+X side at z = 980)
    const gpo = new THREE.Group();
    const gpoY = this.spline.elevationAt(980);
    gpo.position.set(27, gpoY, 980);
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xe5d3b3, roughness: 0.72 });
    const gpoTrim = new THREE.MeshStandardMaterial({ color: 0xc2ab84, roughness: 0.65 });
    const gpoMain = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 62), sandMat);
    gpoMain.position.y = 10;
    gpo.add(gpoMain);
    // Colonnade pilasters
    for (let z = -26; z <= 26; z += 6.5) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(1.4, 14, 1.4), gpoTrim);
      pil.position.set(-10.2, 7, z);
      gpo.add(pil);
    }
    // Clock tower
    const tower = new THREE.Mesh(new THREE.BoxGeometry(9, 14, 9), sandMat);
    tower.position.set(-3, 27, 0);
    gpo.add(tower);
    const dome = new THREE.Mesh(new THREE.ConeGeometry(5.5, 7, 6), new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4 }));
    dome.position.set(-3, 37.5, 0);
    gpo.add(dome);
    this.group.add(gpo);

    // 3. Myer / David Jones flagship Art Deco facade (right/-X side at z = 1075)
    const myer = new THREE.Group();
    const myerY = this.spline.elevationAt(1075);
    myer.position.set(-28, myerY, 1075);
    const creamMat = new THREE.MeshStandardMaterial({ color: 0xf1e8d6, roughness: 0.6 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4a438, roughness: 0.35, metalness: 0.55 });
    const myerBody = new THREE.Mesh(new THREE.BoxGeometry(22, 26, 78), creamMat);
    myerBody.position.y = 13;
    myer.add(myerBody);
    const awning = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.5, 78), goldMat);
    awning.position.set(12.2, 4.4, 0);
    myer.add(awning);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(23, 2.2, 80), goldMat);
    crown.position.y = 26.8;
    myer.add(crown);
    this.group.add(myer);

    // 4. Chinatown / Russell St archway accent (left/+X side at z = 1435)
    const china = new THREE.Group();
    const chinaY = this.spline.elevationAt(1435);
    china.position.set(22, chinaY, 1435);
    const redMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45 });
    const roofGreen = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.4 });
    for (const dz of [-4.2, 4.2]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 8.5, 8), redMat);
      post.position.set(0, 4.25, dz);
      china.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 11), redMat);
    beam.position.set(0, 8.2, 0);
    china.add(beam);
    const pagodaRoof = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 12.6), roofGreen);
    pagodaRoof.position.set(0, 9.4, 0);
    china.add(pagodaRoof);
    const lanternMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xf97316, emissiveIntensity: 1.4 });
    for (const dz of [-2.4, 0, 2.4]) {
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), lanternMat);
      lantern.position.set(0, 7.1, dz);
      china.add(lantern);
    }
    this.group.add(china);

    // 5. Parliament House colonnade & steps (Stop 10, dead ahead at z = 1885)
    const parl = new THREE.Group();
    const parlY = this.spline.elevationAt(CORRIDOR_LENGTH_M);
    parl.position.set(0, parlY, 1890);
    const parlStone = new THREE.MeshStandardMaterial({ color: 0xe6dac3, roughness: 0.7 });
    // Wide ceremonial steps
    for (let s = 0; s < 5; s++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(52 - s * 1.4, 0.7, 24 - s * 2.2), parlStone);
      step.position.set(0, 0.35 + s * 0.7, -10 + s * 1.1);
      parl.add(step);
    }
    // Main facade
    const parlBody = new THREE.Mesh(new THREE.BoxGeometry(66, 22, 24), parlStone);
    parlBody.position.set(0, 14.5, 10);
    parl.add(parlBody);
    // Grand colonnade columns
    for (let x = -22; x <= 22; x += 4.4) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 16, 8), parlStone);
      col.position.set(x, 11.5, -2.5);
      parl.add(col);
    }
    // Entablature & pediment
    const entab = new THREE.Mesh(new THREE.BoxGeometry(54, 3.2, 6), parlStone);
    entab.position.set(0, 20.5, -2.5);
    parl.add(entab);
    this.group.add(parl);
  }

  private buildOverheadCatenary(): void {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.5 });
    const wireMat = new THREE.LineBasicMaterial({ color: 0x1e293b });

    const eastWirePts: THREE.Vector3[] = [];
    const westWirePts: THREE.Vector3[] = [];

    for (let z = 0; z <= CORRIDOR_LENGTH_M; z += 42) {
      const y = this.spline.elevationAt(z);
      for (const side of [-1, 1]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 6.8, 6), poleMat);
        pole.position.set(side * 8.6, y + 3.4, z);
        this.group.add(pole);
      }
      const span = new THREE.Mesh(new THREE.BoxGeometry(17.2, 0.08, 0.08), poleMat);
      span.position.set(0, y + 5.7, z);
      this.group.add(span);

      eastWirePts.push(new THREE.Vector3(EASTBOUND_X, y + 5.45, z));
      westWirePts.push(new THREE.Vector3(WESTBOUND_X, y + 5.45, z));
    }

    this.group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(eastWirePts), wireMat));
    this.group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(westWirePts), wireMat));
  }

  private buildStopsAndSignals(): void {
    const stopZoneMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.55
    });
    const shelterGlass = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.45,
      roughness: 0.2
    });
    const shelterFrame = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
    const ptvGreen = new THREE.MeshStandardMaterial({ color: 0x78be20, emissive: 0x4d7c0f, emissiveIntensity: 0.4 });

    for (const stop of BOURKE_STOPS) {
      const y = this.spline.elevationAt(stop.z);

      // Green 3D stop-zone rectangle on eastbound track
      const zone = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.05, 18), stopZoneMat);
      zone.position.set(EASTBOUND_X, y + 0.03, stop.z);
      this.group.add(zone);

      // Superstop platform & shelter on left (+X) side
      const plat = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.36, 22), shelterFrame);
      plat.position.set(EASTBOUND_X + 3.2, y + 0.18, stop.z);
      this.group.add(plat);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 10), shelterFrame);
      roof.position.set(EASTBOUND_X + 3.4, y + 3.2, stop.z);
      this.group.add(roof);

      const back = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.8, 9.6), shelterGlass);
      back.position.set(EASTBOUND_X + 4.4, y + 1.8, stop.z);
      this.group.add(back);

      const totem = new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.8, 0.25), ptvGreen);
      totem.position.set(EASTBOUND_X + 2.4, y + 1.7, stop.z - 8.5);
      this.group.add(totem);

      // Extra MCG/Marvel crowd-surge passengers (visible during Crowd Surge event)
      const crowd = new THREE.Group();
      const scarfColors = [0x1d4ed8, 0xca8a04, 0xdc2626, 0x0f172a];
      for (let i = 0; i < 8; i++) {
        const person = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 1.15, 0.3),
          new THREE.MeshStandardMaterial({ color: scarfColors[i % scarfColors.length] })
        );
        body.position.y = 0.8;
        const head = new THREE.Mesh(
          new THREE.SphereGeometry(0.2, 6, 6),
          new THREE.MeshStandardMaterial({ color: 0xf1c27d })
        );
        head.position.y = 1.55;
        person.add(body, head);
        person.position.set(EASTBOUND_X + 2.8 + (i % 2) * 0.9, y + 0.35, stop.z - 7 + i * 2.0);
        crowd.add(person);
      }
      crowd.visible = false;
      this.crowdMeshes.push(crowd);
      this.group.add(crowd);
    }

    // Bourke St Mall 20 km/h markers at z = 910m
    const signPostMat = new THREE.MeshStandardMaterial({ color: 0x334155 });
    const signRingMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.3 });
    const signFaceMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc });
    for (const side of [-1, 1]) {
      const y = this.spline.elevationAt(910);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.2, 6), signPostMat);
      post.position.set(side * 6.8, y + 2.1, 910);
      this.group.add(post);

      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.1, 16), signRingMat);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(side * 6.8, y + 3.8, 910);
      this.group.add(disc);

      const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.12, 16), signFaceMat);
      inner.rotation.x = Math.PI / 2;
      inner.position.set(side * 6.8, y + 3.8, 910);
      this.group.add(inner);
    }

    // White "T" Melbourne Tram Priority Signals
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });
    for (const sig of TRAFFIC_SIGNALS) {
      const y = this.spline.elevationAt(sig.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 5.2, 6), signPostMat);
      pole.position.set(EASTBOUND_X + 3.5, y + 2.6, sig.z);
      this.group.add(pole);

      const box = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.9, 0.45), housingMat);
      box.position.set(EASTBOUND_X + 3.5, y + 4.3, sig.z);
      this.group.add(box);

      const stopMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.1 });
      const cautionMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.1 });
      const proceedMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0xffffff, emissiveIntensity: 1.8 });

      const redBulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), stopMat);
      redBulb.position.set(EASTBOUND_X + 3.5, y + 4.85, sig.z - 0.22);
      const amberBulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), cautionMat);
      amberBulb.position.set(EASTBOUND_X + 3.5, y + 4.3, sig.z - 0.22);

      // White "T" bar
      const tTop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.08), proceedMat);
      tTop.position.set(EASTBOUND_X + 3.5, y + 3.88, sig.z - 0.24);
      const tStem = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.36, 0.08), proceedMat);
      tStem.position.set(EASTBOUND_X + 3.5, y + 3.72, sig.z - 0.24);

      this.group.add(redBulb, amberBulb, tTop, tStem);
      this.signalVisuals.push({ id: sig.id, proceedMat, cautionMat, stopMat });
    }
  }

  private buildStreetTrees(): void {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.8 });

    for (let z = 110; z < CORRIDOR_LENGTH_M - 60; z += 56) {
      const y = this.spline.elevationAt(z);
      for (const side of [-1, 1]) {
        const tree = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 3.2, 5), trunkMat);
        trunk.position.y = 1.6;
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1, 0), leafMat);
        crown.position.y = 4.3;
        tree.add(trunk, crown);
        tree.position.set(side * 10.6, y, z);
        this.group.add(tree);
      }
    }
  }

  public update(
    dt: number,
    elapsedSec: number,
    playerZ: number,
    chaos: ChaosEventState,
    hazards: ActiveHazard[]
  ): void {
    // 1. Dynamic sky & lighting for Sudden Rain
    const targetSky = chaos.rainActive ? this.skyColorRain : this.skyColorSunny;
    const targetFog = chaos.rainActive ? this.fogColorRain : this.fogColorSunny;
    (this.scene.background as THREE.Color).lerp(targetSky, Math.min(1, dt * 2.5));
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.lerp(targetFog, Math.min(1, dt * 2.5));
      this.scene.fog.density = THREE.MathUtils.lerp(
        this.scene.fog.density,
        chaos.rainActive ? 0.0044 : 0.002,
        Math.min(1, dt * 2.5)
      );
    }
    this.sunLight.intensity = THREE.MathUtils.lerp(this.sunLight.intensity, chaos.rainActive ? 0.55 : 1.45, dt * 2);

    // 2. Rain particles around player
    this.rainPoints.visible = chaos.rainActive;
    if (chaos.rainActive) {
      const py = this.spline.elevationAt(playerZ);
      this.rainPoints.position.set(0, py, playerZ + 12);
      const posAttr = this.rainPoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < this.rainCount; i++) {
        let y = posAttr.getY(i) - dt * 26;
        if (y < 0) y = 26;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }

    // 3. White "T" signals
    for (let i = 0; i < TRAFFIC_SIGNALS.length; i++) {
      const state = getSignalState(TRAFFIC_SIGNALS[i], elapsedSec);
      const vis = this.signalVisuals[i];
      vis.proceedMat.emissiveIntensity = state === "proceed" ? 2.2 : 0.05;
      vis.cautionMat.emissiveIntensity = state === "caution" ? 2.2 : 0.05;
      vis.stopMat.emissiveIntensity = state === "stop" ? 2.2 : 0.05;
    }

    // 4. Oncoming westbound trams
    for (const ot of this.oncomingTrams) {
      ot.z -= ot.speed * dt;
      if (ot.z < 10) ot.z = CORRIDOR_LENGTH_M - 20;
      const pose = this.spline.getPoseAt(ot.z, "westbound");
      ot.rig.root.position.copy(pose.position);
      ot.rig.root.rotation.y = pose.heading;
    }

    // 5. Crowd surge passengers
    for (const crowd of this.crowdMeshes) {
      crowd.visible = chaos.crowdSurgeActive;
    }

    // 6. Broken-down tram + glowing points indicator for Track-Switch Diversion
    this.brokenTram.root.visible = chaos.diversionActive;
    this.pointsArrow.visible = chaos.diversionActive;
    if (chaos.diversionActive) {
      const pose = this.spline.getPoseAt(chaos.diversionZ, "eastbound");
      this.brokenTram.root.position.copy(pose.position);
      this.brokenTram.root.rotation.y = pose.heading;
      this.brokenTram.setHazards(true, elapsedSec);

      const ptY = this.spline.elevationAt(BYPASS_START_Z);
      this.pointsArrow.position.set(EASTBOUND_X + 2.4, ptY + 3.4 + Math.sin(elapsedSec * 5) * 0.25, BYPASS_START_Z);
      this.pointsArrow.rotation.y = chaos.pointsFlipped ? 0.55 : 0;
      this.pointsArrowMat.color.setHex(chaos.pointsFlipped ? 0x22c55e : 0xf59e0b);
      this.pointsArrowMat.emissive.setHex(chaos.pointsFlipped ? 0x22c55e : 0xf59e0b);
    }

    // 7. Dynamic road hazards (jaywalkers, hook-turn cars, double-parked vans)
    const activeIds = new Set<string>();
    for (const h of hazards) {
      activeIds.add(h.id);
      let mesh = this.hazardMeshes.get(h.id);
      if (!mesh) {
        mesh = this.createHazardMesh(h.type);
        this.hazardMeshes.set(h.id, mesh);
        this.hazardGroup.add(mesh);
      }
      const hy = this.spline.elevationAt(Math.max(0, Math.min(CORRIDOR_LENGTH_M, h.z)));
      mesh.position.set(h.lateralX, hy, h.z);
    }
    for (const [id, mesh] of this.hazardMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.hazardGroup.remove(mesh);
        this.hazardMeshes.delete(id);
      }
    }
  }

  private createHazardMesh(type: ActiveHazard["type"]): THREE.Object3D {
    const g = new THREE.Group();
    if (type === "jaywalker") {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 1.15, 0.35),
        new THREE.MeshStandardMaterial({ color: 0xe11d48 })
      );
      body.position.y = 0.85;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0xf1c27d })
      );
      head.position.y = 1.65;
      g.add(body, head);
    } else if (type === "hookturn") {
      const carBody = new THREE.Mesh(
        new THREE.BoxGeometry(1.9, 0.85, 4.1),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 })
      );
      carBody.position.y = 0.55;
      const cabin = new THREE.Mesh(
        new THREE.BoxGeometry(1.65, 0.65, 2.0),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.2 })
      );
      cabin.position.set(0, 1.2, -0.2);
      g.add(carBody, cabin);
      g.rotation.y = Math.PI * 0.38;
    } else {
      // Double-parked delivery van
      const van = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 2.1, 4.8),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 })
      );
      van.position.y = 1.15;
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(2.14, 0.35, 4.82),
        new THREE.MeshStandardMaterial({ color: 0x0284c7 })
      );
      stripe.position.y = 0.9;
      g.add(van, stripe);
    }
    return g;
  }
}
