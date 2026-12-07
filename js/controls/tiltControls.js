/**
 * 2-akset vippestyring af spillepladen til både Windows PC (mus/touchpad/piletaster)
 * og Google Pixel 10a / Android (telefonens 3D-vinkelsensor / DeviceOrientation).
 *
 * På Pixel 10a omregnes telefonens orientering (beta, gamma + skærmrotation) via
 * tyngdevektoren på enhedssfæren (helt uden Euler gimbal-lock, uanset om telefonen
 * holdes fladt eller skråt op mod barnet), og kalibreres automatisk til den vinkel,
 * barnet holder telefonen i ved Start eller ved tryk på "Nulstil vinkel".
 */

export const MAX_TILT_RAD = (22.0 * Math.PI) / 180; // ±22° virtuelt bræt-vip
const PHONE_FULL_TILT_RAD = (17.5 * Math.PI) / 180; // ±17.5° fysisk vip med telefonen giver fuldt udslag
const DEG2RAD = Math.PI / 180;

export function getScreenAngleDeg() {
  if (typeof window === 'undefined') return 0;
  if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') {
    return window.screen.orientation.angle;
  }
  if (typeof window.orientation === 'number') {
    return window.orientation;
  }
  return 0;
}

/**
 * Beregner Jordens "Op"-enhedsvektor i skærmens aktuelle koordinatsystem
 * (+X = skærmens højre kant, +Y = skærmens øverste kant, +Z = ud af skærmen mod spilleren).
 * Denne vektor er 100% kontinuert på hele sfæren uden gimbal-lock ved lodret skærm.
 */
export function computeScreenUpVector(betaDeg, gammaDeg, screenAngleDeg = 0) {
  const b = betaDeg * DEG2RAD;
  const g = gammaDeg * DEG2RAD;

  // Jordens Op-vektor i telefonens fysiske portræt-koordinater
  const udx = -Math.sin(g) * Math.cos(b);
  const udy = Math.sin(b);
  const udz = Math.cos(g) * Math.cos(b);

  // Roter ind i skærmens aktuelle visningsretning (0°, 90°, 180°, 270°)
  const rad = screenAngleDeg * DEG2RAD;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  const usx = udx * cosA - udy * sinA;
  const usy = udx * sinA + udy * cosA;
  const usz = udz;

  return { x: usx, y: usy, z: usz };
}

/**
 * Opbygger en ortonormal kalibrerings-basis (xc, yc, zc) ud fra telefonens neutrale
 * holdevinkel u0, så (u0 -> flad spilleplade) uanset hvordan barnet sidder med telefonen.
 */
export function buildCalibrationBasis(u0) {
  let zx = u0.x;
  let zy = u0.y;
  let zz = u0.z;

  // Hvis telefonen holdes med skærmen ned mod gulvet eller ekstremt på højkant, brug behagelig standardvinkel (~28°)
  const len = Math.hypot(zx, zy, zz);
  if (len < 0.5 || zz < -0.25 || Math.abs(zx) > 0.94) {
    zx = 0;
    zy = Math.sin(28 * DEG2RAD);
    zz = Math.cos(28 * DEG2RAD);
  } else {
    zx /= len;
    zy /= len;
    zz /= len;
  }

  // Projektér skærmens vandrette højre-akse (1, 0, 0) vinkelret på zc
  let xx = 1.0 - zx * zx;
  let xy = -zx * zy;
  let xz = -zx * zz;
  const xLen = Math.hypot(xx, xy, xz);
  xx /= xLen;
  xy /= xLen;
  xz /= xLen;

  // yc = zc x xc (peger langs skærmens opadgående retning i kalibreret plan)
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  return {
    xc: { x: xx, y: xy, z: xz },
    yc: { x: yx, y: yy, z: yz },
    zc: { x: zx, y: zy, z: zz }
  };
}

/**
 * Omregner aktuel skærm-op-vektor us relativt til kalibrerings-basisen til normaliseret vip [-1..1].
 * - normX > 0: højre kant vippet ned -> kuglen ruller mod højre (+X)
 * - normY < 0: øverste kant vippet ned/frem -> kuglen ruller fremad (-Z)
 */
