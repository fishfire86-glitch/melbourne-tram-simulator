import type { SimHudSnapshot, TramClassId } from "../types";
import { BOURKE_STOPS } from "../data/bourkeCorridor";

export interface HudCallbacks {
  onSelectTram: (cls: TramClassId) => void;
  onToggleCamera: () => void;
  onToggleRideAlong: () => void;
  onThrottle: (delta: number) => void;
  onEmergencyBrake: () => void;
  onToggleDoors: () => void;
  onBell: () => void;
  onHorn: () => void;
  onWipers: () => void;
  onFlipPoints: () => void;
  onRestart: () => void;
  onTriggerRain: () => void;
  onTriggerCrowd: () => void;
  onTriggerDiversion: () => void;
  onToggleMute: () => boolean;
}

export class TramHud {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;

  private speedVal!: HTMLElement;
  private limitVal!: HTMLElement;
  private notchVal!: HTMLElement;
  private nextStopEl!: HTMLElement;
  private clockEl!: HTMLElement;
  private deltaEl!: HTMLElement;
  private faresEl!: HTMLElement;
  private paxEl!: HTMLElement;
  private signalPill!: HTMLElement;
  private progressFill!: HTMLElement;
  private alertEl!: HTMLElement;
  private warnEl!: HTMLElement;
  private rideBanner!: HTMLElement;
  private cabOverlay!: HTMLElement;
  private wiperLeft!: HTMLElement;
  private wiperRight!: HTMLElement;
  private slipBadge!: HTMLElement;
  private camBtn!: HTMLButtonElement;
  private rideBtn!: HTMLButtonElement;
  private doorsBtn!: HTMLButtonElement;
  private pointsBtn!: HTMLButtonElement;
  private rainBtn!: HTMLButtonElement;
  private crowdBtn!: HTMLButtonElement;
  private divBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private fleetBtns: HTMLButtonElement[] = [];

