/**
 * Hovedindgang til 3D Bogstav-Landskab (4–6 år).
 * Samler Three.js-scenen, 30°-kameraet set ind fra den forreste kant,
 * den vippende 3D-spilleplade med jordlags-kanter, kuglefysikken,
 * det fast svævende 3D-ord på himlen samt dansk lyd og HUD.
 */

import * as THREE from 'three';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { DanishAudioService } from './audio/danishAudio.js';
import { createTerrainMeshGroup } from './world/terrain.js';
import { createGeologicalEdgesGroup } from './world/geologicalEdges.js';
import { createSceneryProps } from './world/sceneryProps.js';
import { LetterStationsManager } from './world/letterStations.js';
import { BallTrailManager } from './world/ballTrail.js';
import { SkyWordDisplay } from './world/skyWord.js';
import { BallPhysicsEngine } from './physics/ballPhysics.js';
import { BoardTiltController, MAX_TILT_RAD } from './controls/tiltControls.js';
import { WordGameManager } from './game/wordManager.js';

class BogstavLandskabApp {
  constructor() {
    this.container = document.getElementById('canvas-container');
    this.audio = new DanishAudioService();
    this.tiltControls = new BoardTiltController();
    this.started = false;

    this._initRendererAndScene();
    this._initCamera30Deg();
    this._initLightsAndSkyDecor();
    this._initUIElements();

    this.clock = new THREE.Clock();
    this.elapsed = 0;

    this._loadFontAndBuildWorld();
  }

