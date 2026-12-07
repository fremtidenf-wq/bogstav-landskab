/**
 * Natur-elementer på spillepladen: klipper, buske, få træer og sten langs søbredder.
 * Returnerer både 3D-gruppen og en liste af bløde cirkulære kollisions-objekter
 * (klipper og træstammer) til kuglefysikken.
 */

import * as THREE from 'three';
import {
  LETTER_STATIONS_CONFIG,
  LAKES,
  WATER_LEVEL,
  getTerrainHeight,
  getTerrainSample
} from './terrain.js';

function isClearOfStationsAndSpawn(x, z, minStationDist = 2.45) {
  // Hold kuglens startområde frit
  if (Math.hypot(x - 0, z - 2.6) < 2.2) return false;
  for (const st of LETTER_STATIONS_CONFIG) {
    if (Math.hypot(x - st.x, z - st.z) < minStationDist) {
      return false;
    }
  }
  return true;
}

function createStylizedRockMesh(scaleX, scaleY, scaleZ, seed = 1) {
  const geo = new THREE.DodecahedronGeometry(1.0, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const jitter =
      0.86 +
      0.16 * Math.sin(vx * 4.2 + seed) +
      0.12 * Math.cos(vz * 3.7 - seed * 1.7);
    pos.setXYZ(
      i,
      vx * scaleX * jitter,
      Math.max(-0.45 * scaleY, vy * scaleY * jitter),
      vz * scaleZ * jitter
    );
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: seed % 2 === 0 ? 0x8b8984 : 0x7a7670,
    roughness: 0.88,
    metalness: 0.04,
    flatShading: true
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createTreeGroup(scale = 1.0, variant = 0) {
  const tree = new THREE.Group();

  const trunkGeo = new THREE.CylinderGeometry(0.16 * scale, 0.26 * scale, 1.15 * scale, 8);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x7c5338,
    roughness: 0.9,
    flatShading: true
  });
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.position.y = 0.55 * scale;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  tree.add(trunk);

  if (variant % 2 === 0) {
    // Blødt løvtræ
    const crownColors = [0x3e8e41, 0x4ca64c, 0x62b85b];
    const puffs = [
      { x: 0, y: 1.48, z: 0, r: 0.78 },
      { x: -0.42, y: 1.28, z: 0.22, r: 0.56 },
      { x: 0.44, y: 1.32, z: -0.18, r: 0.58 },
      { x: 0.05, y: 1.88, z: -0.05, r: 0.52 }
    ];
    puffs.forEach((p, idx) => {
      const g = new THREE.IcosahedronGeometry(p.r * scale, 1);
      const m = new THREE.MeshStandardMaterial({
        color: crownColors[idx % crownColors.length],
        roughness: 0.8,
        flatShading: true
      });
      const puff = new THREE.Mesh(g, m);
      puff.position.set(p.x * scale, p.y * scale, p.z * scale);
      puff.castShadow = true;
      puff.receiveShadow = true;
      tree.add(puff);
    });
  } else {
    // Lille nordisk grantræ
    const layers = [
      { y: 1.18, r: 0.85, h: 1.05, col: 0x2f7a3e },
      { y: 1.75, r: 0.66, h: 0.92, col: 0x398c48 },
      { y: 2.24, r: 0.45, h: 0.76, col: 0x47a055 }
    ];
    for (const l of layers) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(l.r * scale, l.h * scale, 8),
        new THREE.MeshStandardMaterial({
          color: l.col,
          roughness: 0.82,
          flatShading: true
        })
      );
      cone.position.y = l.y * scale;
      cone.castShadow = true;
      cone.receiveShadow = true;
      tree.add(cone);
    }
  }

  return tree;
}

function createBushGroup(scale = 1.0, tint = 0x49a046) {
  const bush = new THREE.Group();
  const parts = [
    { x: 0, y: 0.28, z: 0, r: 0.42 },
    { x: 0.28, y: 0.22, z: 0.14, r: 0.31 },
    { x: -0.26, y: 0.21, z: -0.1, r: 0.30 }
  ];
  parts.forEach((p, idx) => {
    const mat = new THREE.MeshStandardMaterial({
      color: idx === 0 ? tint : 0x5cb855,
      roughness: 0.82,
      flatShading: true
    });
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(p.r * scale, 1), mat);
    m.position.set(p.x * scale, p.y * scale, p.z * scale);
    m.castShadow = true;
    m.receiveShadow = true;
    bush.add(m);
  });
  return bush;
}

