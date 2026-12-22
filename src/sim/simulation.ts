import {
  BOURKE_STOPS,
  CORRIDOR_LENGTH_M,
  TRAFFIC_SIGNALS,
  TRAM_SPECS,
  formatClock,
  getSignalState,
  getSpeedLimitAt
} from "../data/bourkeCorridor";
import { BYPASS_END_Z, BYPASS_START_Z, EASTBOUND_X } from "../world/railSpline";
import { TramAudio } from "../audio/tramAudio";
import type {
  ActiveHazard,
  CameraMode,
  ChaosEventState,
  PassengerGroup,
  SimHudSnapshot,
  TrackId,
  TramClassId
} from "../types";

export class TramSimulation {
  public tramClass: TramClassId = "E";
  public cameraMode: CameraMode = "chase";
  public rideAlong = false;

  public distanceMeters = 35; // Start at Stop 1 Southern Cross
  public speedMs = 0;
  public throttleNotch = 0; // -4..4
  public speedHoldKmh: number | null = null;
  public trackId: TrackId = "eastbound";

  public doorsOpen = false;
  public doorProgress = 0;
  public elapsedSec = 0;

  public passengers: PassengerGroup[] = [];
  public waitingCounts: number[] = [];
  public servedStops = new Set<number>();

  public sessionFares = 0;
  public streak = 0;
  public shiftComplete = false;
  public scoreSummary: string | null = null;

  public hazards: ActiveHazard[] = [];
  public hazardWarning: string | null = null;
  public alertBanner: string | null = null;
  private alertTimer = 0;
  private slipSoundCooldown = 0;
  private rideAlongDoorTimer = 0;

  // Auto-trigger flags so each chaos event fires once naturally during a shift
  private autoRainTriggered = false;
  private autoCrowdTriggered = false;
  private autoDiversionTriggered = false;

  public chaos: ChaosEventState = {
    rainActive: false,
    rainTimer: 0,
    wipersOn: false,
    wheelSlip: false,
    crowdSurgeActive: false,
    crowdSurgeTimer: 0,
    crowdSurgeVenue: "MCG",
    diversionActive: false,
    diversionZ: 1285,
    pointsFlipped: false,
    diversionResolved: false,
    diversionBonusAwarded: false
  };

  private readonly audio: TramAudio;
  private readonly osmSource: string;

  constructor(audio: TramAudio, osmSource: string) {
    this.audio = audio;
    this.osmSource = osmSource;
    this.resetShift();
  }

  public resetShift(): void {
    this.distanceMeters = 35;
    this.speedMs = 0;
    this.throttleNotch = 0;
    this.speedHoldKmh = null;
    this.trackId = "eastbound";
    this.doorsOpen = false;
    this.doorProgress = 0;
    this.elapsedSec = 0;
    this.passengers = [];
    this.servedStops.clear();
    this.sessionFares = 0;
    this.streak = 0;
    this.shiftComplete = false;
    this.scoreSummary = null;
    this.hazardWarning = null;
    this.rideAlongDoorTimer = 0;

    this.autoRainTriggered = false;
    this.autoCrowdTriggered = false;
    this.autoDiversionTriggered = false;

    this.chaos = {
      rainActive: false,
      rainTimer: 0,
      wipersOn: false,
      wheelSlip: false,
      crowdSurgeActive: false,
      crowdSurgeTimer: 0,
      crowdSurgeVenue: "MCG",
      diversionActive: false,
      diversionZ: 1285,
      pointsFlipped: false,
      diversionResolved: false,
      diversionBonusAwarded: false
    };

    // Populate waiting commuters at each stop
    this.waitingCounts = BOURKE_STOPS.map((stop, idx) => {
      if (stop.isTerminus) return 0;
      if (idx === 0) return 14;
      if (stop.isMall) return 16;
      return 8 + (idx % 3) * 3;
    });

    // Spawn classic Melbourne Bourke St hazards along the corridor
    this.hazards = [
      {
        id: "haz-hook-1",
        type: "hookturn",
        z: 508,
        lateralX: EASTBOUND_X - 1.1,
        speed: 0,
        cleared: false,
        warned: false,
        label: "Hook-turn car encroaching at William St — tap H (Horn)!"
      },
      {
        id: "haz-jay-1",
        type: "jaywalker",
        z: 1015,
        lateralX: EASTBOUND_X + 0.6,
        speed: 0,
        cleared: false,
        warned: false,
        label: "Jaywalker in Bourke St Mall — ring B (Bell)!"
      },
      {
        id: "haz-van-1",
        type: "van",
        z: 1525,
        lateralX: EASTBOUND_X + 1.85,
        speed: 0,
        cleared: false,
        warned: false,
        label: "Double-parked delivery van — slow down & tap H!"
      }
    ];

    this.showAlert("Route 86/96 · Stop 1 Southern Cross — Press O to board commuters or L for Live Ride-Along", 6);
  }