export function computeRelativeTilt(us, basis, sensitivity = 1.0) {
  const px = us.x * basis.xc.x + us.y * basis.xc.y + us.z * basis.xc.z;
  const py = us.x * basis.yc.x + us.y * basis.yc.y + us.z * basis.yc.z;
  const pz = Math.max(0.18, us.x * basis.zc.x + us.y * basis.zc.y + us.z * basis.zc.z);

  const tiltRightRad = Math.atan2(-px, pz);
  const tiltDownRad = Math.atan2(py, pz);

  let nx = (tiltRightRad / PHONE_FULL_TILT_RAD) * sensitivity;
  let ny = (tiltDownRad / PHONE_FULL_TILT_RAD) * sensitivity;

  const mag = Math.hypot(nx, ny);
  const deadzone = 0.065; // ~1.1° rolig hvilezone så små håndbevægelser ikke ryster pladen
  if (mag < deadzone) {
    nx = 0;
    ny = 0;
  } else {
    const rescaled = (mag - deadzone) / (1.0 - deadzone);
    const clamped = Math.min(1.0, rescaled);
    nx = (nx / mag) * clamped;
    ny = (ny / mag) * clamped;
  }

  return {
    normX: Math.max(-1, Math.min(1, nx)),
    normY: Math.max(-1, Math.min(1, ny))
  };
}

export class BoardTiltController {
  constructor() {
    this.normX = 0;
    this.normY = 0;
    this.pitchX = 0;
    this.rollZ = 0;
    this.sensitivity = 1.0;
    this.paused = false;
    this.enabled = false;

    // Mobil / sensor-tilstand
    this.isMobileDevice = this._detectMobile();
    this.sensorActive = false;
    this.sensorAvailable = false;
    this.lastScreenUp = null;
    this.calibBasis = buildCalibrationBasis({ x: 0, y: Math.sin(25 * DEG2RAD), z: Math.cos(25 * DEG2RAD) });
    this._needsAutoCalibrate = true;
    this._touchAnchor = null;

    this.onSensorStatusChange = null;

    this._bindEvents();
  }

  _detectMobile() {
    if (typeof window === 'undefined') return false;
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const ua = navigator.userAgent || '';
    return Boolean(coarse || /Android|Pixel|Mobile|iPhone|iPad/i.test(ua));
  }

  _bindEvents() {
    // 1) PC Musestyring (ignoreres når telefonens vippe-sensor styrer)
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled || this.paused || this.sensorActive || this.isMobileDevice) return;
      const cx = window.innerWidth * 0.5;
      const cy = window.innerHeight * 0.54;
      const halfSpanX = Math.max(180, window.innerWidth * 0.38);
      const halfSpanY = Math.max(150, window.innerHeight * 0.36);

      let nx = ((e.clientX - cx) / halfSpanX) * this.sensitivity;
      let ny = ((e.clientY - cy) / halfSpanY) * this.sensitivity;

      const mag = Math.hypot(nx, ny);
      const deadzone = 0.05;
      if (mag < deadzone) {
        nx = 0;
        ny = 0;
      } else if (mag > 1.0) {
        nx /= mag;
        ny /= mag;
      }

