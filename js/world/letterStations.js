/**
 * De 12 svævende 3D-bogstaver og deres landingszoner i terrænets små lavninger.
 * Hvert bogstav svæver roligt over sin lavning, vinklet mod 30°-kameraet,
 * med en tydelig cirkulær landingsring i bunden af lavningen.
 */

import * as THREE from 'three';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { LETTER_DATA } from '../data/danishContent.js';
import {
  LETTER_STATIONS_CONFIG,
  STATION_TRIGGER_RADIUS,
  getTerrainHeight
} from './terrain.js';

export class LetterStationsManager {
  constructor(font) {
    this.font = font;
    this.group = new THREE.Group();
    this.stations = [];
    this.sparkles = [];

    this._buildStations();
  }

  _buildStations() {
    LETTER_STATIONS_CONFIG.forEach((cfg, idx) => {
      const info = LETTER_DATA[cfg.letter];
      const floorY = getTerrainHeight(cfg.x, cfg.z);

      const stationGroup = new THREE.Group();
      stationGroup.position.set(cfg.x, floorY, cfg.z);

      // Landingszone-ring som følger lavningens kraterbund
      const ringGeo = new THREE.RingGeometry(0.56, STATION_TRIGGER_RADIUS, 36, 1);
      ringGeo.rotateX(-Math.PI / 2);
      const rPos = ringGeo.attributes.position;
      for (let i = 0; i < rPos.count; i++) {
        const lx = rPos.getX(i);
        const lz = rPos.getZ(i);
        const ly = getTerrainHeight(cfg.x + lx, cfg.z + lz) - floorY + 0.025;
        rPos.setY(i, ly);
      }
      ringGeo.computeVertexNormals();

      const ringMat = new THREE.MeshStandardMaterial({
        color: info.color,
        emissive: info.color,
        emissiveIntensity: 0.25,
        roughness: 0.4,
        side: THREE.DoubleSide
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      stationGroup.add(ringMesh);

      // Blød indre skive i bunden af lavningen
      const padGeo = new THREE.CircleGeometry(0.55, 28);
      padGeo.rotateX(-Math.PI / 2);
      const pPos = padGeo.attributes.position;
      for (let i = 0; i < pPos.count; i++) {
        const lx = pPos.getX(i);
        const lz = pPos.getZ(i);
        const ly = getTerrainHeight(cfg.x + lx, cfg.z + lz) - floorY + 0.02;
        pPos.setY(i, ly);
      }
      const padMat = new THREE.MeshStandardMaterial({
        color: 0xfffde7,
        emissive: info.color,
        emissiveIntensity: 0.14,
        transparent: true,
        opacity: 0.78,
        roughness: 0.55
      });
      const padMesh = new THREE.Mesh(padGeo, padMat);
      stationGroup.add(padMesh);

      // Svævende 3D-bogstav over lavningen
      const textGeo = new TextGeometry(cfg.letter, {
        font: this.font,
        size: 1.22,
        height: 0.36,
        curveSegments: 10,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.045,
        bevelSegments: 4
      });
      textGeo.computeBoundingBox();
      textGeo.center();

      const frontMat = new THREE.MeshStandardMaterial({
        color: info.color,
        emissive: info.color,
        emissiveIntensity: 0.18,
        roughness: 0.28,
        metalness: 0.08
      });
      const sideMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.38,
        metalness: 0.05
      });

      const letterMesh = new THREE.Mesh(textGeo, [frontMat, sideMat]);
      letterMesh.castShadow = false;

      const letterHolder = new THREE.Group();
      letterHolder.position.y = 1.48;
      // Vinklet let bagover så 30°-kameraet ser 3D-bogstavet helt tydeligt forfra
      letterHolder.rotation.x = -0.32;
      letterHolder.add(letterMesh);
      stationGroup.add(letterHolder);

      this.group.add(stationGroup);

      this.stations.push({
        letter: cfg.letter,
        x: cfg.x,
        z: cfg.z,
        floorY,
        baseColor: new THREE.Color(info.color),
        stationGroup,
        letterHolder,
        letterMesh,
        frontMat,
        ringMat,
        padMat,
        phase: idx * 0.65,
        celebrateTimer: 0,
        wrongTimer: 0
      });
    });
  }

  triggerCorrect(letter) {
    const st = this.stations.find((s) => s.letter === letter);
    if (!st) return;
    st.celebrateTimer = 1.1;
    this._spawnSparkles(st.x, st.floorY + 0.9, st.z, 0xffd54f, 16);
  }

  triggerWrong(letter) {
    const st = this.stations.find((s) => s.letter === letter);
    if (!st) return;
    st.wrongTimer = 0.65;
  }

  _spawnSparkles(wx, wy, wz, colorHex, count = 14) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 1.8 + Math.random() * 2.4;
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      mesh.position.set(wx, wy, wz);
      this.group.add(mesh);
      this.sparkles.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy: 2.2 + Math.random() * 2.2,
        vz: Math.sin(ang) * spd,
        life: 0.75
      });
    }
  }

  update(dt, elapsed, nextNeededLetter = '') {
    for (const st of this.stations) {
      // Rolig svæve-bevægelse
      const bob = Math.sin(elapsed * 2.2 + st.phase) * 0.11;
      const gentleYaw = Math.sin(elapsed * 1.4 + st.phase) * 0.14;

      st.letterHolder.position.y = 1.48 + bob;
      st.letterHolder.rotation.y = gentleYaw;
      st.letterHolder.position.x = 0;

      if (st.celebrateTimer > 0) {
        st.celebrateTimer = Math.max(0, st.celebrateTimer - dt);
        const pulse = 1 + Math.sin(st.celebrateTimer * Math.PI * 3) * 0.22;
        st.letterHolder.scale.setScalar(pulse);
        st.ringMat.color.setHex(0x69f0ae);
        st.ringMat.emissive.setHex(0x00e676);
        st.ringMat.emissiveIntensity = 0.9;
      } else if (st.wrongTimer > 0) {
        st.wrongTimer = Math.max(0, st.wrongTimer - dt);
        st.letterHolder.position.x = Math.sin(st.wrongTimer * 48) * 0.16;
        st.letterHolder.scale.setScalar(1.0);
        st.ringMat.color.setHex(0xff7043);
        st.ringMat.emissive.setHex(0xff3d00);
        st.ringMat.emissiveIntensity = 0.85;
      } else {
        st.letterHolder.scale.setScalar(1.0);
        st.ringMat.color.copy(st.baseColor);
        st.ringMat.emissive.copy(st.baseColor);
        // Diskret puls i ringen hvis dette er næste bogstav (hjælper de 4-årige lidt)
        const isNext = st.letter === nextNeededLetter;
        st.ringMat.emissiveIntensity = isNext
          ? 0.42 + 0.25 * Math.sin(elapsed * 4.5)
          : 0.22;
      }
    }

    // Opdater stjerne-partikler
    for (let i = this.sparkles.length - 1; i >= 0; i--) {
      const sp = this.sparkles[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        this.group.remove(sp.mesh);
        sp.mesh.geometry.dispose();
        sp.mesh.material.dispose();
        this.sparkles.splice(i, 1);
        continue;
      }
      sp.vy -= 6.5 * dt;
      sp.mesh.position.x += sp.vx * dt;
      sp.mesh.position.y += sp.vy * dt;
      sp.mesh.position.z += sp.vz * dt;
      sp.mesh.rotation.x += 5 * dt;
      sp.mesh.rotation.y += 6 * dt;
      sp.mesh.scale.setScalar(Math.max(0.01, sp.life / 0.75));
    }
  }
}