  public showAlert(msg: string, durationSec = 4.5): void {
    this.alertBanner = msg;
    this.alertTimer = durationSec;
  }

  public setTramClass(cls: TramClassId): void {
    this.tramClass = cls;
    this.showAlert(`Switched fleet to ${TRAM_SPECS[cls].name}`, 3);
  }

  public toggleCamera(): void {
    this.cameraMode = this.cameraMode === "cab" ? "chase" : "cab";
  }

  public toggleRideAlong(force?: boolean): void {
    const next = typeof force === "boolean" ? force : !this.rideAlong;
    this.rideAlong = next;
    if (next) {
      this.speedHoldKmh = null;
      this.showAlert("LIVE RIDE-ALONG ON — GPS & PTV Timetable Sync Active. Tap Take Over anytime.", 4.5);
    } else {
      this.throttleNotch = 0;
      this.showAlert("MANUAL CONTROL — You have the master controller at current speed!", 3.5);
    }
  }

  public adjustThrottle(delta: number): void {
    if (this.rideAlong) return;
    this.speedHoldKmh = null;
    this.throttleNotch = Math.max(-4, Math.min(4, this.throttleNotch + delta));
  }

  public setSpeedHold(kmh: number | null): void {
    if (this.rideAlong) return;
    this.speedHoldKmh = kmh;
    if (kmh === null) {
      this.throttleNotch = 0;
      this.showAlert("Coasting (0)", 2);
    } else {
      this.showAlert(`Speed Hold set to ${kmh} km/h`, 2);
    }
  }

  public emergencyBrake(): void {
    if (this.rideAlong) this.rideAlong = false;
    this.speedHoldKmh = null;
    this.throttleNotch = -4;
    this.showAlert("EMERGENCY BRAKE APPLIED", 2.5);
  }

  public toggleDoors(): void {
    if (this.speedMs > 0.6) {
      this.showAlert("Stop completely before opening doors!", 2.5);
      return;
    }
    const stopIdx = this.getStopIndexInZone();
    if (!this.doorsOpen && stopIdx === -1) {
      this.showAlert("Pull into a green Stop Zone before opening doors.", 2.5);
      return;
    }
    this.doorsOpen = !this.doorsOpen;
    this.audio.playDoorChime(this.doorsOpen);
    if (this.doorsOpen && stopIdx !== -1) {
      this.serviceStop(stopIdx);
    }
  }

  public ringBell(): void {
    const spec = TRAM_SPECS[this.tramClass];
    this.audio.playBell(spec.bellStyle);
    for (const h of this.hazards) {
      if (!h.cleared && Math.abs(h.z - this.distanceMeters) < 65) {
        if (h.type === "jaywalker" || h.type === "hookturn") {
          h.cleared = true;
          this.showAlert("Pedestrian / car cleared the track! (+5 pts)", 2.5);
        }
      }
    }
  }

  public soundHorn(): void {
    this.audio.playHorn();
    for (const h of this.hazards) {
      if (!h.cleared && Math.abs(h.z - this.distanceMeters) < 75) {
        h.cleared = true;
        this.showAlert("Road hazard cleared the tram lane!", 2.5);
      }
    }
  }

  public toggleWipers(): void {
    this.chaos.wipersOn = !this.chaos.wipersOn;
    this.showAlert(this.chaos.wipersOn ? "Windshield wipers ON" : "Windshield wipers OFF", 2);
  }

  public flipTrackPoints(): void {
    this.chaos.pointsFlipped = !this.chaos.pointsFlipped;
    this.audio.playPointsClack();
    this.showAlert(
      this.chaos.pointsFlipped
        ? "POINTS FLIPPED → Swanston/Russell Bypass Track Selected"
        : "POINTS RESET → Main Eastbound Track Selected",
      3
    );
  }