export function createSceneryProps() {
  const group = new THREE.Group();
  const colliders = [];

  // Få træer (6 stk.) placeret langs bagkant og ydre fløje, så de aldrig skygger for bogstaverne fra 30°-kameraet
  const treeSpots = [
    { x: -12.3, z: -8.6, scale: 1.05, variant: 0 },
    { x: -6.4, z: -8.8, scale: 0.95, variant: 1 },
    { x: 0.1, z: -8.7, scale: 1.08, variant: 0 },
    { x: 6.4, z: -8.8, scale: 0.98, variant: 1 },
    { x: 12.2, z: -8.4, scale: 1.04, variant: 0 },
    { x: -12.4, z: 3.1, scale: 0.86, variant: 1 }
  ];

  for (const t of treeSpots) {
    if (!isClearOfStationsAndSpawn(t.x, t.z, 2.3)) continue;
    const y = getTerrainHeight(t.x, t.z);
    if (y < WATER_LEVEL + 0.12) continue;
    const tree = createTreeGroup(t.scale, t.variant);
    tree.position.set(t.x, y - 0.05, t.z);
    group.add(tree);
    colliders.push({ x: t.x, z: t.z, radius: 0.32 * t.scale, restitution: 0.35 });
  }

  // Klipper spredt i landskabet som naturlige forhindringer man skal styre udenom
  const rockSpots = [
    { x: -6.1, z: -4.1, sx: 0.78, sy: 0.58, sz: 0.66, rot: 0.4 },
    { x: 6.3, z: -4.7, sx: 0.85, sy: 0.64, sz: 0.72, rot: 1.1 },
    { x: -0.1, z: -4.9, sx: 0.68, sy: 0.52, sz: 0.60, rot: 2.0 },
    { x: -5.9, z: 4.9, sx: 0.74, sy: 0.54, sz: 0.65, rot: 0.8 },
    { x: 6.4, z: 3.3, sx: 0.82, sy: 0.58, sz: 0.68, rot: 1.7 },
    { x: 12.1, z: -2.4, sx: 0.76, sy: 0.62, sz: 0.70, rot: 2.5 },
    { x: -12.2, z: -3.6, sx: 0.74, sy: 0.56, sz: 0.68, rot: 0.2 },
    { x: 0.2, z: 5.2, sx: 0.64, sy: 0.46, sz: 0.56, rot: 1.3 },
    { x: 12.2, z: 3.6, sx: 0.70, sy: 0.52, sz: 0.62, rot: 0.9 }
  ];

  rockSpots.forEach((r, idx) => {
    if (!isClearOfStationsAndSpawn(r.x, r.z, 2.25)) return;
    const y = getTerrainHeight(r.x, r.z);
    const rock = createStylizedRockMesh(r.sx, r.sy, r.sz, idx + 3);
    rock.position.set(r.x, y + r.sy * 0.24, r.z);
    rock.rotation.y = r.rot;
    group.add(rock);
    colliders.push({
      x: r.x,
      z: r.z,
      radius: Math.max(r.sx, r.sz) * 0.82,
      restitution: 0.42
    });
  });

  // Små rullesten ved bredden af de to lave søer (uden at spærre adgangen)
  LAKES.forEach((lake, lIdx) => {
    for (let k = 0; k < 5; k++) {
      const ang = lIdx * 1.3 + k * 1.25;
      const px = lake.x + Math.cos(ang) * (lake.rx * 0.95);
      const pz = lake.z + Math.sin(ang) * (lake.rz * 0.95);
      if (!isClearOfStationsAndSpawn(px, pz, 2.0)) continue;
      const py = getTerrainHeight(px, pz);
      const pebble = createStylizedRockMesh(0.28, 0.20, 0.24, 20 + lIdx * 7 + k);
      pebble.position.set(px, py + 0.06, pz);
      group.add(pebble);
    }
  });

  // Bløde grønne buske rundt i landskabet
  const bushSpots = [
    { x: -11.6, z: -6.3, s: 0.95 },
    { x: 11.7, z: -6.8, s: 0.92 },
    { x: -8.6, z: 2.7, s: 0.84 },
    { x: -3.4, z: 2.3, s: 0.78 },
    { x: 4.1, z: -2.9, s: 0.80 },
    { x: 8.8, z: -2.6, s: 0.86 },
    { x: -6.5, z: 8.4, s: 0.82 },
    { x: 6.6, z: 8.3, s: 0.85 },
    { x: -12.1, z: 8.2, s: 0.90 },
    { x: 12.1, z: 8.1, s: 0.88 }
  ];

  bushSpots.forEach((b, idx) => {
    if (!isClearOfStationsAndSpawn(b.x, b.z, 2.1)) return;
    const y = getTerrainHeight(b.x, b.z);
    if (y < WATER_LEVEL + 0.06) return;
    const bush = createBushGroup(b.s, idx % 2 === 0 ? 0x489e44 : 0x55ad4a);
    bush.position.set(b.x, y - 0.04, b.z);
    bush.rotation.y = idx * 0.9;
    group.add(bush);
    colliders.push({ x: b.x, z: b.z, radius: 0.34 * b.s, restitution: 0.25 });
  });

  // Små tørre strågræs-tuer på stejlere skråninger (uden kollision) som visuel hældnings-markør
  const tuftMatDry = new THREE.MeshStandardMaterial({
    color: 0xd9c067,
    roughness: 0.92,
    flatShading: true
  });
  const tuftMatWarm = new THREE.MeshStandardMaterial({
    color: 0xc5a654,
    roughness: 0.92,
    flatShading: true
  });

  for (let gx = -11.5; gx <= 11.5; gx += 2.3) {
    for (let gz = -7.8; gz <= 7.8; gz += 2.2) {
      const jx = gx + 0.55 * Math.sin(gx * 1.7 + gz);
      const jz = gz + 0.55 * Math.cos(gz * 1.9 - gx);
      if (!isClearOfStationsAndSpawn(jx, jz, 1.85)) continue;
      const sample = getTerrainSample(jx, jz);
      const slope = Math.hypot(sample.dhdx, sample.dhdz);
      if (sample.h > WATER_LEVEL + 0.14 && slope > 0.125) {
        const tuft = new THREE.Group();
        for (let b = 0; b < 3; b++) {
          const blade = new THREE.Mesh(
            new THREE.ConeGeometry(0.07, 0.30 + (b % 2) * 0.07, 5),
            b % 2 === 0 ? tuftMatDry : tuftMatWarm
          );
          const ang = (b / 3) * Math.PI * 2 + jx;
          blade.position.set(Math.cos(ang) * 0.07, 0.12, Math.sin(ang) * 0.07);
          blade.rotation.z = Math.cos(ang) * 0.24;
          blade.rotation.x = Math.sin(ang) * 0.24;
          blade.castShadow = false;
          tuft.add(blade);
        }
        tuft.position.set(jx, sample.h - 0.02, jz);
        group.add(tuft);
      }
    }
  }

  return { group, colliders };
}