  _initRendererAndScene() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xc7ebff, 44, 92);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.container.appendChild(this.renderer.domElement);

    window.addEventListener('resize', () => this._onResize());
  }

  /**
   * Placerer kameraet ca. 30° oppe fra vandret ind mod pladens forkant (+Z).
   * På små skærme (fx Google Pixel 10a) zoomer kameraet automatisk tættere ind så
   * brættet og kuglen fylder skærmen godt ud, og kameraet glider blødt med kuglen.
   */
  _initCamera30Deg() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(44, aspect, 0.5, 160);

    const isSmallOrMobile =
      this.tiltControls.isMobileDevice || window.innerHeight <= 540 || window.innerWidth <= 980;
    // Standard på telefon = 'close' (Tæt), standard på stor PC-skærm = 'overview' (Overblik)
    this.zoomMode = isSmallOrMobile ? 'close' : 'overview';
    this._camLookPos = new THREE.Vector3(0, 0.8, -0.4);
    this._camDistCurrent = isSmallOrMobile ? 26.5 : 35.8;
    this._pinchStartDist = null;
    this._pinchBaseCamDist = null;
    this._customCamDist = null;

    this._updateCameraFraming(aspect, 1.0);
    this._bindZoomGestures();
  }

  _isCompactScreen() {
    return window.innerHeight <= 520 || window.innerWidth <= 960;
  }

  _getTargetCameraParams(aspect) {
    // På velkomstskærmen viser vi hele brættet pænt i baggrunden, og zoomer ind ved Start
    const effectiveMode = !this.started && this.zoomMode !== 'overview' ? 'overview_mobile' : this.zoomMode;

    let dist;
    if (this._customCamDist !== null && this.started) {
      dist = this._customCamDist;
    } else if (effectiveMode === 'closer') {
      dist = 14.5;
    } else if (effectiveMode === 'close') {
      dist = 19.2;
    } else if (effectiveMode === 'overview_mobile' || (effectiveMode === 'overview' && this._isCompactScreen())) {
      // På 20:9 mobilskærm fylder hele brættet bredden flot ud ved afstand ~26.8 (mod 35.8 på PC)
      dist = aspect >= 1.8 ? 26.8 : 30.5;
    } else {
      const baseDist = 35.8;
      dist = aspect < 1.55 ? baseDist * (1.55 / Math.max(0.85, aspect)) * 0.94 : baseDist;
    }

    // Jo tættere vi er zoomet ind, desto mere følger kameraet blødt med kuglens (x, z)-position
    const zoomCloseness = Math.max(0, Math.min(1, (28.0 - dist) / (28.0 - 14.0)));
    const followFactor = zoomCloseness * 0.78;
    const lookY = 1.02 - zoomCloseness * 0.56;
    const baseLookZ = -0.65 + zoomCloseness * 0.75;

    let targetX = 0;
    let targetZ = baseLookZ;
    if (this.ballPhysics && followFactor > 0.01) {
      const maxPanX = 3.5 + zoomCloseness * 6.2;
      const maxPanZ = 2.4 + zoomCloseness * 4.0;
      targetX = Math.max(-maxPanX, Math.min(maxPanX, this.ballPhysics.x * followFactor));
      targetZ =
        baseLookZ +
        Math.max(-maxPanZ, Math.min(maxPanZ, (this.ballPhysics.z - 0.5) * followFactor));
    }

    return { dist, targetX, targetY: lookY, targetZ };
  }

  _updateCameraFraming(aspect, dt = 0.016) {
    const elevationRad = (30 * Math.PI) / 180; // Bevarer altid 30 graders vinkel ind fra forkanten
    const params = this._getTargetCameraParams(aspect);

    const smooth = dt >= 0.9 ? 1.0 : 1.0 - Math.exp(-4.2 * Math.min(0.05, dt));
    this._camDistCurrent += (params.dist - this._camDistCurrent) * smooth;
    this._camLookPos.x += (params.targetX - this._camLookPos.x) * smooth;
    this._camLookPos.y += (params.targetY - this._camLookPos.y) * smooth;
    this._camLookPos.z += (params.targetZ - this._camLookPos.z) * smooth;

    const camY = this._camLookPos.y + this._camDistCurrent * Math.sin(elevationRad);
    const camZ = this._camLookPos.z + this._camDistCurrent * Math.cos(elevationRad);

    this.camera.aspect = aspect;
    this.camera.position.set(this._camLookPos.x, camY, camZ);
    this.camera.lookAt(this._camLookPos);
    this.camera.updateProjectionMatrix();
  }

  _bindZoomGestures() {
    // To-finger knib-zoom på Pixel 10a + musehjul på PC
    window.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 2) {
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          this._pinchStartDist = Math.hypot(dx, dy);
          this._pinchBaseCamDist = this._camDistCurrent;
        }
      },
      { passive: true }
    );

    window.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length === 2 && this._pinchStartDist > 20) {
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          const curDist = Math.hypot(dx, dy);
          const scale = this._pinchStartDist / Math.max(20, curDist);
          this._customCamDist = Math.max(13.8, Math.min(34.0, this._pinchBaseCamDist * scale));
          if (this.elZoomLabel) this.elZoomLabel.textContent = 'Fri';
        }
      },
      { passive: true }
    );

    window.addEventListener('touchend', (e) => {
      if (e.touches.length < 2) {
        this._pinchStartDist = null;
      }
    });

    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.started) return;
        this._customCamDist = Math.max(
          13.8,
          Math.min(36.0, (this._customCamDist ?? this._camDistCurrent) + e.deltaY * 0.014)
        );
        if (this.elZoomLabel) this.elZoomLabel.textContent = 'Fri';
      },
      { passive: true }
    );
  }

  cycleZoomMode() {
    this._customCamDist = null;
    const order = ['close', 'closer', 'overview'];
    const nextIdx = (order.indexOf(this.zoomMode) + 1) % order.length;
    this.zoomMode = order[nextIdx];
    this._syncZoomButtonLabel();

    const descriptions = {
      close: '🔍 Zoom: Tæt på bræt & bold',
      closer: '🔍 Zoom: Ekstra tæt på bolden',
      overview: '🔍 Zoom: Fuldt overblik over brættet'
    };
    this._showBanner(descriptions[this.zoomMode], '', 1700);
  }

  _syncZoomButtonLabel() {
    if (!this.elZoomLabel) return;
    const labels = {
      close: 'Tæt',
      closer: 'Ekstra tæt',
      overview: 'Overblik'
    };
    this.elZoomLabel.textContent = labels[this.zoomMode] || 'Zoom';
  }

  _initLightsAndSkyDecor() {
    const hemi = new THREE.HemisphereLight(0xe6f6ff, 0x6b8c49, 0.92);
    this.scene.add(hemi);

    // Lavere, skråt indfaldende sollys fra siden så bakker og lavninger kaster tydelige bløde skygger
    const sun = new THREE.DirectionalLight(0xfff4d6, 1.88);
    sun.position.set(25, 13.8, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -21;
    sun.shadow.camera.right = 21;
    sun.shadow.camera.top = 18;
    sun.shadow.camera.bottom = -18;
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 68;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.035;
    this.scene.add(sun);

    // Køligt himmel-modlys fra modsatte side så skyggesider bevarer dybde og farve
    const fill = new THREE.DirectionalLight(0xaadfff, 0.42);
    fill.position.set(-22, 11, 10);
    this.scene.add(fill);

    // Enkelte bløde pynteskyer højt på himlen i siderne
    this.bgClouds = [];
    const cloudSpots = [
      { x: -18, y: 11.2, z: -22, s: 1.25 },
      { x: 19, y: 10.6, z: -21, s: 1.15 },
      { x: -24, y: 7.2, z: -18, s: 0.9 }
    ];
    const cMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      transparent: true,
      opacity: 0.78
    });
    for (const cs of cloudSpots) {
      const cg = new THREE.Group();
      [-1.1, 0, 1.1].forEach((ox, idx) => {
        const m = new THREE.Mesh(
          new THREE.SphereGeometry(idx === 1 ? 1.35 : 0.98, 14, 12),
          cMat
        );
        m.position.set(ox, idx === 1 ? 0.25 : 0, 0);
        m.scale.set(1.3, 0.85, 0.6);
        cg.add(m);
      });
      cg.position.set(cs.x, cs.y, cs.z);
      cg.scale.setScalar(cs.s);
      this.scene.add(cg);
      this.bgClouds.push({ group: cg, baseX: cs.x });
    }
  }

  _loadFontAndBuildWorld() {
    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    // 1) 3D-terræn og lave søer
    this.terrainObj = createTerrainMeshGroup();
    this.boardGroup.add(this.terrainObj.group);

    // 2) Spillepladens tykkelse med jordlag, sten og klipper langs kanterne
    this.geologicalEdges = createGeologicalEdgesGroup();
    this.boardGroup.add(this.geologicalEdges);

    // 3) Buske, få træer og klipper
    this.scenery = createSceneryProps();
    this.boardGroup.add(this.scenery.group);

    // 4) Rullespor i græsset (bliver svagere efter ~8 sekunder) + kuglefysik på landskabet
    this.ballTrail = new BallTrailManager();
    this.boardGroup.add(this.ballTrail.mesh);

    this.ballPhysics = new BallPhysicsEngine(this.scenery.colliders);
    this.boardGroup.add(this.ballPhysics.group);

    // 5) Indlæs 3D-skrifttype til de 12 svævende bogstaver og målordet på himlen
    const loader = new FontLoader();
    loader.load('./vendor/fonts/helvetiker_bold.typeface.json', (font) => {
      this.letterStations = new LetterStationsManager(font);
      this.boardGroup.add(this.letterStations.group);

      // Målordet svæver fast i verdens-scenen over landskabet (vipper IKKE med pladen)
      this.skyWord = new SkyWordDisplay(font, this.camera);
      this.scene.add(this.skyWord.group);

      this.wordManager = new WordGameManager({
        audio: this.audio,
        skyWord: this.skyWord,
        letterStations: this.letterStations,
        callbacks: {
          onNewWord: (word) => this._onNewWord(word),
          onCorrectLetter: (info) => this._showDiscoveryCard(info),
          onWrongLetter: (hit, expected) => this._showWrongFeedback(hit, expected),
          onWordCompleted: (word, count) => this._onWordCompleted(word, count)
        }
      });

      // Vis første ord (FAR) svævende på himlen allerede på velkomstskærmen (uden lyd før klik)
      this.skyWord.setWord('FAR');

      this._animate();
    });
  }

  _initUIElements() {
    this.elStartOverlay = document.getElementById('start-overlay');
    this.elBtnStart = document.getElementById('btn-start-game');
    this.elBtnInstallPwa = document.getElementById('btn-install-pwa');
    this.elHudLeft = document.getElementById('hud-left');
    this.elHudRight = document.getElementById('hud-right');
    this.elWordsCount = document.getElementById('words-completed-count');
    this.elTiltDot = document.getElementById('tilt-dot');
    this.elBtnRepeat = document.getElementById('btn-repeat-word');
    this.elBtnZoom = document.getElementById('btn-zoom');
    this.elZoomLabel = document.getElementById('zoom-label');
    this.elBtnPause = document.getElementById('btn-pause');
    this.elPauseLabel = document.getElementById('pause-label');
    this.elBtnCalibrate = document.getElementById('btn-calibrate');
    this.elBtnSkip = document.getElementById('btn-skip-word');
    this.elSensitivity = document.getElementById('sensitivity-slider');
    this.elDiscoveryCard = document.getElementById('discovery-card');
    this.elDiscLetter = document.getElementById('discovery-letter');
    this.elDiscIcon = document.getElementById('discovery-icon');
    this.elDiscCat = document.getElementById('discovery-category');
    this.elDiscWord = document.getElementById('discovery-word');
    this.elBanner = document.getElementById('feedback-banner');
    this.elRotateHint = document.getElementById('rotate-hint');
    this.elHintDesktop = document.getElementById('controls-hint-desktop');
    this.elHintMobile = document.getElementById('controls-hint-mobile');

    this._wakeLock = null;
    this._cardTimeout = null;
    this._bannerTimeout = null;

    // Tilpas velkomstskærm og kalibreringsknap automatisk på Pixel 10a / mobil
    if (this.tiltControls.isMobileDevice) {
      this.elHintDesktop.classList.add('hidden');
      this.elHintMobile.classList.remove('hidden');
      this.elBtnCalibrate.classList.remove('hidden');
      this._updateRotateHint();
    }

    this.tiltControls.onSensorStatusChange = (active) => {
      if (active) {
        this.elBtnCalibrate.classList.remove('hidden');
        this.elHintDesktop.classList.add('hidden');
        this.elHintMobile.classList.remove('hidden');
      }
    };

    this._syncZoomButtonLabel();

    this.elBtnStart.addEventListener('click', () => this.startGame());
    this._setupPwaInstallButton();
    this.elBtnRepeat.addEventListener('click', () => {
      if (this.wordManager) this.wordManager.repeatCurrentWordIntro();
    });
    if (this.elBtnZoom) {
      this.elBtnZoom.addEventListener('click', () => {
        this._vibrate(20);
        this.cycleZoomMode();
      });
    }
    this.elBtnCalibrate.addEventListener('click', () => {
      this.tiltControls.calibrateCurrentAngle();
      this._vibrate(25);
      this._showBanner('🎯 Vinkel nulstillet — nuværende vinkel er nu vandret!', '', 2000);
    });
    this.elBtnPause.addEventListener('click', () => this._togglePause());
    this.elBtnSkip.addEventListener('click', () => {
      if (this.wordManager && !this.wordManager.transitioning) {
        this.wordManager.nextWord();
      }
    });
    this.elSensitivity.addEventListener('input', (e) => {
      this.tiltControls.setSensitivity(e.target.value);
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && this.started) {
        e.preventDefault();
        this._togglePause();
      }
    });

    // Genaktiver skærm-vågenlås hvis barnet vender tilbage til appen på Pixel 10a
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.started) {
        this._requestWakeLock();
      }
    });
  }

  _setupPwaInstallButton() {
    this._deferredInstallPrompt = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this._deferredInstallPrompt = e;
      if (this.elBtnInstallPwa) {
        this.elBtnInstallPwa.classList.remove('hidden');
      }
    });

    if (this.elBtnInstallPwa) {
      this.elBtnInstallPwa.addEventListener('click', async () => {
        if (!this._deferredInstallPrompt) return;
        this._deferredInstallPrompt.prompt();
        await this._deferredInstallPrompt.userChoice;
        this._deferredInstallPrompt = null;
        this.elBtnInstallPwa.classList.add('hidden');
      });
    }

    window.addEventListener('appinstalled', () => {
      this._deferredInstallPrompt = null;
      if (this.elBtnInstallPwa) {
        this.elBtnInstallPwa.classList.add('hidden');
      }
      this._showBanner('📲 Spillet er nu gemt som App på telefonen!', 'celebrate', 3200);
    });
  }

  _vibrate(pattern) {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignorér hvis enheden ikke understøtter vibration
      }
    }
  }

  async _requestWakeLock() {
    if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
      try {
        this._wakeLock = await navigator.wakeLock.request('screen');
      } catch {
        // Kan afvises ved lavt batteri — fortsæt spillet normalt
      }
    }
  }

  async _enterMobileFullscreenAndLandscape() {
    if (!this.tiltControls.isMobileDevice) return;
    const docEl = document.documentElement;
    if (!document.fullscreenElement && docEl.requestFullscreen) {
      try {
        await docEl.requestFullscreen({ navigationUI: 'hide' });
      } catch {
        // Allerede i PWA-fuldskærm eller afvist af browser
      }
    }
    if (window.screen && window.screen.orientation && window.screen.orientation.lock) {
      try {
        await window.screen.orientation.lock('landscape');
      } catch {
        // Låsning kræver fuldskærm i visse browsere
      }
    }
  }

  _updateRotateHint() {
    if (!this.elRotateHint) return;
    const show = this.tiltControls.isMobileDevice && window.innerHeight > window.innerWidth;
    this.elRotateHint.classList.toggle('hidden', !show);
  }

  async startGame() {
    if (this.started) return;
    this.started = true;
    this.audio.unlock();
    this._vibrate(30);

    await this._enterMobileFullscreenAndLandscape();
    await this._requestWakeLock();
    await this.tiltControls.activateMobileSensorsAndCalibrate();

    this.elStartOverlay.classList.add('hidden');
    this.elHudLeft.classList.remove('hidden');
    this.elHudRight.classList.remove('hidden');
    this.tiltControls.enabled = true;

    if (this.tiltControls.isMobileDevice && !window.isSecureContext) {
      this._showBanner('Tip: Åbn via HTTPS QR-koden (port 8443) for vippe-sensor', 'wrong', 4500);
    }

    if (this.wordManager) {
      this.wordManager.startFirstWord();
    }
  }

  _togglePause() {
    const paused = this.tiltControls.togglePause();
    this.elBtnPause.classList.toggle('paused-active', paused);
    this.elPauseLabel.textContent = paused ? 'Fortsæt' : 'Pause';
    if (paused) {
      this._showBanner('Pause — spillepladen holdes vandret', '', 2200);
    } else {
      this.elBanner.classList.add('hidden');
    }
  }

  _onNewWord(word) {
    this._showBanner(`Stav til: ${word}`, '', 2200);
  }

  _showDiscoveryCard(info) {
    if (!info) return;
    this._vibrate(35);
    this.elDiscLetter.textContent = info.letter;
    this.elDiscIcon.textContent = info.icon;
    this.elDiscCat.textContent = info.category;
    this.elDiscWord.textContent = info.word;
    this.elDiscoveryCard.classList.remove('hidden');
    // Genstart pop-animation
    this.elDiscoveryCard.style.animation = 'none';
    void this.elDiscoveryCard.offsetWidth;
    this.elDiscoveryCard.style.animation = '';

    clearTimeout(this._cardTimeout);
    this._cardTimeout = setTimeout(() => {
      this.elDiscoveryCard.classList.add('hidden');
    }, 3200);
  }

  _showWrongFeedback(hitLetter, expectedLetter) {
    this._vibrate([65, 50, 115]);
    this._showBanner(
      `Brum! Det var ${hitLetter} — find ${expectedLetter} først`,
      'wrong',
      2100
    );
  }

  _onWordCompleted(word, count) {
    this._vibrate([40, 55, 40, 55, 95]);
    this.elWordsCount.textContent = String(count);
    this._showBanner(`⭐ Hurra! Du fandt ${word}! ⭐`, 'celebrate', 3200);
  }

  _showBanner(text, variant = '', durationMs = 2200) {
    this.elBanner.textContent = text;
    this.elBanner.className = 'feedback-banner';
    if (variant) {
      this.elBanner.classList.add(variant);
    }
    this.elBanner.classList.remove('hidden');
    clearTimeout(this._bannerTimeout);
    this._bannerTimeout = setTimeout(() => {
      this.elBanner.classList.add('hidden');
    }, durationMs);
  }

  _onResize() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    const isSmall = this.tiltControls.isMobileDevice || h <= 540 || w <= 980;
    if (isSmall && !this.started && this._customCamDist === null) {
      this.zoomMode = 'close';
      this._syncZoomButtonLabel();
    }
    this.renderer.setSize(w, h);
    this._updateCameraFraming(w / h, 1.0);
    this._updateRotateHint();
    if (this.skyWord) {
      this.skyWord.syncWithCamera(this.camera, this.elapsed, this._isCompactScreen());
    }
  }

  _animate() {
    requestAnimationFrame(() => this._animate());

    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;

    // 1) Vip spillepladen om 2 akser
    const tiltState = this.tiltControls.update(dt, this.boardGroup);
    this.boardGroup.updateMatrixWorld();

    // Opdater lille vippe-indikator i HUD
    const dotX = -(tiltState.rollZ / MAX_TILT_RAD) * 13;
    const dotY = (tiltState.pitchX / MAX_TILT_RAD) * 13;
    this.elTiltDot.style.transform = `translate(${dotX.toFixed(1)}px, ${dotY.toFixed(1)}px)`;

    // 2) Kør kun kuglefysik når spilleren har trykket "Start Ordjagten!" (så kuglen venter på startplateauet)
    if (this.started) {
      const phys = this.ballPhysics.update(dt, this.boardGroup.quaternion);
      this.ballTrail.update(this.elapsed, this.ballPhysics.x, this.ballPhysics.z, phys.speed);
      this.audio.updateRollingSound(phys.speed, phys.inWater);

      if (phys.enteredWater) {
        this.audio.playWaterSplash();
      }
      if (phys.triggeredLetter && this.wordManager) {
        this.wordManager.handleStationHit(phys.triggeredLetter);
      }
    }

    // 3) Opdater kamera-zoom / blød bold-følgning, vandbølger, bogstaver og himmel-ord
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this._updateCameraFraming(aspect, dt);

    this.terrainObj.updateWater(this.elapsed);

    const nextNeeded = this.wordManager ? this.wordManager.getNextNeededLetter() : '';
    if (this.letterStations) {
      this.letterStations.update(dt, this.elapsed, nextNeeded);
    }
    if (this.skyWord) {
      this.skyWord.update(dt, this.elapsed, this._isCompactScreen());
    }

    for (const cl of this.bgClouds) {
      cl.group.position.x = cl.baseX + Math.sin(this.elapsed * 0.18 + cl.baseX) * 1.1;
    }

    this.renderer.render(this.scene, this.camera);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__BOGSTAV_GAME__ = new BogstavLandskabApp();
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
});
