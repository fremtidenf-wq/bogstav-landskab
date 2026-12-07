/**
 * Geologisk tværsnit langs spillepladens 4 kanter + bundplade.
 * Sidefladernes top følger præcist terrænets højdekurver h(x, z) op og ned,
 * og sidegrafikken illustrerer græstørv, muldjord med rødder, ler-/sandlag med
 * småsten samt dybere klippeblokke og grundfjeld.
 */

import * as THREE from 'three';
import {
  BOARD_WIDTH,
  BOARD_DEPTH,
  HALF_W,
  HALF_D,
  BOARD_BASE_Y,
  getTerrainHeight
} from './terrain.js';

function createDeterministicRng(seed = 4219) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Tegner en rig, illustreret jordlags-tekstur (2048 x 512) med rødder, jordlag,
 * afrundede marksten og dybe klipper.
 */
function createGeologicalTexture() {
  const width = 2048;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const rand = createDeterministicRng(20261207);

  // Grund-gradient fra øverste muldjord til dybt grundfjeld
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0.0, '#4f8f38');   // Græstørv
  bg.addColorStop(0.06, '#4a7c32');
  bg.addColorStop(0.07, '#4e3322');  // Mørk muldjord
  bg.addColorStop(0.24, '#5f3d26');
  bg.addColorStop(0.26, '#9c6639');  // Rødbrunt ler/sand
  bg.addColorStop(0.46, '#b07b48');
  bg.addColorStop(0.56, '#7f624c');  // Overgang til grus/klippe
  bg.addColorStop(0.62, '#625d58');  // Klippelag
  bg.addColorStop(1.0, '#45423f');   // Grundfjeld
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Bølgede sediment-bånd i ler-, sand- og klippelagene (periodisk over bredden så hjørner matcher)
  const strataLayers = [
    { yBase: 0.25, amp: 8, cycles: 7, color: '#7b4e2d', thickness: 22 },
    { yBase: 0.34, amp: 11, cycles: 5, color: '#c48d56', thickness: 26 },
    { yBase: 0.44, amp: 9, cycles: 9, color: '#8d5b34', thickness: 24 },
    { yBase: 0.55, amp: 12, cycles: 6, color: '#6f5b4b', thickness: 28 },
    { yBase: 0.68, amp: 14, cycles: 4, color: '#54504c', thickness: 40 },
    { yBase: 0.83, amp: 10, cycles: 8, color: '#3b3835', thickness: 48 }
  ];

  for (const layer of strataLayers) {
    const phase = rand() * Math.PI * 2;
    ctx.fillStyle = layer.color;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 8) {
      const t = (x / width) * Math.PI * 2;
      const y =
        layer.yBase * height +
        Math.sin(t * layer.cycles + phase) * layer.amp +
        Math.cos(t * (layer.cycles * 2) - phase) * (layer.amp * 0.4);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let x = width; x >= 0; x -= 8) {
      const t = (x / width) * Math.PI * 2;
      const y =
        layer.yBase * height +
        layer.thickness +
        Math.sin(t * layer.cycles + phase + 0.3) * (layer.amp * 0.8);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.globalAlpha = 0.72;
    ctx.fill();
  }
  ctx.globalAlpha = 1.0;

  // Græstørv-overhæng allerøverst med små græsstrå/tuer ned over muldjorden
  ctx.fillStyle = '#5da844';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, 0);
  for (let x = width; x >= 0; x -= 10) {
    const t = (x / width) * Math.PI * 2;
    const lip = 28 + Math.sin(t * 26) * 6 + Math.cos(t * 53) * 4;
    ctx.lineTo(x, lip);
  }
  ctx.closePath();
  ctx.fill();

  // Mørk skyggelinje lige under græstørven + fine planterødder i muldjorden
  ctx.strokeStyle = 'rgba(30, 18, 10, 0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let x = 0; x <= width; x += 10) {
    const t = (x / width) * Math.PI * 2;
    const lip = 30 + Math.sin(t * 26) * 6 + Math.cos(t * 53) * 4;
    if (x === 0) ctx.moveTo(x, lip);
    else ctx.lineTo(x, lip);
  }
  ctx.stroke();

  // Små rødder fra græsset ned i muldjorden
  ctx.strokeStyle = 'rgba(216, 185, 140, 0.48)';
  for (let i = 0; i < 95; i++) {
    let rx = rand() * width;
    let ry = 28 + rand() * 10;
    ctx.lineWidth = 1.2 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    const steps = 4 + Math.floor(rand() * 4);
    for (let s = 0; s < steps; s++) {
      rx += (rand() - 0.5) * 18;
      ry += 12 + rand() * 14;
      ctx.lineTo(rx, ry);
    }
    ctx.stroke();
  }

  // Jordkorn og grus-prikker i muld- og sandlaget
  for (let i = 0; i < 900; i++) {
    const px = rand() * width;
    const py = 36 + rand() * (height * 0.52);
    const r = 1 + rand() * 2.4;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(240, 214, 178, 0.35)' : 'rgba(42, 24, 14, 0.35)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Illustrerede runde/ovale sten i ler- og gruslaget (y: 22% - 64%)
  const drawStone = (cx, cy, rx, ry, rot, baseColor, hiColor) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);

    // Skygge under stenen
    ctx.fillStyle = 'rgba(25, 16, 10, 0.42)';
    ctx.beginPath();
    ctx.ellipse(2, 4, rx * 1.03, ry * 1.03, 0, 0, Math.PI * 2);
    ctx.fill();

    // Selve stenen
    ctx.fillStyle = baseColor;
    ctx.strokeStyle = 'rgba(35, 25, 18, 0.65)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Lysrefleks på stenen
    ctx.fillStyle = hiColor;
    ctx.beginPath();
    ctx.ellipse(-rx * 0.24, -ry * 0.26, rx * 0.48, ry * 0.34, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const stonePalettes = [
    ['#8d877f', '#b5afa6'],
    ['#a18e78', '#c8b7a1'],
    ['#757a7e', '#9da4a8'],
    ['#9a7b63', '#bd9f87']
  ];

  for (let i = 0; i < 135; i++) {
    const cx = 18 + rand() * (width - 36);
    const cy = height * (0.21 + rand() * 0.43);
    const rx = 7 + rand() * 18;
    const ry = rx * (0.55 + rand() * 0.32);
    const rot = (rand() - 0.5) * 0.9;
    const [baseC, hiC] = stonePalettes[Math.floor(rand() * stonePalettes.length)];
    drawStone(cx, cy, rx, ry, rot, baseC, hiC);
  }

  // Kantede klippeblokke og sprækker i det dybe klippelag (y: 58% - 98%)
  const rockShades = ['#6d6a66', '#5a5855', '#79746d', '#4f4d4a'];
  for (let i = 0; i < 72; i++) {
    const cx = rand() * width;
    const cy = height * (0.62 + rand() * 0.33);
    const radX = 24 + rand() * 42;
    const radY = 15 + rand() * 26;
    const sides = 5 + Math.floor(rand() * 3);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2 + (rand() - 0.5) * 0.4;
      const rScale = 0.72 + rand() * 0.38;
      const px = Math.cos(ang) * radX * rScale;
      const py = Math.sin(ang) * radY * rScale;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = rockShades[i % rockShades.length];
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(28, 26, 24, 0.72)';
    ctx.stroke();

    // Lys klippekant foroven
    ctx.strokeStyle = 'rgba(195, 190, 182, 0.26)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // Geologiske sprækker / årer på tværs af grundfjeldet
  ctx.strokeStyle = 'rgba(26, 24, 22, 0.6)';
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 38; i++) {
    let fx = rand() * width;
    let fy = height * (0.58 + rand() * 0.35);
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    for (let s = 0; s < 5; s++) {
      fx += (rand() - 0.35) * 46;
      fy += (rand() - 0.3) * 22;
      ctx.lineTo(fx, fy);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Bygger én sammenhængende 4-sidet jordlags-væg langs pladens ydre omkreds,
 * hvor overkanten nøjagtigt matcher terrænets højdekurver h(x, z), samt en bundplade.
 */
export function createGeologicalEdgesGroup() {
  const group = new THREE.Group();
  const geoTexture = createGeologicalTexture();

  // Vi opbygger omkredsen med uret set oppefra så ydre normaler peger udad:
  // 1) Forkant (+Z): x fra -HALF_W til +HALF_W
  // 2) Højrekant (+X): z fra +HALF_D til -HALF_D
  // 3) Bagkant (-Z): x fra +HALF_W til -HALF_W
  // 4) Venstrekant (-X): z fra -HALF_D til +HALF_D
  const segX = 168;
  const segZ = 126;

  const perimeterPoints = [];
  const pushEdge = (x0, z0, x1, z1, steps) => {
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      perimeterPoints.push({
        x: x0 + (x1 - x0) * t,
        z: z0 + (z1 - z0) * t
      });
    }
  };

  pushEdge(-HALF_W, HALF_D, HALF_W, HALF_D, segX);
  pushEdge(HALF_W, HALF_D, HALF_W, -HALF_D, segZ);
  pushEdge(HALF_W, -HALF_D, -HALF_W, -HALF_D, segX);
  pushEdge(-HALF_W, -HALF_D, -HALF_W, HALF_D, segZ);
  // Luk sømmen præcist
  perimeterPoints.push({ x: -HALF_W, z: HALF_D });

  const cols = perimeterPoints.length;
  const rows = 14;
  const positions = new Float32Array(cols * (rows + 1) * 3);
  const uvs = new Float32Array(cols * (rows + 1) * 2);
  const indices = [];

  let cumulativeDist = 0;
  const totalPerimeter = 2 * (BOARD_WIDTH + BOARD_DEPTH);
  const textureRepeatsAround = 3.0;

  for (let c = 0; c < cols; c++) {
    const pt = perimeterPoints[c];
    if (c > 0) {
      const prev = perimeterPoints[c - 1];
      cumulativeDist += Math.hypot(pt.x - prev.x, pt.z - prev.z);
    }
    const topY = getTerrainHeight(pt.x, pt.z);
    const u = (cumulativeDist / totalPerimeter) * textureRepeatsAround;

    for (let r = 0; r <= rows; r++) {
      const fracDown = r / rows; // 0 = top h(x,z), 1 = bund BOARD_BASE_Y
      const y = topY + (BOARD_BASE_Y - topY) * fracDown;
      const v = 1.0 - fracDown;

      const idx = c * (rows + 1) + r;
      positions[idx * 3] = pt.x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = pt.z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let c = 0; c < cols - 1; c++) {
    for (let r = 0; r < rows; r++) {
      const a = c * (rows + 1) + r;
      const b = a + 1;
      const d = (c + 1) * (rows + 1) + r;
      const e = d + 1;

      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  wallGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  wallGeo.setIndex(indices);
  wallGeo.computeVertexNormals();

  const wallMat = new THREE.MeshStandardMaterial({
    map: geoTexture,
    roughness: 0.88,
    metalness: 0.03,
    side: THREE.DoubleSide
  });

  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  group.add(wallMesh);

  // Solid bundplade under grundfjeldet så pladen er lukket fra alle vippevinkler
  const bottomGeo = new THREE.PlaneGeometry(BOARD_WIDTH, BOARD_DEPTH);
  bottomGeo.rotateX(Math.PI / 2);
  const bottomMat = new THREE.MeshStandardMaterial({
    color: 0x373431,
    roughness: 0.95
  });
  const bottomMesh = new THREE.Mesh(bottomGeo, bottomMat);
  bottomMesh.position.y = BOARD_BASE_Y;
  group.add(bottomMesh);

  return group;
}