  // --- Dynamic Melbourne Chaos Event Triggers ---
  public triggerSuddenRain(): void {
    this.chaos.rainActive = !this.chaos.rainActive;
    this.chaos.rainTimer = this.chaos.rainActive ? 55 : 0;
    if (this.chaos.rainActive) {
      this.showAlert("MELBOURNE WEATHER ALERT: Sudden Downpour! Slippery rails (+40% braking). Press V for wipers.", 5.5);
    } else {
      this.showAlert("Rain clearing over Melbourne CBD — rails drying.", 3);
    }
  }

  public triggerCrowdSurge(): void {
    this.chaos.crowdSurgeActive = !this.chaos.crowdSurgeActive;
    this.chaos.crowdSurgeTimer = this.chaos.crowdSurgeActive ? 65 : 0;
    this.chaos.crowdSurgeVenue = Math.random() > 0.5 ? "MCG" : "Marvel Stadium";
    if (this.chaos.crowdSurgeActive) {
      for (let i = 0; i < this.waitingCounts.length - 1; i++) {
        this.waitingCounts[i] += 10;
      }
      this.showAlert(
        `PTV EVENT ALERT: ${this.chaos.crowdSurgeVenue} Crowd Surge! Extra commuters & +$1.50/pax fare bonus!`,
        5.5
      );
    } else {
      this.showAlert("Crowd surge subsiding along Bourke St.", 3);
    }
  }

  public triggerDiversion(): void {
    this.chaos.diversionActive = true;
    this.chaos.diversionResolved = false;
    this.chaos.diversionBonusAwarded = false;
    this.chaos.diversionZ = 1285;
    this.showAlert(
      "YARRA TRAMS DISPATCH: Broken-down B2 tram blocking Swanston–Russell! Press X before z=1215m to divert onto bypass (+$25)!",
      6
    );
  }

  private getStopIndexInZone(): number {
    for (let i = 0; i < BOURKE_STOPS.length; i++) {
      if (Math.abs(this.distanceMeters - BOURKE_STOPS[i].z) <= 13.5) {
        return i;
      }
    }
    return -1;
  }

  private getNextStopIndex(): number {
    for (let i = 0; i < BOURKE_STOPS.length; i++) {
      if (!this.servedStops.has(i) && BOURKE_STOPS[i].z >= this.distanceMeters - 13) {
        return i;
      }
    }
    return BOURKE_STOPS.length - 1;
  }

  private serviceStop(stopIdx: number): void {
    const stop = BOURKE_STOPS[stopIdx];
    const spec = TRAM_SPECS[this.tramClass];
    const firstVisit = !this.servedStops.has(stopIdx);
    this.servedStops.add(stopIdx);

    // 1. Alight passengers whose destination is this stop (or terminus)
    let alighted = 0;
    let surgeAlighted = 0;
    this.passengers = this.passengers.filter((grp) => {
      if (grp.destinationStopIndex <= stopIdx || stop.isTerminus) {
        alighted += grp.count;
        if (grp.surge) surgeAlighted += grp.count;
        return false;
      }
      return true;
    });

    let earned = 0;
    if (alighted > 0) {
      const baseFare = alighted * 4.5;
      const surgeBonus = surgeAlighted * 1.5;
      const delta = this.elapsedSec - stop.scheduledSec;
      const onTime = Math.abs(delta) <= 45;
      if (onTime && firstVisit) {
        this.streak += 1;
      } else if (delta > 60) {
        this.streak = 0;
      }
      const mult = 1 + Math.min(this.streak, 5) * 0.1;
      const onTimeBonus = onTime ? 5 : 0;
      earned = Math.round((baseFare + surgeBonus + onTimeBonus) * mult * 100) / 100;
      this.sessionFares = Math.round((this.sessionFares + earned) * 100) / 100;
      this.audio.playCashChime();
    }

    // 2. Board waiting passengers bound for downstream stops
    let boarded = 0;
    if (!stop.isTerminus) {
      const onboard = this.getOnboardCount();
      const waiting = this.waitingCounts[stopIdx] || 0;
      const room = Math.max(0, spec.capacity - onboard);
      boarded = Math.min(waiting, room);
      this.waitingCounts[stopIdx] = Math.max(0, waiting - boarded);

      if (boarded > 0) {
        const remainingStops = BOURKE_STOPS.length - 1 - stopIdx;
        let left = boarded;
        for (let k = 1; k <= remainingStops && left > 0; k++) {
          const dest = stopIdx + k;
          const share = k === remainingStops ? left : Math.max(1, Math.round(boarded / remainingStops));
          const count = Math.min(left, share);
          this.passengers.push({
            destinationStopIndex: dest,
            count,
            surge: this.chaos.crowdSurgeActive
          });
          left -= count;
        }
      }
    }

    if (stop.isTerminus) {
      this.shiftComplete = true;
      this.scoreSummary = `Shift Complete at Parliament Station! Total Fares: $${this.sessionFares.toFixed(2)} · Stops Served: ${this.servedStops.size}/${BOURKE_STOPS.length} · Max Streak: ${this.streak}x`;
      this.showAlert(this.scoreSummary, 10);
    } else if (earned > 0 || boarded > 0) {
      this.showAlert(
        `${stop.stopNumber} ${stop.name}: ${alighted} off (+$${earned.toFixed(2)}), ${boarded} boarded${this.streak > 1 ? ` · ${this.streak}x streak!` : ""}`,
        4
      );
    }
  }

