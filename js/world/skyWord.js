/**
 * SkyWord3D — Målordet svævende fast på himlen over landskabet.
 * Tilknyttet verdens-scenen (ikke den vippende spilleplade), så ordet står roligt
 * på himlen over træer og bakker. For hvert bogstav barnet rammer i rigtig rækkefølge,
 * fremhæves det tilsvarende bogstav på himlen med varm guld/grøn glød og stjerne-effekt.
 */

import * as THREE from 'three';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';

export class SkyWordDisplay {
  constructor(font, camera) {
    this.font = font;
    this.camera = camera;

    this.group = new THREE.Group();
    // Forankres i himlen relativt til kameraets øverste synsfelt, så ordet altid
    // ses tydeligt øverst på skærmen — også når mobil-kameraet zoomer ind og følger bolden!
    this.basePosition = new THREE.Vector3(0, 8.6, -13.5);
    this.group.position.copy(this.basePosition);
    this._camForward = new THREE.Vector3();
    this._camUp = new THREE.Vector3();
    this._baseScale = 0.255;

    this.lettersGroup = new THREE.Group();
    this.group.add(this.lettersGroup);

    this.backdropGroup = new THREE.Group();
    this.group.add(this.backdropGroup);

    this.pointerMesh = this._createNextPointer();
    this.group.add(this.pointerMesh);

    this.letterEntries = [];
    this.confetti = [];
    this.currentWord = '';
    this.foundCount = 0;
    this.enterAnim = 0;

    this._orientToCamera();
  }

  _orientToCamera() {
    if (this.camera) {
      this.group.lookAt(this.camera.position);
    }
  }

