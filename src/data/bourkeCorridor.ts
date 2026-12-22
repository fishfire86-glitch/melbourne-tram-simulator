import type { BourkeStop, SpeedZone, TrafficSignalDef, TramSpec, TramClassId } from "../types";

export const CORRIDOR_LENGTH_M = 1850;
export const SHIFT_START_CLOCK_SEC = 8 * 3600 + 30 * 60; // 08:30:00

export const TRAM_SPECS: Record<TramClassId, TramSpec> = {
  W8: {
    id: "W8",
    name: "W8-Class Heritage",
    shortName: "W8 Heritage",
    era: "1923–Present · Green & Gold",
    maxSpeedKmh: 45,
    accelMs2: 1.05,
    brakeMs2: 1.65,
    lengthMeters: 14.2,
    capacity: 68,
    primaryColor: 0x165b33,
    accentColor: 0xe6b83a,
    roofColor: 0xd9d2c0,
    bellStyle: "heritage"
  },
  B2: {
    id: "B2",
    name: "B2-Class Classic",
    shortName: "B2 Classic",
    era: "1988 · Yarra Trams Articulated",
    maxSpeedKmh: 52,
    accelMs2: 1.25,
    brakeMs2: 1.9,
    lengthMeters: 21.6,
    capacity: 110,
    primaryColor: 0x78be20,
    accentColor: 0xf6d02f,
    roofColor: 0xf1f5f9,
    bellStyle: "modern"
  },
  E: {
    id: "E",
    name: "E-Class Low-Floor",
    shortName: "E-Class",
    era: "2013 · Modern Melbourne Flagship",
    maxSpeedKmh: 58,
    accelMs2: 1.45,
    brakeMs2: 2.15,
    lengthMeters: 26.5,
    capacity: 165,
    primaryColor: 0x65a30d,
    accentColor: 0x1e293b,
    roofColor: 0xf8fafc,
    bellStyle: "modern"
  }
};

// All 8 real Route 86 / 96 eastbound stops along Bourke St (1.85 km)
export const BOURKE_STOPS: BourkeStop[] = [
  {
    id: 0,
    stopNumber: "Stop 1",
    name: "Southern Cross Station",
    crossStreet: "Spencer St",
    z: 35,
    scheduledSec: 0,
    scheduledLabel: "08:30"
  },
  {
    id: 1,
    stopNumber: "Stop 3",
    name: "William St / Bourke St",
    crossStreet: "William St",
    z: 490,
    scheduledSec: 120,
    scheduledLabel: "08:32"
  },
  {
    id: 2,
    stopNumber: "Stop 4",
    name: "Queen St / Bourke St",
    crossStreet: "Queen St",
    z: 720,
    scheduledSec: 210,
    scheduledLabel: "08:33"
  },
  {
    id: 3,
    stopNumber: "Stop 5",
    name: "Bourke St Mall / Elizabeth St",
    crossStreet: "Elizabeth St",
    z: 965,
    scheduledSec: 330,
    scheduledLabel: "08:35",
    isMall: true
  },
  {
    id: 4,
    stopNumber: "Stop 6",
    name: "Swanston St / Bourke St Mall",
    crossStreet: "Swanston St",
    z: 1185,
    scheduledSec: 435,
    scheduledLabel: "08:37",
    isMall: true
  },
  {
    id: 5,
    stopNumber: "Stop 7",
    name: "Russell St / Chinatown",
    crossStreet: "Russell St",
    z: 1415,
    scheduledSec: 525,
    scheduledLabel: "08:38"
  },
  {
    id: 6,
    stopNumber: "Stop 9",
    name: "Spring St / Bourke St",
    crossStreet: "Spring St",
    z: 1650,
    scheduledSec: 600,
    scheduledLabel: "08:40"
  },
  {
    id: 7,
    stopNumber: "Stop 10",
    name: "Parliament Station",
    crossStreet: "Spring St / Macarthur St",
    z: 1815,
    scheduledSec: 660,
    scheduledLabel: "08:41",
    isTerminus: true
  }
];

export const CROSS_STREETS = [
  { name: "Spencer St", z: 60 },
  { name: "King St", z: 290 },
  { name: "William St", z: 515 },
  { name: "Queen St", z: 745 },
  { name: "Elizabeth St", z: 975 },
  { name: "Swanston St", z: 1205 },
  { name: "Russell St", z: 1435 },
  { name: "Exhibition St", z: 1665 },
  { name: "Spring St", z: 1835 }
];

export const SPEED_ZONES: SpeedZone[] = [
  { startZ: 0, endZ: 910, limitKmh: 40, label: "Bourke St CBD · 40 km/h" },
  { startZ: 910, endZ: 1225, limitKmh: 20, label: "Bourke St Mall Pedestrian Zone · 20 km/h" },
  { startZ: 1225, endZ: 1860, limitKmh: 40, label: "East Bourke St · 40 km/h" }
];

export const TRAFFIC_SIGNALS: TrafficSignalDef[] = [
  { id: "sig-king", street: "King St", z: 274, cycleSec: 34, offsetSec: 4, greenRatio: 0.62 },
  { id: "sig-william", street: "William St", z: 500, cycleSec: 38, offsetSec: 12, greenRatio: 0.6 },
  { id: "sig-queen", street: "Queen St", z: 730, cycleSec: 36, offsetSec: 20, greenRatio: 0.62 },
  { id: "sig-elizabeth", street: "Elizabeth St", z: 960, cycleSec: 40, offsetSec: 8, greenRatio: 0.65 },
  { id: "sig-swanston", street: "Swanston St", z: 1192, cycleSec: 42, offsetSec: 16, greenRatio: 0.62 },
  { id: "sig-russell", street: "Russell St", z: 1422, cycleSec: 36, offsetSec: 25, greenRatio: 0.64 },
  { id: "sig-exhibition", street: "Exhibition St", z: 1652, cycleSec: 38, offsetSec: 6, greenRatio: 0.65 }
];

export function getSpeedLimitAt(z: number): SpeedZone {
  for (const zone of SPEED_ZONES) {
    if (z >= zone.startZ && z < zone.endZ) return zone;
  }
  return SPEED_ZONES[0];
}

export function getSignalState(sig: TrafficSignalDef, elapsedSec: number): "proceed" | "caution" | "stop" {
  const phase = ((elapsedSec + sig.offsetSec) % sig.cycleSec) / sig.cycleSec;
  if (phase < sig.greenRatio) return "proceed";
  if (phase < sig.greenRatio + 0.1) return "caution";
  return "stop";
}

export function formatClock(elapsedSec: number): string {
  const total = Math.floor(SHIFT_START_CLOCK_SEC + elapsedSec);
  const h = Math.floor(total / 3600) % 24;
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
