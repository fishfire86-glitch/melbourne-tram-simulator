#!/usr/bin/env node
/**
 * Offline OpenStreetMap (Overpass API) Building Pipeline for Bourke St, Melbourne CBD.
 * Projects lat/lng footprints onto the local Bourke St corridor coordinate system:
 *   +Z = Eastbound along Bourke St (0 m at Stop 1 Southern Cross -> 1850 m at Stop 10 Parliament)
 *   +X = Right of eastbound travel (South side of Bourke St)
 *   -X = Left of eastbound travel (North side of Bourke St)
 *
 * Outputs: src/data/bourkeBuildings.json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, "../src/data/bourkeBuildings.json");

// Bourke St axis: Stop 1 Southern Cross -> Stop 10 Parliament Station
const ORIGIN = { lat: -37.81815, lng: 144.95335 };
const END = { lat: -37.81120, lng: 144.97285 };

const METERS_PER_LAT = 111320;
const METERS_PER_LNG = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

const dEast = (END.lng - ORIGIN.lng) * METERS_PER_LNG;
const dNorth = (END.lat - ORIGIN.lat) * METERS_PER_LAT;
const axisLen = Math.hypot(dEast, dNorth);
const ux = dEast / axisLen; // unit vector along Bourke St (east-northeast)
const uy = dNorth / axisLen;
// Right-hand perpendicular (South side of Bourke St = +X)
const rx = uy;
const ry = -ux;

function projectLatLng(lat, lng) {
  const e = (lng - ORIGIN.lng) * METERS_PER_LNG;
  const n = (lat - ORIGIN.lat) * METERS_PER_LAT;
  const z = e * ux + n * uy; // distance along Bourke St (0..1850)
  const x = e * rx + n * ry; // lateral offset (+ = south/right, - = north/left)
  return { x, z };
}

function classifyStyle(tags = {}, height = 24, z = 500) {
  const mat = (tags["building:material"] || "").toLowerCase();
  const btype = (tags.building || "").toLowerCase();
  if (tags.heritage || mat.includes("sandstone") || mat.includes("stone") || (z > 900 && z < 1180 && height < 28)) {
    return "sandstone";
  }
  if (mat.includes("brick") || btype === "retail" || (height < 22 && z > 1250)) {
    return "brick";
  }
  if (height >= 42 || mat.includes("glass") || btype === "office" || btype === "commercial") {
    return "glass";
  }
  return height < 26 ? "heritage" : "concrete";
}

function parseHeight(tags = {}, seed = 0) {
  if (tags.height) {
    const n = parseFloat(String(tags.height).replace(/[^0-9.]/g, ""));
    if (Number.isFinite(n) && n >= 6 && n <= 240) return Math.round(n * 10) / 10;
  }
  if (tags["building:levels"]) {
    const lvl = parseFloat(String(tags["building:levels"]));
    if (Number.isFinite(lvl) && lvl >= 1 && lvl <= 75) return Math.round(lvl * 3.8 * 10) / 10;
  }
  // Melbourne CBD realistic height distribution
  const pseudo = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
  return Math.round((16 + pseudo * 58) * 10) / 10;
}

async function fetchFromOverpass() {
  const query = `[out:json][timeout:18];
(
  way["building"](-37.8195,144.9510,-37.8105,144.9745);
);
out body;
>;
out skel qt;`;

  const endpoints = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter"
  ];

  for (const endpoint of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          "User-Agent": "melbourne-tram-simulator/0.1 (Bourke St Phase 1)"
        },
        body: "data=" + encodeURIComponent(query),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) {
        console.warn(`[OSM] ${endpoint} returned HTTP ${res.status}`);
        continue;
      }
      const data = await res.json();
      if (!data || !Array.isArray(data.elements)) continue;

      const nodes = new Map();
      for (const el of data.elements) {
        if (el.type === "node") nodes.set(el.id, { lat: el.lat, lng: el.lon });
      }

      const buildings = [];
      let idx = 0;
      for (const el of data.elements) {
        if (el.type !== "way" || !Array.isArray(el.nodes) || el.nodes.length < 4) continue;
        const pts = [];
        for (const nid of el.nodes) {
          const n = nodes.get(nid);
          if (n) pts.push(projectLatLng(n.lat, n.lng));
        }
        if (pts.length < 3) continue;

        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const p of pts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.z < minZ) minZ = p.z;
          if (p.z > maxZ) maxZ = p.z;
        }
        const cx = (minX + maxX) / 2;
        const cz = (minZ + maxZ) / 2;
        const w = Math.min(Math.max(maxX - minX, 7), 85);
        const d = Math.min(Math.max(maxZ - minZ, 7), 90);

        // Keep buildings within 140 m of Bourke St corridor and outside the 17 m road reserve
        if (cz < -40 || cz > 1920) continue;
        if (Math.abs(cx) > 135) continue;
        if (Math.abs(cx) - w / 2 < 12.5) continue;

        // Avoid overlapping hero landmark footprints
        const nearHero =
          (cz < 95 && cx > 10) || // Southern Cross
          (cz > 925 && cz < 1035 && cx < -10) || // GPO
          (cz > 1015 && cz < 1140 && cx > 10) || // Myer / DJs
          (cz > 1795 && Math.abs(cx) < 55); // Parliament
        if (nearHero) continue;

        idx++;
        const h = parseHeight(el.tags, idx);
        buildings.push({
          x: Math.round(cx * 10) / 10,
          z: Math.round(cz * 10) / 10,
          w: Math.round(w * 10) / 10,
          d: Math.round(d * 10) / 10,
          h,
          style: classifyStyle(el.tags, h, cz),
          name: el.tags?.name || undefined
        });
      }

      if (buildings.length >= 60) {
        // Cap to 420 nearest buildings so JSON stays well under 500 KB and GPU stays 60fps
        buildings.sort((a, b) => Math.abs(a.x) - Math.abs(b.x));
        const trimmed = buildings.slice(0, 420);
        return {
          source: "osm-overpass",
          fetchedAt: new Date().toISOString(),
          corridorLengthMeters: 1850,
          buildings: trimmed
        };
      }
    } catch (err) {
      console.warn(`[OSM] ${endpoint} failed:`, err?.message || err);
    }
  }
  return null;
}

function generateProceduralFallback() {
  // Accurate Hoddle Grid block layout along Bourke St (Spencer -> Spring St)
  const crossStreets = [60, 290, 515, 745, 975, 1205, 1435, 1665, 1840];
  const buildings = [];
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let b = 0; b < crossStreets.length - 1; b++) {
    const zStart = crossStreets[b] + 18;
    const zEnd = crossStreets[b + 1] - 18;
    const isMall = b === 4; // Elizabeth to Swanston
    const isWestCBD = b <= 2; // Docklands/Spencer/King/William towers
    const isEastCBD = b >= 6; // Exhibition/Spring heritage + mid-rise

    for (const side of [-1, 1]) {
      // Front row along Bourke St
      let z = zStart;
      while (z < zEnd - 18) {
        const d = 22 + Math.floor(rand() * 24);
        const cz = z + d / 2;
        if (cz + d / 2 > zEnd) break;
        const w = 18 + Math.floor(rand() * 18);
        const cx = side * (16 + w / 2 + rand() * 2.5);

        // Leave space for hero landmarks
        const skipHero =
          (cz < 95 && side === 1) ||
          (cz > 930 && cz < 1030 && side === -1) ||
          (cz > 1015 && cz < 1140 && side === 1) ||
          (cz > 1790);

        if (!skipHero) {
          let h;
          let style;
          if (isWestCBD) {
            h = 34 + Math.floor(rand() * 68);
            style = rand() > 0.3 ? "glass" : "concrete";
          } else if (isMall) {
            h = 18 + Math.floor(rand() * 26);
            style = rand() > 0.45 ? "sandstone" : "heritage";
          } else if (isEastCBD) {
            h = 16 + Math.floor(rand() * 36);
            style = rand() > 0.5 ? "brick" : "sandstone";
          } else {
            h = 26 + Math.floor(rand() * 58);
            style = rand() > 0.5 ? "glass" : rand() > 0.5 ? "heritage" : "concrete";
          }
          buildings.push({
            x: Math.round(cx * 10) / 10,
            z: Math.round(cz * 10) / 10,
            w,
            d,
            h,
            style
          });
        }
        z += d + 3;
      }

      // Second row skyline backdrop
      for (let z2 = zStart + 15; z2 < zEnd - 15; z2 += 48) {
        const w2 = 24 + Math.floor(rand() * 22);
        const d2 = 28 + Math.floor(rand() * 20);
        const cx2 = side * (56 + w2 / 2 + rand() * 14);
        const h2 = 42 + Math.floor(rand() * 88);
        buildings.push({
          x: Math.round(cx2 * 10) / 10,
          z: Math.round(z2 * 10) / 10,
          w: w2,
          d: d2,
          h: h2,
          style: rand() > 0.35 ? "glass" : "concrete"
        });
      }
    }
  }

  return {
    source: "procedural-hoddle-grid-fallback",
    fetchedAt: new Date().toISOString(),
    corridorLengthMeters: 1850,
    buildings
  };
}

async function main() {
  console.log("[OSM] Querying Overpass API for Bourke St CBD building footprints...");
  let result = await fetchFromOverpass();
  if (!result) {
    console.log("[OSM] Overpass unavailable or rate-limited; generating curated Hoddle Grid Bourke St dataset...");
    result = generateProceduralFallback();
  } else {
    console.log(`[OSM] Fetched ${result.buildings.length} real Bourke St building footprints from OpenStreetMap!`);
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const json = JSON.stringify(result);
  fs.writeFileSync(OUT_PATH, json, "utf8");
  const kb = (Buffer.byteLength(json, "utf8") / 1024).toFixed(1);
  console.log(`[OSM] Wrote ${OUT_PATH} (${result.buildings.length} buildings, ${kb} KB, source=${result.source})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