  private wiperPhase = 0;

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.root = container;
    this.callbacks = callbacks;
    this.renderSkeleton();
  }

  private renderSkeleton(): void {
    this.root.innerHTML = `
      <div class="cab-overlay" id="cab-overlay">
        <div class="cab-pillar cab-pillar-left"></div>
        <div class="cab-pillar cab-pillar-right"></div>
        <div class="cab-header">ROUTE 86 / 96 · BOURKE ST · PARLIAMENT</div>
        <div class="wiper wiper-left" id="wiper-left"></div>
        <div class="wiper wiper-right" id="wiper-right"></div>
        <div class="cab-dash"></div>
      </div>

      <div class="hud-top">
        <div class="hud-brand">
          <div class="ptv-badge">86/96</div>
          <div>
            <div class="brand-title">Melbourne Tram Simulator</div>
            <div class="brand-sub">Bourke St Corridor · Southern Cross → Parliament</div>
          </div>
        </div>

        <div class="hud-telemetry">
          <div class="stat-card">
            <span class="stat-label">PTV TIME</span>
            <span class="stat-val" id="hud-clock">08:30:00</span>
            <span class="stat-sub" id="hud-delta">On time</span>
          </div>
          <div class="stat-card">
            <span class="stat-label">NEXT STOP</span>
            <span class="stat-val" id="hud-next-stop">Stop 1 Southern Cross</span>
            <span class="stat-sub" id="hud-pax">0 / 165 pax</span>
          </div>
          <div class="stat-card">
            <span class="stat-label">FARES BANK</span>
            <span class="stat-val fare-val" id="hud-fares">$0.00</span>
            <span class="stat-sub" id="hud-signal">WHITE T · PROCEED</span>
          </div>
        </div>

        <div class="hud-top-actions">
          <button class="pill-btn accent-btn" id="btn-ride" title="Live Ride-Along (L)">Live Ride-Along (L)</button>
          <button class="pill-btn" id="btn-cam" title="Toggle Camera (G)">Chase Cam (G)</button>
          <button class="pill-btn" id="btn-mute" title="Mute Audio">🔊</button>
          <button class="pill-btn" id="btn-restart" title="Restart Shift (R)">↺</button>
        </div>
      </div>

      <div class="ride-along-banner" id="ride-banner" style="display:none">
        <span class="live-dot"></span>
        <span><strong>LIVE GPS · PTV SYNC</strong> — Commuter Ride-Along active on Bourke St</span>
        <button class="takeover-btn" id="btn-takeover">Take Over &amp; Drive</button>
      </div>

      <div class="banner-stack">
        <div class="alert-banner" id="hud-alert" style="display:none"></div>
        <div class="warn-banner" id="hud-warn" style="display:none"></div>
        <div class="slip-badge" id="hud-slip" style="display:none">⚠ WHEEL SLIP — WET RAILS</div>
      </div>

      <div class="hud-bottom">
        <div class="progress-wrap">
          <div class="progress-bar"><div class="progress-fill" id="hud-progress"></div></div>
          <div class="look-hint">Drag: 360° Look · Scroll: Zoom · C: Recenter</div>
        <div class="progress-stops">
            ${BOURKE_STOPS.map((s) => `<span>${s.stopNumber.replace("Stop ", "#")}</span>`).join("")}
          </div>
        </div>

        <div class="bottom-row">
          <div class="speedo-panel">
            <div class="speed-readout">
              <span class="speed-num" id="hud-speed">0</span>
              <span class="speed-unit">km/h</span>
            </div>
            <div class="speed-meta">
              <span class="limit-ring" id="hud-limit">40</span>
              <span class="notch-pill" id="hud-notch">COAST</span>
            </div>
          </div>

          <div class="control-strip">
            <button class="ctrl-btn" id="btn-brake">− Brake (S)</button>
            <button class="ctrl-btn primary" id="btn-throttle">+ Power (W)</button>
            <button class="ctrl-btn danger" id="btn-ebrake">E-Brake</button>
            <button class="ctrl-btn" id="btn-doors">Doors (O)</button>
            <button class="ctrl-btn" id="btn-bell">Bell (B)</button>
            <button class="ctrl-btn" id="btn-horn">Horn (H)</button>
            <button class="ctrl-btn" id="btn-wipers">Wipers (V)</button>
            <button class="ctrl-btn" id="btn-points">Points (X)</button>
          </div>

          <div class="meta-strip">
            <div class="fleet-group" role="group" aria-label="Tram Fleet">
              <button class="mini-btn" data-tram="W8">W8</button>
              <button class="mini-btn" data-tram="B2">B2</button>
              <button class="mini-btn active" data-tram="E">E-Class</button>
            </div>
            <div class="events-group" role="group" aria-label="Melbourne Events">
              <span class="events-label">Events:</span>
              <button class="mini-btn" id="evt-rain">🌧 Rain</button>
              <button class="mini-btn" id="evt-crowd">🏟 Surge</button>
              <button class="mini-btn" id="evt-divert">🔀 Divert</button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.speedVal = this.root.querySelector("#hud-speed")!;
    this.limitVal = this.root.querySelector("#hud-limit")!;
    this.notchVal = this.root.querySelector("#hud-notch")!;
    this.nextStopEl = this.root.querySelector("#hud-next-stop")!;
    this.clockEl = this.root.querySelector("#hud-clock")!;
    this.deltaEl = this.root.querySelector("#hud-delta")!;
    this.faresEl = this.root.querySelector("#hud-fares")!;
    this.paxEl = this.root.querySelector("#hud-pax")!;
    this.signalPill = this.root.querySelector("#hud-signal")!;
    this.progressFill = this.root.querySelector("#hud-progress")!;
    this.alertEl = this.root.querySelector("#hud-alert")!;
    this.warnEl = this.root.querySelector("#hud-warn")!;
    this.rideBanner = this.root.querySelector("#ride-banner")!;
    this.cabOverlay = this.root.querySelector("#cab-overlay")!;
    this.wiperLeft = this.root.querySelector("#wiper-left")!;
    this.wiperRight = this.root.querySelector("#wiper-right")!;
    this.slipBadge = this.root.querySelector("#hud-slip")!;

    this.camBtn = this.root.querySelector("#btn-cam")!;
    this.rideBtn = this.root.querySelector("#btn-ride")!;
    this.doorsBtn = this.root.querySelector("#btn-doors")!;
    this.pointsBtn = this.root.querySelector("#btn-points")!;
    this.rainBtn = this.root.querySelector("#evt-rain")!;
    this.crowdBtn = this.root.querySelector("#evt-crowd")!;
    this.divBtn = this.root.querySelector("#evt-divert")!;
    this.muteBtn = this.root.querySelector("#btn-mute")!;
    this.fleetBtns = Array.from(this.root.querySelectorAll<HTMLButtonElement>("[data-tram]"));

    // Wire click events
    this.rideBtn.addEventListener("click", () => this.callbacks.onToggleRideAlong());
    this.root.querySelector("#btn-takeover")!.addEventListener("click", () => this.callbacks.onToggleRideAlong());
    this.camBtn.addEventListener("click", () => this.callbacks.onToggleCamera());
    this.root.querySelector("#btn-restart")!.addEventListener("click", () => this.callbacks.onRestart());
    this.muteBtn.addEventListener("click", () => {
      const muted = this.callbacks.onToggleMute();
      this.muteBtn.textContent = muted ? "🔇" : "🔊";
    });

    this.root.querySelector("#btn-throttle")!.addEventListener("click", () => this.callbacks.onThrottle(1));
    this.root.querySelector("#btn-brake")!.addEventListener("click", () => this.callbacks.onThrottle(-1));
    this.root.querySelector("#btn-ebrake")!.addEventListener("click", () => this.callbacks.onEmergencyBrake());
    this.doorsBtn.addEventListener("click", () => this.callbacks.onToggleDoors());
    this.root.querySelector("#btn-bell")!.addEventListener("click", () => this.callbacks.onBell());
    this.root.querySelector("#btn-horn")!.addEventListener("click", () => this.callbacks.onHorn());
    this.root.querySelector("#btn-wipers")!.addEventListener("click", () => this.callbacks.onWipers());
    this.pointsBtn.addEventListener("click", () => this.callbacks.onFlipPoints());

    this.rainBtn.addEventListener("click", () => this.callbacks.onTriggerRain());
    this.crowdBtn.addEventListener("click", () => this.callbacks.onTriggerCrowd());
    this.divBtn.addEventListener("click", () => this.callbacks.onTriggerDiversion());

    for (const btn of this.fleetBtns) {
      btn.addEventListener("click", () => {
        const cls = btn.dataset.tram as TramClassId;
        this.callbacks.onSelectTram(cls);
      });
    }
  }

  public update(snap: SimHudSnapshot, dt: number): void {
    this.speedVal.textContent = String(snap.speedKmh);
    this.limitVal.textContent = String(snap.speedLimitKmh);
    this.limitVal.classList.toggle("over-limit", snap.speedKmh > snap.speedLimitKmh + 2);

    if (snap.rideAlong) {
      this.notchVal.textContent = "AUTO";
    } else if (snap.speedHoldKmh !== null) {
      this.notchVal.textContent = `HOLD ${snap.speedHoldKmh}`;
    } else if (snap.throttleNotch > 0) {
      this.notchVal.textContent = `P${snap.throttleNotch}`;
    } else if (snap.throttleNotch < 0) {
      this.notchVal.textContent = `B${Math.abs(snap.throttleNotch)}`;
    } else {
      this.notchVal.textContent = "COAST";
    }

    this.clockEl.textContent = snap.simTimeLabel;
    const deltaStr =
      Math.abs(snap.scheduleDeltaSec) <= 10
        ? "On time"
        : snap.scheduleDeltaSec > 0
          ? `+${snap.scheduleDeltaSec}s late`
          : `${snap.scheduleDeltaSec}s early`;
    this.deltaEl.textContent = deltaStr;

    this.nextStopEl.textContent = `${snap.nextStop.stopNumber} ${snap.nextStop.name} (${snap.nextStopDistMeters}m)`;
    this.paxEl.textContent = `${snap.passengersOnboard}/${snap.tramCapacity} pax · ${snap.waitingAtNextStop} waiting`;
    this.faresEl.textContent = `$${snap.sessionFares.toFixed(2)}`;

    if (snap.signalAheadState === "stop") {
      this.signalPill.textContent = `STOP · ${snap.signalAheadDist}m`;
      this.signalPill.className = "stat-sub sig-stop";
    } else if (snap.signalAheadState === "caution") {
      this.signalPill.textContent = `CAUTION · ${snap.signalAheadDist}m`;
      this.signalPill.className = "stat-sub sig-caution";
    } else {
      this.signalPill.textContent = "WHITE T · PROCEED";
      this.signalPill.className = "stat-sub sig-go";
    }

    const pct = Math.min(100, Math.max(0, (snap.distanceMeters / snap.corridorLength) * 100));
    this.progressFill.style.width = `${pct.toFixed(1)}%`;

    this.rideBanner.style.display = snap.rideAlong ? "flex" : "none";
    this.rideBtn.classList.toggle("active", snap.rideAlong);
    this.camBtn.textContent = snap.cameraMode === "cab" ? "Cab Cam (G)" : "Chase Cam (G)";

    this.doorsBtn.classList.toggle("active", snap.doorsOpen);
    this.doorsBtn.textContent = snap.doorsOpen ? "Close Doors (O)" : snap.inStopZone ? "Open Doors (O) ●" : "Doors (O)";

    this.pointsBtn.classList.toggle("active", snap.chaos.pointsFlipped);
    this.pointsBtn.textContent = snap.chaos.pointsFlipped ? "Points: BYPASS (X)" : "Points: MAIN (X)";

    this.rainBtn.classList.toggle("active", snap.chaos.rainActive);
    this.crowdBtn.classList.toggle("active", snap.chaos.crowdSurgeActive);
    this.divBtn.classList.toggle("active", snap.chaos.diversionActive);

    for (const btn of this.fleetBtns) {
      btn.classList.toggle("active", btn.dataset.tram === snap.tramClass);
    }

    this.alertEl.style.display = snap.alertBanner ? "block" : "none";
    if (snap.alertBanner) this.alertEl.textContent = snap.alertBanner;

    this.warnEl.style.display = snap.hazardWarning ? "block" : "none";
    if (snap.hazardWarning) this.warnEl.textContent = snap.hazardWarning;

    this.slipBadge.style.display = snap.chaos.wheelSlip ? "block" : "none";

    // Cab overlay + animated windshield wipers
    const inCab = snap.cameraMode === "cab";
    this.cabOverlay.style.display = inCab ? "block" : "none";
    if (inCab && snap.chaos.wipersOn) {
      this.wiperPhase += dt * 4.4;
      const angle = Math.sin(this.wiperPhase) * 34;
      this.wiperLeft.style.transform = `rotate(${angle.toFixed(1)}deg)`;
      this.wiperRight.style.transform = `rotate(${angle.toFixed(1)}deg)`;
    } else if (inCab) {
      this.wiperLeft.style.transform = "rotate(-32deg)";
      this.wiperRight.style.transform = "rotate(-32deg)";
    }
  }
}
