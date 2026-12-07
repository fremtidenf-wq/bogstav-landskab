/**
 * 3D Terræn- og topografimodel til Bogstav-Landskab.
 * Definerer en glat analytisk højdefunktion h(x, z) med bakker, 2 lave søer
 * og 12 lokale cirkulære lavninger til bogstavernes landingszoner.
 * Hældninger over hele spillepladen holdes under ~15°, så ethvert punkt, sø og
 * lavning kan forlades ved fuldt muse-vip (±20.5°), mens bakker stadig kræver ekstra vip.
 */

import * as THREE from 'three';

export const BOARD_WIDTH = 28.0;
export const BOARD_DEPTH = 21.0;
export const HALF_W = BOARD_WIDTH / 2;
export const HALF_D = BOARD_DEPTH / 2;
export const BOARD_BASE_Y = -3.4;
export const WATER_LEVEL = 0.0;

export const BOWL_DEPTH = 0.26;
export const BOWL_SIGMA = 0.85;
export const PLATEAU_SIGMA = 1.65;
export const STATION_TRIGGER_RADIUS = 0.98;
export const STATION_EXIT_RADIUS = 1.45;

// To lave søer med bløde bredder så kuglen altid kan rulle både ned i og op af vandet
export const LAKES = [
  { x: -6.1, z: 1.5, rx: 3.0, rz: 2.3, depth: 0.28 },
  { x: 6.6, z: -1.7, rx: 2.85, rz: 2.2, depth: 0.28 }
];

// De 12 bogstav-stationer spredt naturligt over bakker, enge og plateauer
export const LETTER_STATIONS_CONFIG = [
  { letter: 'F', x: -9.2, z: -6.1 },
  { letter: 'A', x: -3.3, z: -6.9 },
  { letter: 'R', x: 3.3, z: -6.8 },
  { letter: 'M', x: 9.3, z: -6.1 },
  { letter: 'O', x: -10.5, z: -0.5 },
  { letter: 'C', x: -1.9, z: -2.2 },
  { letter: 'L', x: 1.7, z: 1.6 },
  { letter: 'T', x: 10.6, z: 1.1 },
  { letter: 'H', x: -9.4, z: 6.0 },
  { letter: 'E', x: -3.5, z: 6.5 },
  { letter: 'S', x: 3.5, z: 6.3 },
  { letter: 'K', x: 9.4, z: 5.7 }
];

/**
 * Rå bakke- og sø-højde uden bogstav-lavninger.
 */
export function getRawHillHeight(x, z) {
  // Bløde, rullende bakker med børnevenlig maksimal hældning over hele pladen
  let h =
    0.34 * Math.sin(x * 0.23 + 0.4) * Math.cos(z * 0.25 - 0.3) +
    0.25 * Math.cos(x * 0.16 - z * 0.20 + 0.8) +
    0.15 * Math.sin(x * 0.36 + z * 0.30) +
    0.10 * Math.cos(x * 0.44 - 0.7) * Math.sin(z * 0.40 + 0.5);

  // Amfiteater-løft mod bagkanten (-Z), og hold alt terræn uden for søerne sikkert over WATER_LEVEL
  const backLift = Math.max(0, (-z + 3.0) / BOARD_DEPTH) * 0.46;
  h = h + 0.52 + backLift;

  // Form de 2 lave sø-bassiner glat i en bred, blød ådal så bredderne aldrig bliver stejle
  for (const lake of LAKES) {
    const dxOuter = (x - lake.x) / (lake.rx * 2.5);
    const dzOuter = (z - lake.z) / (lake.rz * 2.5);
    const d2Outer = dxOuter * dxOuter + dzOuter * dzOuter;
    const wOuter = Math.exp(-d2Outer * 0.75);
    const shoreHeight = WATER_LEVEL + 0.14;
    h = h * (1.0 - wOuter) + shoreHeight * wOuter;

    const dx = (x - lake.x) / lake.rx;
    const dz = (z - lake.z) / lake.rz;
    const d2 = dx * dx + dz * dz;
    const w = Math.exp(-d2 * 1.05);
    const targetBed = WATER_LEVEL - lake.depth;
    h = h * (1.0 - w) + targetBed * w;
  }

  return h;
}

const STATION_ANCHOR_HEIGHT = LETTER_STATIONS_CONFIG.map((st) => {
  const raw = getRawHillHeight(st.x, st.z);
  const minSafeRaw = WATER_LEVEL + BOWL_DEPTH + 0.34;
  return Math.max(raw, minSafeRaw);
});

/**
 * Samlet terrænhøjde h(x, z) inkl. lokalt udjævnede landings-plateauer og bogstav-lavninger.
 */