  _createNextPointer() {
    // Lille lysende pil/stjerne under det bogstav på himlen, der skal findes som det næste
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.36, 0.58, 4),
      new THREE.MeshStandardMaterial({
        color: 0xffeb3b,
        emissive: 0xffb300,
        emissiveIntensity: 0.7,
        roughness: 0.25
      })
    );
    cone.rotation.y = Math.PI / 4;
    cone.visible = false;
    return cone;
  }

  _rebuildCloudBackdrop(totalWidth) {
    while (this.backdropGroup.children.length > 0) {
      const ch = this.backdropGroup.children.pop();
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
    }

    // Blød lys sky-pude bag 3D-ordet på himlen for maksimal kontrast og eventyr-stemning
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xd9f2ff,
      emissiveIntensity: 0.35,
      roughness: 0.9,
      transparent: true,
      opacity: 0.86
    });

    const pillWidth = Math.max(7.2, totalWidth + 3.4);
    const puffCount = Math.max(5, Math.ceil(pillWidth / 1.9));
    for (let i = 0; i < puffCount; i++) {
      const t = puffCount === 1 ? 0 : i / (puffCount - 1) - 0.5;
      const x = t * (pillWidth - 1.6);
      const r = 1.45 + 0.38 * Math.cos(t * Math.PI);
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), cloudMat);
      puff.scale.set(1.35, 0.95, 0.42);
      puff.position.set(x, 0.05 + Math.sin(i * 1.7) * 0.12, -0.75);
      this.backdropGroup.add(puff);
    }
  }

  setWord(word) {
    this.currentWord = word.toUpperCase();
    this.foundCount = 0;
    this.enterAnim = 1.0;

    // Ryd tidligere bogstaver
    for (const entry of this.letterEntries) {
      entry.mesh.geometry.dispose();
      entry.frontMat.dispose();
      entry.sideMat.dispose();
    }
    this.letterEntries = [];
    while (this.lettersGroup.children.length > 0) {
      this.lettersGroup.remove(this.lettersGroup.children[0]);
    }

    const chars = this.currentWord.split('');
    // Skaler lidt ned ved lange ord som TRAKTOR (7 bogstaver) så alt står luftigt
    const letterSize = chars.length >= 6 ? 2.05 : 2.38;
    const spacing = chars.length >= 6 ? 2.45 : 2.85;
    const totalWidth = (chars.length - 1) * spacing;

    this._rebuildCloudBackdrop(totalWidth);

    chars.forEach((ch, idx) => {
      const geo = new TextGeometry(ch, {
        font: this.font,
        size: letterSize,
        height: 0.56,
        curveSegments: 12,
        bevelEnabled: true,
        bevelThickness: 0.09,
        bevelSize: 0.07,
        bevelSegments: 4
      });
      geo.computeBoundingBox();
      geo.center();

      const frontMat = new THREE.MeshStandardMaterial({
        color: 0x5c8ab8,
        emissive: 0x24496e,
        emissiveIntensity: 0.2,
        roughness: 0.32,
        metalness: 0.06
      });
      const sideMat = new THREE.MeshStandardMaterial({
        color: 0x264663,
        roughness: 0.45
      });

      const mesh = new THREE.Mesh(geo, [frontMat, sideMat]);
      const holder = new THREE.Group();
      const x = -totalWidth * 0.5 + idx * spacing;
      holder.position.set(x, 0, 0);
      holder.add(mesh);
      this.lettersGroup.add(holder);

      this.letterEntries.push({
        char: ch,
        index: idx,
        baseX: x,
        holder,
        mesh,
        frontMat,
        sideMat,
        highlighted: false,
        hopTimer: 0
      });
    });

    this._refreshLetterStyles(0);
    this._orientToCamera();
  }

  highlightLetterAt(index) {
    const entry = this.letterEntries[index];
    if (!entry) return;
    entry.highlighted = true;
    entry.hopTimer = 0.75;
    this.foundCount = Math.max(this.foundCount, index + 1);
    this._spawnSkyStars(entry.baseX, 0.2, 0.4, 18);
    this._refreshLetterStyles(0);
  }

  celebrateFullWord() {
    for (const entry of this.letterEntries) {
      entry.hopTimer = 0.9;
      this._spawnSkyStars(entry.baseX, 0.3, 0.5, 14);
    }
  }

  _spawnSkyStars(lx, ly, lz, count = 16) {
    const palette = [0xffd54f, 0x69f0ae, 0x40c4ff, 0xff8a65];
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 2.4 + Math.random() * 3.4;
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.2, 0),
        new THREE.MeshBasicMaterial({ color: palette[i % palette.length] })
      );
      star.position.set(lx, ly, lz);
      this.group.add(star);
      this.confetti.push({
        mesh: star,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd + 1.4,
        vz: (Math.random() - 0.3) * 2.0,
        life: 0.95
      });
    }
  }

  _refreshLetterStyles(elapsed) {
    this.letterEntries.forEach((entry, idx) => {
      if (entry.highlighted) {
        // Fundet bogstav: Strålende gylden-grøn fremhævning på himlen
        entry.frontMat.color.setHex(0xffd54f);
        entry.frontMat.emissive.setHex(0xffa000);
        entry.frontMat.emissiveIntensity = 0.58;
        entry.sideMat.color.setHex(0x2e7d32);
      } else if (idx === this.foundCount) {
        // Næste bogstav i rækkefølgen: Klar himmelblå/hvid med blid puls
        entry.frontMat.color.setHex(0x2979ff);
        entry.frontMat.emissive.setHex(0x1565c0);
        entry.frontMat.emissiveIntensity = 0.28 + 0.18 * Math.sin(elapsed * 5.0);
        entry.sideMat.color.setHex(0x0d47a1);
      } else {
        // Kommende bogstaver længere fremme i ordet: Rolig lys skiferblå
        entry.frontMat.color.setHex(0x8bb4d9);
        entry.frontMat.emissive.setHex(0x3a6186);
        entry.frontMat.emissiveIntensity = 0.12;
        entry.sideMat.color.setHex(0x4a6b8a);
      }
    });

    const nextEntry = this.letterEntries[this.foundCount];
    if (nextEntry) {
      this.pointerMesh.visible = true;
      this.pointerMesh.position.set(
        nextEntry.baseX,
        -1.65 + Math.sin(elapsed * 5.5) * 0.16,
        0.2
      );
    } else {
      this.pointerMesh.visible = false;
    }
  }

  /**
   * Holder himmel-ordet roligt på plads øverst på himlen uanset kamera-zoom og panorering,
   * og tæt nok på kameraet i dybden til at træer aldrig kan skygge for ordet ved tæt zoom.
   */
  syncWithCamera(camera, elapsed = 0, isCompactScreen = false) {
    if (!camera) return;
    this.camera = camera;
    const skyDepth = 11.2;
    this._baseScale = isCompactScreen ? 0.228 : 0.255;
    const verticalRatio = isCompactScreen ? 0.295 : 0.298;
    const bob = Math.sin(elapsed * 1.3) * 0.032;

    camera.getWorldDirection(this._camForward);
    this._camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);

    this.group.position
      .copy(camera.position)
      .addScaledVector(this._camForward, skyDepth)
      .addScaledVector(this._camUp, skyDepth * verticalRatio + bob);

    this.group.quaternion.copy(camera.quaternion);
  }

  update(dt, elapsed, isCompactScreen = false) {
    // Blød indflyvning når et nyt ord viser sig på himlen
    if (this.enterAnim > 0) {
      this.enterAnim = Math.max(0, this.enterAnim - dt * 2.2);
    }
    const popScale = 1.0 - 0.25 * this.enterAnim * this.enterAnim;
    this.syncWithCamera(this.camera, elapsed, isCompactScreen);
    this.group.scale.setScalar(this._baseScale * popScale);

    this._refreshLetterStyles(elapsed);

    for (const entry of this.letterEntries) {
      if (entry.hopTimer > 0) {
        entry.hopTimer = Math.max(0, entry.hopTimer - dt);
        const hop = Math.sin((1 - entry.hopTimer / 0.75) * Math.PI);
        entry.holder.position.y = Math.max(0, hop) * 0.65;
        const sc = 1.0 + Math.max(0, hop) * 0.22;
        entry.holder.scale.setScalar(sc);
      } else {
        entry.holder.position.y = entry.highlighted ? 0.12 : 0;
        entry.holder.scale.setScalar(entry.highlighted ? 1.08 : 1.0);
      }
    }

    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.group.remove(c.mesh);
        c.mesh.geometry.dispose();
        c.mesh.material.dispose();
        this.confetti.splice(i, 1);
        continue;
      }
      c.vy -= 4.8 * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;
      c.mesh.rotation.x += 6 * dt;
      c.mesh.rotation.z += 5 * dt;
      c.mesh.scale.setScalar(Math.max(0.01, c.life));
    }
  }
}
