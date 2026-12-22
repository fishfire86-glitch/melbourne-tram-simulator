import * as THREE from "three";
import type { TramClassId } from "../types";
import { TRAM_SPECS } from "../data/bourkeCorridor";

export interface TramMeshRig {
  root: THREE.Group;
  tramClass: TramClassId;
  setDoorOpen: (progress: number) => void;
  setBraking: (braking: boolean) => void;
  setHazards: (active: boolean, elapsedSec: number) => void;
  dispose: () => void;
}

export function createTramMesh(tramClass: TramClassId): TramMeshRig {
  const spec = TRAM_SPECS[tramClass];
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: spec.primaryColor,
    roughness: 0.42,
    metalness: 0.18
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    roughness: 0.35,
    metalness: 0.25
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: spec.roofColor,
    roughness: 0.55,
    metalness: 0.1
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x162436,
    roughness: 0.15,
    metalness: 0.65
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1e242c,
    roughness: 0.7,
    metalness: 0.3
  });
  const doorMat = new THREE.MeshStandardMaterial({
    color: tramClass === "W8" ? 0x8b4513 : 0xdbeafe,
    roughness: 0.35,
    metalness: 0.2
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8d6,
    emissive: 0xffefaa,
    emissiveIntensity: 1.5
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xef4444,
    emissiveIntensity: 0.25
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.0
  });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.1
  });

  const width = 2.65;
  const bodyH = tramClass === "W8" ? 2.85 : 2.95;
  const floorY = 0.52;
  const doors: { mesh: THREE.Mesh; baseZ: number; dir: number }[] = [];

  const addSection = (zCenter: number, length: number, hasFrontNose: boolean, hasRearNose: boolean) => {
    const sec = new THREE.Group();
    sec.position.z = zCenter;

    // Lower chassis / skirt
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(width - 0.12, 0.45, length - 0.1), darkMat);
    skirt.position.y = floorY - 0.15;
    sec.add(skirt);

    // Main body
    const body = new THREE.Mesh(new THREE.BoxGeometry(width, bodyH, length), bodyMat);
    body.position.y = floorY + bodyH / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    sec.add(body);

    // Signature livery stripe
    const stripeH = tramClass === "W8" ? 0.34 : 0.28;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, stripeH, length + 0.02), accentMat);
    stripe.position.y = floorY + (tramClass === "W8" ? 0.85 : 0.42);
    sec.add(stripe);

    // Side window band
    const winBand = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 1.05, length - 1.1), glassMat);
    winBand.position.y = floorY + bodyH - 0.82;
    sec.add(winBand);

    // Roof fairing
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(width - (tramClass === "W8" ? 0.35 : 0.16), tramClass === "W8" ? 0.36 : 0.22, length - 0.3),
      roofMat
    );
    roof.position.y = floorY + bodyH + (tramClass === "W8" ? 0.18 : 0.11);
    sec.add(roof);

    // Animated doors on left (+X, platform side in Australia) and right (-X)
    const doorOffsets = length > 9 ? [-length * 0.22, length * 0.22] : [0];
    for (const dz of doorOffsets) {
      for (const side of [1, -1]) {
        for (const leaf of [-1, 1]) {
          const leafMesh = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.95, 0.58), doorMat);
          leafMesh.position.set(side * (width / 2 + 0.02), floorY + 1.05, dz + leaf * 0.3);
          sec.add(leafMesh);
          doors.push({ mesh: leafMesh, baseZ: dz + leaf * 0.3, dir: leaf });
        }
      }
    }

    // Front cab nose (+Z)
    if (hasFrontNose) {
      const noseZ = length / 2;
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(width - 0.28, 1.15, 0.12), glassMat);
      windshield.position.set(0, floorY + bodyH - 0.82, noseZ + 0.02);
      if (tramClass === "E") windshield.rotation.x = -0.18;
      sec.add(windshield);

      // Destination LED board
      const dest = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.28, 0.08), ledMat);
      dest.position.set(0, floorY + bodyH - 0.14, noseZ + 0.05);
      sec.add(dest);

      // Headlights
      for (const sx of [-0.82, 0.82]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.09), headlightMat);
        hl.position.set(sx, floorY + 0.55, noseZ + 0.04);
        sec.add(hl);
        const hz = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.1), hazardMat);
        hz.position.set(sx * 1.25, floorY + 0.55, noseZ + 0.05);
        sec.add(hz);
      }

      // Bumper
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(width + 0.08, 0.28, 0.24), darkMat);
      bumper.position.set(0, floorY + 0.14, noseZ + 0.08);
      sec.add(bumper);
    }

    // Rear cab lights (-Z)
    if (hasRearNose) {
      const tailZ = -length / 2;
      const rearWin = new THREE.Mesh(new THREE.BoxGeometry(width - 0.32, 1.05, 0.1), glassMat);
      rearWin.position.set(0, floorY + bodyH - 0.82, tailZ - 0.02);
      sec.add(rearWin);

      for (const sx of [-0.85, 0.85]) {
        const bl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.09), brakeMat);
        bl.position.set(sx, floorY + 0.65, tailZ - 0.04);
        sec.add(bl);
        const hz = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.1), hazardMat);
        hz.position.set(sx * 1.22, floorY + 0.65, tailZ - 0.05);
        sec.add(hz);
      }
    }

    // Bogie wheels
    for (const bz of [-length * 0.28, length * 0.28]) {
      const bogie = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.42, 1.5), darkMat);
      bogie.position.set(0, 0.24, bz);
      sec.add(bogie);
    }

    root.add(sec);
  };

  const addArticulation = (zPos: number) => {
    const bellows = new THREE.Mesh(new THREE.BoxGeometry(width - 0.28, bodyH - 0.2, 1.05), darkMat);
    bellows.position.set(0, floorY + bodyH / 2, zPos);
    root.add(bellows);
  };

  if (tramClass === "W8") {
    addSection(0, 14.0, true, true);
  } else if (tramClass === "B2") {
    addSection(5.45, 10.1, true, false);
    addArticulation(0);
    addSection(-5.45, 10.1, false, true);
  } else {
    // E-Class 3-section articulated flagship
    addSection(8.6, 8.6, true, false);
    addArticulation(3.9);
    addSection(0, 6.8, false, false);
    addArticulation(-3.9);
    addSection(-8.6, 8.6, false, true);
  }

  // Roof pantograph reaching up to catenary wire (y = 5.4m)
  const panto = new THREE.Group();
  const baseY = floorY + bodyH + 0.28;
  const pantoZ = tramClass === "W8" ? 0 : tramClass === "B2" ? 4.2 : 6.2;
  panto.position.set(0, baseY, pantoZ);

  const armMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.4, metalness: 0.6 });
  const lowerArm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.15, 0.12), armMat);
  lowerArm.position.set(0, 0.45, -0.35);
  lowerArm.rotation.x = 0.55;
  panto.add(lowerArm);

  const upperArm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.15, 0.1), armMat);
  upperArm.position.set(0, 1.25, -0.35);
  upperArm.rotation.x = -0.55;
  panto.add(upperArm);

  const contactBar = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.08, 0.18), darkMat);
  contactBar.position.set(0, 1.65, 0);
  panto.add(contactBar);

  root.add(panto);

  return {
    root,
    tramClass,
    setDoorOpen(progress: number) {
      const clamped = THREE.MathUtils.clamp(progress, 0, 1);
      for (const d of doors) {
        d.mesh.position.z = d.baseZ + d.dir * clamped * 0.52;
      }
    },
    setBraking(braking: boolean) {
      brakeMat.emissiveIntensity = braking ? 2.4 : 0.25;
    },
    setHazards(active: boolean, elapsedSec: number) {
      const blink = active && Math.floor(elapsedSec * 3.2) % 2 === 0;
      hazardMat.emissiveIntensity = blink ? 2.8 : 0.0;
    },
    dispose() {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
      bodyMat.dispose();
      accentMat.dispose();
      roofMat.dispose();
      glassMat.dispose();
      darkMat.dispose();
      doorMat.dispose();
      headlightMat.dispose();
      brakeMat.dispose();
      hazardMat.dispose();
      ledMat.dispose();
      armMat.dispose();
    }
  };
}
