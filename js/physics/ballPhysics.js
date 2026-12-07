/**
 * 3D Kuglefysik på det vippede højdekurve-terræn.
 * Kører med 120+ Hz sub-stepping i spillepladens lokale koordinatsystem:
 * - Tyngdevektoren roteres med spillepladens inverse rotation.
 * - Projekteres ned på terrænets lokale tangentplan med massiv-kugle inerti (5/7),
 *   så bakker fysisk kræver mere vip for at rulle opad.
 * - Håndterer lave søer (øget vandmodstand + plask), kollision mod klipper/træer,
 *   ydre kant-sikring samt detektion af bogstavernes lokale lavninger.
 */

import * as THREE from 'three';
import {
  HALF_W,
  HALF_D,
  LETTER_STATIONS_CONFIG,
  STATION_TRIGGER_RADIUS,
  STATION_EXIT_RADIUS,
  getTerrainSample
} from '../world/terrain.js';

export const BALL_RADIUS = 0.50;
export const GRAVITY = 23.0;
const SOLID_SPHERE_FACTOR = 5.0 / 7.0;

function createStripedBallTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const stripes = ['#ff5252', '#fff9c4', '#29b6f6', '#fff9c4', '#66bb6a', '#fff9c4', '#ffb300', '#fff9c4'];
  const w = canvas.width / stripes.length;
  stripes.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(i * w, 0, w + 1, canvas.height);
  });

  // Tværbånd om midten så rotation om alle akser er tydelig
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.fillRect(0, canvas.height * 0.44, canvas.width, canvas.height * 0.12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class BallPhysicsEngine {
  constructor(colliders = []) {
    this.colliders = colliders;

    // Start på roligt græsplateau midt på pladen
    this.x = 0.2;
    this.z = 2.4;
    this.vx = 0.0;
    this.vz = 0.0;
    this.inWater = false;

    // Holder styr på hvilken lavning kuglen aktuelt befinder sig i (debounce)
    this.activeStationLetter = null;
    this.stationDwellTime = 0;
    this.stationTriggered = false;

    this._worldGravity = new THREE.Vector3(0, -GRAVITY, 0);
    this._localGravity = new THREE.Vector3();
    this._invQuat = new THREE.Quaternion();
    this._rollAxis = new THREE.Vector3();
    this._stepQuat = new THREE.Quaternion();

    this.group = new THREE.Group();
    this._buildVisuals();
    this._syncVisualPosition();
  }

  _buildVisuals() {
    const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 32, 24);
    const ballMat = new THREE.MeshStandardMaterial({
      map: createStripedBallTexture(),
      roughness: 0.26,
      metalness: 0.1
    });
    this.ballMesh = new THREE.Mesh(ballGeo, ballMat);
    this.ballMesh.castShadow = true;
    this.ballMesh.receiveShadow = true;
    this.group.add(this.ballMesh);

    // Kontakt-skygge på jorden lige under kuglen for ekstra dybdefornemmelse
    const shadowGeo = new THREE.CircleGeometry(BALL_RADIUS * 1.05, 24);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x102015,
      transparent: true,
      opacity: 0.28,
      depthWrite: false
    });
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.group.add(this.contactShadow);
  }

  reset(x = 0.0, z = 2.6) {
    this.x = x;
    this.z = z;
    this.vx = 0;
    this.vz = 0;
    this.activeStationLetter = null;
    this.stationDwellTime = 0;
    this.stationTriggered = false;
    this._syncVisualPosition();
  }

  /**
   * Opdaterer fysikken over dt sekunder ud fra spillepladens aktuelle quaternion.
   * Returnerer hændelser: { enteredWater: boolean, triggeredLetter: string|null, speed: number }
   */
  update(dt, boardQuaternion) {
    const clampedDt = Math.min(0.05, Math.max(0.0001, dt));
    const subSteps = 8;
    const subDt = clampedDt / subSteps;

    // Roter verdens tyngdekraft ind i spillepladens lokale koordinatsystem
    this._invQuat.copy(boardQuaternion).invert();
    this._localGravity.copy(this._worldGravity).applyQuaternion(this._invQuat);

    let enteredWater = false;
    let triggeredLetter = null;

    for (let step = 0; step < subSteps; step++) {
      const sample = getTerrainSample(this.x, this.z);
      const { nx, ny, nz } = sample;

      // Projektér lokal tyngdevektor ned på terrænets tangentplan: g_t = g - (g·n)n
      const gDotN =
        this._localGravity.x * nx +
        this._localGravity.y * ny +
        this._localGravity.z * nz;

      const gtx = this._localGravity.x - gDotN * nx;
      const gtz = this._localGravity.z - gDotN * nz;

      // Massiv rullende kugle: a = (5/7) * g_tangent - dæmpning * v
      const damping = sample.inWater ? 1.35 : 0.68;
      const ax = SOLID_SPHERE_FACTOR * gtx - damping * this.vx;
      const az = SOLID_SPHERE_FACTOR * gtz - damping * this.vz;

      this.vx += ax * subDt;
      this.vz += az * subDt;

      // Blød topfart så spillet forbliver kontrollerbart for 4-6 årige
      const maxSpeed = sample.inWater ? 6.2 : 10.5;
      const spd = Math.hypot(this.vx, this.vz);
      if (spd > maxSpeed) {
        const scale = maxSpeed / spd;
        this.vx *= scale;
        this.vz *= scale;
      }

      this.x += this.vx * subDt;
      this.z += this.vz * subDt;

      // Kollision med klipper, træstammer og buske
      for (const col of this.colliders) {
        const dx = this.x - col.x;
        const dz = this.z - col.z;
        const minDist = BALL_RADIUS + col.radius;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist && distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const cnx = dx / dist;
          const cnz = dz / dist;
          const overlap = minDist - dist;
          this.x += cnx * overlap;
          this.z += cnz * overlap;

          const vDotN = this.vx * cnx + this.vz * cnz;
          if (vDotN < 0) {
            const bounce = 1.0 + (col.restitution ?? 0.35);
            this.vx -= bounce * vDotN * cnx;
            this.vz -= bounce * vDotN * cnz;
          }
        }
      }

      // Ydre kant-sikring så kuglen aldrig falder ud over spillepladens jordlags-kant
      const limitX = HALF_W - BALL_RADIUS - 0.35;
      const limitZ = HALF_D - BALL_RADIUS - 0.35;
      if (this.x < -limitX) {
        this.x = -limitX;
        if (this.vx < 0) this.vx = -this.vx * 0.35;
      } else if (this.x > limitX) {
        this.x = limitX;
        if (this.vx > 0) this.vx = -this.vx * 0.35;
      }
      if (this.z < -limitZ) {
        this.z = -limitZ;
        if (this.vz < 0) this.vz = -this.vz * 0.35;
      } else if (this.z > limitZ) {
        this.z = limitZ;
        if (this.vz > 0) this.vz = -this.vz * 0.35;
      }

      // Vandplask-detektion
      const updatedSample = getTerrainSample(this.x, this.z);
      if (updatedSample.inWater && !this.inWater && Math.hypot(this.vx, this.vz) > 0.7) {
        enteredWater = true;
      }
      this.inWater = updatedSample.inWater;

      // Bogstav-lavning trigger med exit-hysterese (så samme bogstav kræver at man ruller ud og ind igen)
      if (this.activeStationLetter) {
        const activeSt = LETTER_STATIONS_CONFIG.find(
          (s) => s.letter === this.activeStationLetter
        );
        const dist = activeSt ? Math.hypot(this.x - activeSt.x, this.z - activeSt.z) : 999;
        if (dist > STATION_EXIT_RADIUS) {
          this.activeStationLetter = null;
          this.stationDwellTime = 0;
          this.stationTriggered = false;
        } else if (!this.stationTriggered && dist <= STATION_TRIGGER_RADIUS) {
          this.stationDwellTime += subDt;
          // Kort ophold i lavningen (65 ms) sikrer at et hurtigt strejf på kanten ikke fejlagtigt tæller
          if (this.stationDwellTime >= 0.065) {
            this.stationTriggered = true;
            triggeredLetter = this.activeStationLetter;
          }
        }
      } else {
        for (const st of LETTER_STATIONS_CONFIG) {
          const dist = Math.hypot(this.x - st.x, this.z - st.z);
          if (dist <= STATION_TRIGGER_RADIUS) {
            this.activeStationLetter = st.letter;
            this.stationDwellTime = subDt;
            this.stationTriggered = false;
            break;
          }
        }
      }
    }

    // Opdater kuglens 3D-placering og visuelle rulle-rotation
    const finalSample = this._syncVisualPosition();
    const speed = Math.hypot(this.vx, this.vz);
    if (speed > 0.002) {
      const vyApprox =
        finalSample.dhdx * this.vx + finalSample.dhdz * this.vz;
      // Rulleakse = overfladenormal x hastighed
      this._rollAxis.set(
        finalSample.ny * this.vz - finalSample.nz * vyApprox,
        finalSample.nz * this.vx - finalSample.nx * this.vz,
        finalSample.nx * vyApprox - finalSample.ny * this.vx
      );
      const axisLen = this._rollAxis.length();
      if (axisLen > 1e-5) {
        this._rollAxis.divideScalar(axisLen);
        const angle = (speed * clampedDt) / BALL_RADIUS;
        this._stepQuat.setFromAxisAngle(this._rollAxis, angle);
        this.ballMesh.quaternion.premultiply(this._stepQuat);
      }
    }

    return {
      enteredWater,
      triggeredLetter,
      speed,
      inWater: this.inWater
    };
  }

  _syncVisualPosition() {
    const sample = getTerrainSample(this.x, this.z);
    // Placer kuglens centrum vinkelret over terrænoverfladen langs normalen
    this.ballMesh.position.set(
      this.x + sample.nx * BALL_RADIUS,
      sample.h + sample.ny * BALL_RADIUS,
      this.z + sample.nz * BALL_RADIUS
    );

    this.contactShadow.position.set(this.x, sample.h + 0.03, this.z);
    return sample;
  }
}