      this.normX = Math.max(-1, Math.min(1, nx));
      this.normY = Math.max(-1, Math.min(1, ny));
    });

    // 2) Telefonens 3D-vinkelsensor (Pixel 10a / Android Chrome)
    this._handleDeviceOrientation = (e) => {
      if (e.beta === null || e.gamma === null) return;
      const up = computeScreenUpVector(e.beta, e.gamma, getScreenAngleDeg());
      this.lastScreenUp = up;

      if (!this.sensorAvailable) {
        this.sensorAvailable = true;
        this.sensorActive = true;
        if (this.onSensorStatusChange) {
          this.onSensorStatusChange(true);
        }
      }

      if (this._needsAutoCalibrate) {
        this.calibBasis = buildCalibrationBasis(up);
        this._needsAutoCalibrate = false;
      }

      if (!this.enabled || this.paused) return;

      const rel = computeRelativeTilt(up, this.calibBasis, this.sensitivity);
      this.normX = rel.normX;
      this.normY = rel.normY;
    };

    window.addEventListener('deviceorientation', this._handleDeviceOrientation, true);

    // Re-kalibrér automatisk hvis barnet vender telefonen mellem portræt og landskab
    const onOrientationFlip = () => {
      if (this.sensorActive) {
        setTimeout(() => {
          this._needsAutoCalibrate = true;
        }, 260);
      }
    };
    if (window.screen && window.screen.orientation) {
      window.screen.orientation.addEventListener('change', onOrientationFlip);
    }
    window.addEventListener('orientationchange', onOrientationFlip);

    // 3) Touch-træk på skærmen som sikkerheds-reserve, hvis vinkelsensor er blokeret (fx uden HTTPS)
    window.addEventListener(
      'touchstart',
      (e) => {
        if (!this.enabled || this.paused || this.sensorActive) return;
        if (e.target && e.target.closest('button, input, .hud-panel')) return;
        const t = e.touches[0];
        if (t) {
          this._touchAnchor = { x: t.clientX, y: t.clientY, baseX: this.normX, baseY: this.normY };
        }
      },
      { passive: true }
    );

    window.addEventListener(
      'touchmove',
      (e) => {
        if (!this.enabled || this.paused || this.sensorActive || !this._touchAnchor) return;
        const t = e.touches[0];
        if (!t) return;
        const span = Math.min(window.innerWidth, window.innerHeight) * 0.32;
        const nx = this._touchAnchor.baseX + ((t.clientX - this._touchAnchor.x) / Math.max(80, span)) * this.sensitivity;
        const ny = this._touchAnchor.baseY + ((t.clientY - this._touchAnchor.y) / Math.max(80, span)) * this.sensitivity;
        const mag = Math.hypot(nx, ny);
        this.normX = mag > 1 ? nx / mag : nx;
        this.normY = mag > 1 ? ny / mag : ny;
      },
      { passive: true }
    );

    window.addEventListener('touchend', () => {
      this._touchAnchor = null;
    });

    // 4) Piletaster på PC
    this._keys = new Set();
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        this._keys.add(e.key);
      }
    });
    window.addEventListener('keyup', (e) => {
      this._keys.delete(e.key);
    });
  }

  /**
   * Anmoder om sensor-adgang (kræves på visse browsere ved brugerklik) og kalibrerer nuværende holdevinkel.
   */
  async activateMobileSensorsAndCalibrate() {
    if (
      typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function'
    ) {
      try {
        const state = await DeviceOrientationEvent.requestPermission();
        if (state === 'granted') {
          window.addEventListener('deviceorientation', this._handleDeviceOrientation, true);
        }
      } catch {
        // Fortsæt med eksisterende lytter / fallback
      }
    }
    this.calibrateCurrentAngle();
  }

  /**
   * Sætter telefonens nuværende vinkel som "flad/vandret spilleplade".
   */
  calibrateCurrentAngle() {
    if (this.lastScreenUp) {
      this.calibBasis = buildCalibrationBasis(this.lastScreenUp);
      this._needsAutoCalibrate = false;
    } else {
      this._needsAutoCalibrate = true;
    }
    this.normX = 0;
    this.normY = 0;
  }

  setSensitivity(val) {
    this.sensitivity = Math.max(0.4, Math.min(2.2, Number(val) || 1.0));
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (this.paused) {
      this.normX = 0;
      this.normY = 0;
    }
  }

  togglePause() {
    this.setPaused(!this.paused);
    return this.paused;
  }

  setNormalizedTilt(nx, ny) {
    this.normX = Math.max(-1, Math.min(1, nx));
    this.normY = Math.max(-1, Math.min(1, ny));
  }

  update(dt, boardGroup) {
    if (!this.paused && this._keys.size > 0) {
      let kx = 0;
      let ky = 0;
      if (this._keys.has('ArrowLeft')) kx -= 0.85;
      if (this._keys.has('ArrowRight')) kx += 0.85;
      if (this._keys.has('ArrowUp')) ky -= 0.85;
      if (this._keys.has('ArrowDown')) ky += 0.85;
      this.normX = kx;
      this.normY = ky;
    }

    const targetPitchX = this.paused ? 0 : this.normY * MAX_TILT_RAD;
    const targetRollZ = this.paused ? 0 : -this.normX * MAX_TILT_RAD;

    const smooth = 1.0 - Math.exp(-10.0 * Math.min(0.05, dt));
    this.pitchX += (targetPitchX - this.pitchX) * smooth;
    this.rollZ += (targetRollZ - this.rollZ) * smooth;

    if (boardGroup) {
      boardGroup.rotation.order = 'XYZ';
      boardGroup.rotation.x = this.pitchX;
      boardGroup.rotation.z = this.rollZ;
    }

    return {
      pitchX: this.pitchX,
      rollZ: this.rollZ,
      normX: this.normX,
      normY: this.normY
    };
  }
}