  public getOnboardCount(): number {
    let sum = 0;
    for (const p of this.passengers) sum += p.count;
    return sum;
  }

  public step(dt: number): void {
    const safeDt = Math.min(dt, 0.05);
    this.elapsedSec += safeDt;

    if (this.alertTimer > 0) {
      this.alertTimer -= safeDt;
      if (this.alertTimer <= 0) this.alertBanner = null;
    }
    if (this.slipSoundCooldown > 0) this.slipSoundCooldown -= safeDt;

    // Auto-trigger dynamic Melbourne chaos events along the route
    if (!this.autoRainTriggered && this.distanceMeters > 340) {
      this.autoRainTriggered = true;
      if (!this.chaos.rainActive) this.triggerSuddenRain();
    }
    if (!this.autoCrowdTriggered && this.distanceMeters > 760) {
      this.autoCrowdTriggered = true;
      if (!this.chaos.crowdSurgeActive) this.triggerCrowdSurge();
    }
    if (!this.autoDiversionTriggered && this.distanceMeters > 1060) {
      this.autoDiversionTriggered = true;
      if (!this.chaos.diversionActive) this.triggerDiversion();
    }

    // Event timers
    if (this.chaos.rainActive && this.chaos.rainTimer > 0) {
      this.chaos.rainTimer -= safeDt;
      if (this.chaos.rainTimer <= 0) {
        this.chaos.rainActive = false;
      }
    }
    if (this.chaos.crowdSurgeActive && this.chaos.crowdSurgeTimer > 0) {
      this.chaos.crowdSurgeTimer -= safeDt;
      if (this.chaos.crowdSurgeTimer <= 0) {
        this.chaos.crowdSurgeActive = false;
      }
    }

    // Animate doors
    const targetDoor = this.doorsOpen ? 1 : 0;
    this.doorProgress += (targetDoor - this.doorProgress) * Math.min(1, safeDt * 5.5);

    // Move cleared hazards smoothly off the track
    for (const h of this.hazards) {
      if (h.cleared) {
        const targetX = h.type === "hookturn" ? -6.8 : 8.5;
        h.lateralX += (targetX - h.lateralX) * Math.min(1, safeDt * 3.5);
      }
    }

    // Live Ride-Along Autopilot
    if (this.rideAlong && !this.shiftComplete) {
      this.runRideAlongAutopilot(safeDt);
    }

    // Physics update
    const spec = TRAM_SPECS[this.tramClass];
    const zone = getSpeedLimitAt(this.distanceMeters);
    const maxMs = spec.maxSpeedKmh / 3.6;

    // Speed hold controller (manual mode)
    if (!this.rideAlong && this.speedHoldKmh !== null && !this.doorsOpen) {
      const targetMs = this.speedHoldKmh / 3.6;
      const diff = targetMs - this.speedMs;
      if (diff > 0.8) this.throttleNotch = 3;
      else if (diff > 0.2) this.throttleNotch = 1;
      else if (diff < -1.0) this.throttleNotch = -3;
      else if (diff < -0.2) this.throttleNotch = -1;
      else this.throttleNotch = 0;
    }

    let accel = 0;
    this.chaos.wheelSlip = false;

    if (this.doorsOpen) {
      // Interlock: cannot move with doors open
      accel = -spec.brakeMs2 * 1.4;
      this.throttleNotch = 0;
    } else if (this.throttleNotch > 0) {
      const tractionFactor = this.chaos.rainActive ? 0.82 : 1.0;
      accel = (this.throttleNotch / 4) * spec.accelMs2 * tractionFactor;
    } else if (this.throttleNotch < 0) {
      // Sudden Rain: ~40% longer braking distance -> 0.62x brake deceleration
      const brakeGrip = this.chaos.rainActive ? 0.62 : 1.0;
      accel = (this.throttleNotch / 4) * spec.brakeMs2 * brakeGrip;
      if (this.chaos.rainActive && this.speedMs > 2.5 && this.throttleNotch <= -3) {
        this.chaos.wheelSlip = true;
        if (this.slipSoundCooldown <= 0) {
          this.audio.playWheelSlip();
          this.slipSoundCooldown = 0.45;
        }
      }
    } else {
      // Gentle rolling drag
      accel = -0.09;
    }

    this.speedMs = Math.max(0, Math.min(maxMs, this.speedMs + accel * safeDt));
    const prevZ = this.distanceMeters;
    this.distanceMeters = Math.min(CORRIDOR_LENGTH_M, this.distanceMeters + this.speedMs * safeDt);

    // Track-switch turnout logic at z = 1215m..1365m
    if (prevZ < BYPASS_START_Z && this.distanceMeters >= BYPASS_START_Z) {
      if (this.chaos.pointsFlipped) {
        this.trackId = "bypass";
      } else {
        this.trackId = "eastbound";
      }
    }
    if (this.distanceMeters >= BYPASS_END_Z) {
      if (this.trackId === "bypass" && this.chaos.diversionActive && !this.chaos.diversionBonusAwarded) {
        this.chaos.diversionBonusAwarded = true;
        this.chaos.diversionResolved = true;
        this.sessionFares = Math.round((this.sessionFares + 25) * 100) / 100;
        this.audio.playCashChime();
        this.showAlert("DISPATCH REROUTE BONUS: +$25.00! Clean bypass around broken-down tram!", 5);
      }
      this.trackId = "eastbound";
    }

    // Broken-down tram collision guard if player missed flipping points
    if (
      this.chaos.diversionActive &&
      this.trackId === "eastbound" &&
      this.distanceMeters > this.chaos.diversionZ - 26 &&
      this.distanceMeters < this.chaos.diversionZ - 14
    ) {
      this.speedMs = 0;
      this.throttleNotch = -4;
      this.showAlert("EMERGENCY STOP! Blocked by broken-down tram — Press X & R or clear diversion.", 5);
    }

    // Hazard proximity warning
    this.hazardWarning = null;
    for (const h of this.hazards) {
      if (!h.cleared && h.z > this.distanceMeters && h.z - this.distanceMeters < 65) {
        this.hazardWarning = h.label;
        break;
      }
    }
    if (!this.hazardWarning && this.speedMs * 3.6 > zone.limitKmh + 4) {
      this.hazardWarning = `SPEEDING! Limit is ${zone.limitKmh} km/h (${zone.label})`;
    }
  }