export function getTerrainHeight(x, z) {
  let h = getRawHillHeight(x, z);

  for (let i = 0; i < LETTER_STATIONS_CONFIG.length; i++) {
    const st = LETTER_STATIONS_CONFIG[i];
    const dx = x - st.x;
    const dz = z - st.z;
    const r2 = dx * dx + dz * dz;

    const flattenWeight = Math.exp(-r2 / (2 * PLATEAU_SIGMA * PLATEAU_SIGMA));
    h = h * (1.0 - flattenWeight) + STATION_ANCHOR_HEIGHT[i] * flattenWeight;
    h -= BOWL_DEPTH * Math.exp(-r2 / (2 * BOWL_SIGMA * BOWL_SIGMA));
  }

  return h;
}

/**
 * Gradient og normalvektor på terrænet til 3D-kuglefysik.
 */
export function getTerrainSample(x, z) {
  const eps = 0.035;
  const h = getTerrainHeight(x, z);
  const hx1 = getTerrainHeight(x + eps, z);
  const hx0 = getTerrainHeight(x - eps, z);
  const hz1 = getTerrainHeight(x, z + eps);
  const hz0 = getTerrainHeight(x, z - eps);

  const dhdx = (hx1 - hx0) / (2 * eps);
  const dhdz = (hz1 - hz0) / (2 * eps);

  const invLen = 1.0 / Math.hypot(dhdx, 1.0, dhdz);
  return {
    h,
    dhdx,
    dhdz,
    nx: -dhdx * invLen,
    ny: 1.0 * invLen,
    nz: -dhdz * invLen,
    inWater: h < WATER_LEVEL - 0.015
  };
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Diskret, sømløs græs- og jordstruktur så øjet tydeligt fornemmer overfladens hældning og vip.
 */
function createGrassDetailTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f3f6ee';
  ctx.fillRect(0, 0, size, size);

  let s = 918273;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  // Bløde jord- og mos-skyggepletter
  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 20;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 255, 245, 0.24)' : 'rgba(155, 168, 138, 0.16)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tusindvis af små fine græsstrå-streger (wrap-around langs kanter så teksturen er sømløs)
  for (let i = 0; i < 2200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 4 + rand() * 7;
    const tilt = (rand() - 0.5) * 0.7;
    ctx.strokeStyle = rand() > 0.45 ? 'rgba(255, 255, 255, 0.34)' : 'rgba(130, 148, 112, 0.26)';
    ctx.lineWidth = 1.2;

    for (const ox of [0, -size, size]) {
      for (const oy of [0, -size, size]) {
        if (x + ox < -15 || x + ox > size + 15 || y + oy < -15 || y + oy > size + 15) continue;
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.lineTo(x + ox + tilt * len, y + oy - len);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(13, 10);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Bygger overflade-meshet med tydelig landskabskarakteristik:
 * - Tørre, solbagte/sandede skråninger hvor hældningen er stor
 * - Frodigt mørkegrønt dal-græs i lavninger med blød ambient skygge
 * - Lyse, solvarme bakketoppe samt dedikerede vandflader i de 2 lave søer.
 */
export function createTerrainMeshGroup() {
  const group = new THREE.Group();

  const segX = 144;
  const segZ = 108;
  const geo = new THREE.PlaneGeometry(BOARD_WIDTH, BOARD_DEPTH, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const colValleyLush = new THREE.Color(0x3f8f38);   // Frodigt, fugtigt dal-græs
  const colLowGrass = new THREE.Color(0x5ab248);     // Almindelig eng
  const colHighGrass = new THREE.Color(0x88cf56);    // Lysere bakkegræs
  const colRidgeCrown = new THREE.Color(0xa6da68);   // Sollys bakketop
  const colDryStraw = new THREE.Color(0xd2bc68);     // Tørt, gulligt skråning-græs
  const colDrySandy = new THREE.Color(0xbe9858);     // Tør, sandet skrænt-jord
  const colSand = new THREE.Color(0xdcc68e);         // Søbred
  const colLakeBed = new THREE.Color(0x88b590);      // Lav søbund
  const colBowlPad = new THREE.Color(0x6ec462);      // Blød mosbund i bogstav-lavning

  const tmpCol = new THREE.Color();
  const dryCol = new THREE.Color();
  const sunDir = new THREE.Vector3(25, 13.8, 5).normalize();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const sample = getTerrainSample(x, z);
    const y = sample.h;
    pos.setY(i, y);

    // Lokal hældning (stejlhed) og krumning (konkav dal vs. konveks bakkekam)
    const slope = Math.hypot(sample.dhdx, sample.dhdz);
    const dCurv = 0.65;
    const avgNeighbors =
      0.25 *
      (getTerrainHeight(x + dCurv, z) +
        getTerrainHeight(x - dCurv, z) +
        getTerrainHeight(x, z + dCurv) +
        getTerrainHeight(x, z - dCurv));
    const concavity = avgNeighbors - y; // > 0 i dale/lavninger, < 0 på bakkekamme

    // Tjek afstand til nærmeste bogstav-lavning (så selve lavningens indre forbliver indbydende grøn)
    let minStationDistSq = 999;
    for (const st of LETTER_STATIONS_CONFIG) {
      const d2 = (x - st.x) ** 2 + (z - st.z) ** 2;
      if (d2 < minStationDistSq) minStationDistSq = d2;
    }

    if (y < WATER_LEVEL - 0.04) {
      const t = Math.min(1, (WATER_LEVEL - y) / 0.32);
      tmpCol.copy(colSand).lerp(colLakeBed, t);
    } else if (y < WATER_LEVEL + 0.11) {
      const t = (y - (WATER_LEVEL - 0.04)) / 0.15;
      tmpCol.copy(colSand).lerp(colValleyLush, Math.max(0, Math.min(1, t)));
    } else {
      const elevT = Math.min(1, Math.max(0, (y - WATER_LEVEL) / 1.25));
      tmpCol.copy(colLowGrass).lerp(colHighGrass, elevT);

      // Frodige, dybere grønne dale (konkave områder samler fugt og skygge)
      if (concavity > 0.005) {
        const valleyW = Math.min(0.72, concavity * 9.5);
        tmpCol.lerp(colValleyLush, valleyW);
      } else if (concavity < -0.005) {
        // Konvekse bakkekamme får lysere, solvarm tone
        const ridgeW = Math.min(0.65, -concavity * 8.5);
        tmpCol.lerp(colRidgeCrown, ridgeW);
      }

      // Tørre skråninger: hvor terrænet hælder mærkbart (uden for selve bogstav-skålens midte)
      const outsideBowlCore = smoothstep(0.55, 1.55, Math.sqrt(minStationDistSq));
      const dryStrength = smoothstep(0.075, 0.20, slope) * outsideBowlCore;
      if (dryStrength > 0.01) {
        const patchNoise =
          0.5 +
          0.32 * Math.sin(x * 1.65 - z * 2.05) +
          0.18 * Math.cos(x * 3.4 + z * 2.9);
        dryCol.copy(colDryStraw).lerp(colDrySandy, Math.max(0, Math.min(1, patchNoise)));
        tmpCol.lerp(dryCol, Math.min(0.88, dryStrength * 0.92));
      }
    }

    // Subtil solside / skyggeside-kontrast + dal-occlusion så 3D-formen står knivskarpt
    const sunFacing = sample.nx * sunDir.x + sample.ny * sunDir.y + sample.nz * sunDir.z;
    const aspectLight = (sunFacing - 0.45) * 0.09;
    const valleyAO = concavity > 0 ? -Math.min(0.06, concavity * 0.85) : 0;
    const grain = 0.018 * Math.sin(x * 3.1 + z * 2.7);
    tmpCol.offsetHSL(0, 0, aspectLight + valleyAO + grain);

    if (minStationDistSq < 1.35) {
      const w = Math.exp(-minStationDistSq / 0.55) * 0.36;
      tmpCol.lerp(colBowlPad, w);
    }

    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: createGrassDetailTexture(),
    vertexColors: true,
    roughness: 0.87,
    metalness: 0.01
  });

  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.castShadow = false;
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Dedikerede vandflader for hver af de 2 lave søer (undgår tilfældige vandpytter ved hjørnerne)
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x3ec6ee,
    transparent: true,
    opacity: 0.7,
    roughness: 0.15,
    metalness: 0.08
  });

  const lakeMeshes = [];
  for (const lake of LAKES) {
    const wGeo = new THREE.PlaneGeometry(lake.rx * 2.5, lake.rz * 2.5, 10, 8);
    wGeo.rotateX(-Math.PI / 2);
    const wMesh = new THREE.Mesh(wGeo, waterMat);
    wMesh.position.set(lake.x, WATER_LEVEL, lake.z);
    wMesh.receiveShadow = true;
    group.add(wMesh);
    lakeMeshes.push({
      geo: wGeo,
      base: wGeo.attributes.position.array.slice()
    });
  }

  const updateWater = (elapsed) => {
    for (const lm of lakeMeshes) {
      const wPos = lm.geo.attributes.position;
      for (let i = 0; i < wPos.count; i++) {
        const bx = lm.base[i * 3];
        const bz = lm.base[i * 3 + 2];
        const ripple =
          0.015 * Math.sin(bx * 2.0 + elapsed * 2.5) +
          0.012 * Math.cos(bz * 2.3 - elapsed * 2.1);
        wPos.setY(i, ripple);
      }
      wPos.needsUpdate = true;
    }
  };

  return { group, terrainMesh, updateWater };
}
