export type TramClassId = "W8" | "B2" | "E";

export type TrackId = "eastbound" | "westbound" | "bypass";

export type CameraMode = "cab" | "chase";

export type BuildingStyle = "glass" | "sandstone" | "brick" | "heritage" | "concrete";

export interface BuildingFootprint {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  style: BuildingStyle;
  name?: string;
}

export interface BuildingDataset {
  source: string;
  fetchedAt: string;
  corridorLengthMeters: number;
  buildings: BuildingFootprint[];
}

export interface TramSpec {
  id: TramClassId;
  name: string;
  shortName: string;
  era: string;
  maxSpeedKmh: number;
  accelMs2: number;
  brakeMs2: number;
  lengthMeters: number;
  capacity: number;
  primaryColor: number;
  accentColor: number;
  roofColor: number;
  bellStyle: "heritage" | "modern";
}

export interface BourkeStop {
  id: number;
  stopNumber: string;
  name: string;
  crossStreet: string;
  z: number;
  scheduledSec: number; // seconds after 08:30:00
  scheduledLabel: string;
  isMall?: boolean;
  isTerminus?: boolean;
}

export interface TrafficSignalDef {
  id: string;
  street: string;
  z: number;
  cycleSec: number;
  offsetSec: number;
  greenRatio: number;
}

export interface SpeedZone {
  startZ: number;
  endZ: number;
  limitKmh: number;
  label: string;
}

export interface PassengerGroup {
  destinationStopIndex: number;
  count: number;
  surge: boolean;
}

export interface ActiveHazard {
  id: string;
  type: "jaywalker" | "hookturn" | "van";
  z: number;
  lateralX: number;
  speed: number;
  cleared: boolean;
  warned: boolean;
  label: string;
}

export interface ChaosEventState {
  rainActive: boolean;
  rainTimer: number;
  wipersOn: boolean;
  wheelSlip: boolean;

  crowdSurgeActive: boolean;
  crowdSurgeTimer: number;
  crowdSurgeVenue: "MCG" | "Marvel Stadium";

  diversionActive: boolean;
  diversionZ: number; // broken-down tram Z (~1275m between Swanston & Russell)
  pointsFlipped: boolean; // true = bypass track selected
  diversionResolved: boolean;
  diversionBonusAwarded: boolean;
}

export interface SimHudSnapshot {
  tramClass: TramClassId;
  cameraMode: CameraMode;
  rideAlong: boolean;
  speedKmh: number;
  speedLimitKmh: number;
  throttleNotch: number; // -4..4
  speedHoldKmh: number | null;
  distanceMeters: number;
  corridorLength: number;
  trackId: TrackId;
  doorsOpen: boolean;
  doorProgress: number; // 0..1
  inStopZone: boolean;
  currentStop: BourkeStop | null;
  nextStop: BourkeStop;
  nextStopDistMeters: number;
  simTimeLabel: string;
  scheduleDeltaSec: number; // + late, - early
  passengersOnboard: number;
  tramCapacity: number;
  waitingAtNextStop: number;
  sessionFares: number;
  streak: number;
  stopsServed: number;
  totalStops: number;
  signalAheadState: "proceed" | "caution" | "stop" | null;
  signalAheadDist: number | null;
  hazardWarning: string | null;
  alertBanner: string | null;
  chaos: ChaosEventState;
  shiftComplete: boolean;
  scoreSummary: string | null;
  osmSource: string;
}