  private runRideAlongAutopilot(dt: number): void {
    // Auto wipers in rain
    if (this.chaos.rainActive && !this.chaos.wipersOn) {
      this.chaos.wipersOn = true;
    }

    // Auto flip points before Swanston/Russell diversion
    if (this.chaos.diversionActive && !this.chaos.pointsFlipped && this.distanceMeters > 1130 && this.distanceMeters < BYPASS_START_Z) {
      this.flipTrackPoints();
    }

    // Auto bell for nearby hazards
    for (const h of this.hazards) {
      if (!h.cleared && h.z > this.distanceMeters && h.z - this.distanceMeters < 50) {
        h.cleared = true;
      }
    }

    // Handle door dwell at stops
    if (this.doorsOpen) {
      this.rideAlongDoorTimer -= dt;
      if (this.rideAlongDoorTimer <= 0) {
        this.doorsOpen = false;
      }
      this.throttleNotch = 0;
      return;
    }

    const nextStopIdx = this.getNextStopIndex();
    const nextStop = BOURKE_STOPS[nextStopIdx];
    const distToStop = nextStop.z - this.distanceMeters;

    // Stop & open doors at next unserved stop
    if (!this.servedStops.has(nextStopIdx) && Math.abs(distToStop) <= 6 && this.speedMs < 0.8) {
      this.speedMs = 0;
      this.doorsOpen = true;
      this.rideAlongDoorTimer = 2.6;
      this.serviceStop(nextStopIdx);
      return;
    }

    // Target speed based on speed zone, signals, and upcoming stop
    const zone = getSpeedLimitAt(this.distanceMeters);
    let targetKmh = zone.limitKmh - 2;

    // Obey red/amber signals ahead
    const sigAhead = this.getSignalAhead();
    if (sigAhead && sigAhead.state !== "proceed" && sigAhead.dist < 55) {
      targetKmh = sigAhead.dist < 14 ? 0 : Math.min(targetKmh, 12);
    }

    // Smooth deceleration into upcoming stop
    if (!this.servedStops.has(nextStopIdx) && distToStop < 75 && distToStop > -4) {
      const stopApproachKmh = Math.max(0, Math.sqrt(Math.max(0, distToStop) * 1.4) * 3.6);
      targetKmh = Math.min(targetKmh, stopApproachKmh);
    }

    const targetMs = targetKmh / 3.6;
    if (this.speedMs < targetMs - 0.6) {
      this.throttleNotch = 3;
    } else if (this.speedMs < targetMs - 0.15) {
      this.throttleNotch = 1;
    } else if (this.speedMs > targetMs + 1.0) {
      this.throttleNotch = -3;
    } else if (this.speedMs > targetMs + 0.25) {
      this.throttleNotch = -1;
    } else {
      this.throttleNotch = 0;
    }
  }

  private getSignalAhead(): { state: "proceed" | "caution" | "stop"; dist: number } | null {
    for (const sig of TRAFFIC_SIGNALS) {
      const d = sig.z - this.distanceMeters;
      if (d > 2 && d < 120) {
        return { state: getSignalState(sig, this.elapsedSec), dist: d };
      }
    }
    return null;
  }

  public getSnapshot(): SimHudSnapshot {
    const nextIdx = this.getNextStopIndex();
    const nextStop = BOURKE_STOPS[nextIdx];
    const inZoneIdx = this.getStopIndexInZone();
    const zone = getSpeedLimitAt(this.distanceMeters);
    const sigAhead = this.getSignalAhead();

    // Schedule delta relative to interpolated timetable
    const progress = this.distanceMeters / CORRIDOR_LENGTH_M;
    const expectedSec = progress * 660;
    const scheduleDeltaSec = Math.round(this.elapsedSec - expectedSec);

    return {
      tramClass: this.tramClass,
      cameraMode: this.cameraMode,
      rideAlong: this.rideAlong,
      speedKmh: Math.round(this.speedMs * 3.6),
      speedLimitKmh: zone.limitKmh,
      throttleNotch: this.throttleNotch,
      speedHoldKmh: this.speedHoldKmh,
      distanceMeters: Math.round(this.distanceMeters),
      corridorLength: CORRIDOR_LENGTH_M,
      trackId: this.trackId,
      doorsOpen: this.doorsOpen,
      doorProgress: this.doorProgress,
      inStopZone: inZoneIdx !== -1,
      currentStop: inZoneIdx !== -1 ? BOURKE_STOPS[inZoneIdx] : null,
      nextStop,
      nextStopDistMeters: Math.max(0, Math.round(nextStop.z - this.distanceMeters)),
      simTimeLabel: formatClock(this.elapsedSec),
      scheduleDeltaSec,
      passengersOnboard: this.getOnboardCount(),
      tramCapacity: TRAM_SPECS[this.tramClass].capacity,
      waitingAtNextStop: this.waitingCounts[nextIdx] || 0,
      sessionFares: this.sessionFares,
      streak: this.streak,
      stopsServed: this.servedStops.size,
      totalStops: BOURKE_STOPS.length,
      signalAheadState: sigAhead ? sigAhead.state : null,
      signalAheadDist: sigAhead ? Math.round(sigAhead.dist) : null,
      hazardWarning: this.hazardWarning,
      alertBanner: this.alertBanner,
      chaos: { ...this.chaos },
      shiftComplete: this.shiftComplete,
      scoreSummary: this.scoreSummary,
      osmSource: this.osmSource
    };
  }
}
