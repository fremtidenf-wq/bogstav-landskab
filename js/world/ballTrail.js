/**
 * BallTrailManager (Letvægts GPU-udgave)
 * - Gemmer et fast ring-buffer af sporsegmenter på GPU'en.
 * - Terrænhøjden beregnes KUN én gang når kuglen har rullet et lille stykke (0.20 m) —
 *   aldrig for gamle punkter.
 * - Hele udtoningen efter ~8 sekunder samt bløde kanter klares af en lille GPU-shader
 *   ved blot at opdatere ét enkelt tal (uTime) pr. frame -> praktisk talt 0 CPU-belastning.
 */

import * as THREE from 'three';
import {
  WATER_LEVEL,
  getTerrainHeight,
  getTerrainSample
} from './terrain.js';

const MAX_SEGMENTS = 260;        // Plads til over 50 meter sammenhængende rullespor
const VERTS_PER_SEG = 6;         // 3 punkter på tværs (venstre, midt, højre) x 2 ender pr. segment
const INDICES_PER_SEG = 12;      // 2 quads (4 trekanter) pr. segment
const SAMPLE_SPACING = 0.20;
const BASE_HALF_WIDTH = 0.39;

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export class BallTrailManager {
  constructor() {
    this.writeSlot = 0;
    this.lastNode = null;
    this.lastDirX = 0;
    this.lastDirZ = 0;
    this.hasLastDir = false;

    const totalVerts = MAX_SEGMENTS * VERTS_PER_SEG;
    const totalIndices = MAX_SEGMENTS * INDICES_PER_SEG;

    this.positions = new Float32Array(totalVerts * 3);
    this.colors = new Float32Array(totalVerts * 3);
    // Pakket pr. vertex: x = tværposition [-1..1], y = fødselstidspunkt, z = maxOpacity, w = erVand (0 eller 1)
    this.meta = new Float32Array(totalVerts * 4);

    // Initialiser fødselstidspunkt langt i fortiden så ubrugte slots er helt usynlige
    for (let i = 0; i < totalVerts; i++) {
      this.meta[i * 4 + 1] = -999.0;
    }

    const indices = new Uint16Array(totalIndices);
    for (let s = 0; s < MAX_SEGMENTS; s++) {
      const v0 = s * VERTS_PER_SEG;     // forrige tværsnit: v0(L), v0+1(C), v0+2(R)
      const v1 = v0 + 3;                // næste tværsnit:   v1(L), v1+1(C), v1+2(R)
      const i0 = s * INDICES_PER_SEG;
      // Venstre halvdel (L -> C)
      indices[i0 + 0] = v0;
      indices[i0 + 1] = v1;
      indices[i0 + 2] = v0 + 1;
      indices[i0 + 3] = v0 + 1;
      indices[i0 + 4] = v1;
      indices[i0 + 5] = v1 + 1;
      // Højre halvdel (C -> R)
      indices[i0 + 6] = v0 + 1;
      indices[i0 + 7] = v1 + 1;
      indices[i0 + 8] = v0 + 2;
      indices[i0 + 9] = v0 + 2;
      indices[i0 + 10] = v1 + 1;
      indices[i0 + 11] = v1 + 2;
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.colAttr = new THREE.BufferAttribute(this.colors, 3);
    this.metaAttr = new THREE.BufferAttribute(this.meta, 4);

    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('aColor', this.colAttr);
    this.geometry.setAttribute('aMeta', this.metaAttr);
    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0.0 }
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute vec4 aMeta;
        varying vec3 vColor;
        varying vec4 vMeta;
        void main() {
          vColor = aColor;
          vMeta = aMeta;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vColor;
        varying vec4 vMeta;
        void main() {
          float age = uTime - vMeta.y;
          float isWater = vMeta.w;
          float fadeEnd = mix(11.6, 5.2, isWater);
          if (age < 0.0 || age >= fadeEnd) discard;

          // Tydeligt spor i ~7.6 sek på land, derefter blød udtoning i græsset
          float fadeStart = mix(7.6, 2.0, isWater);
          float life = 1.0 - smoothstep(fadeStart, fadeEnd, age);
          life *= mix(1.0, 0.85, clamp(age / max(0.01, fadeStart), 0.0, 1.0));

          // Blød udtoning mod sporets sider
          float edge = 1.0 - smoothstep(0.32, 1.0, abs(vMeta.x));
          float alpha = vMeta.z * life * edge;
          if (alpha < 0.004) discard;

          gl_FragColor = vec4(vColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  clear() {
    this.lastNode = null;
    this.hasLastDir = false;
    const totalVerts = MAX_SEGMENTS * VERTS_PER_SEG;
    for (let i = 0; i < totalVerts; i++) {
      this.meta[i * 4 + 1] = -999.0;
    }
    this.metaAttr.needsUpdate = true;
  }

  breakSegment() {
    this.lastNode = null;
    this.hasLastDir = false;
  }

  /**
   * Opdaterer kun ét GPU-uniform pr. frame + skriver 1 nyt segment når kuglen har flyttet sig 0.20 m.
   */
  update(elapsed, ballX, ballZ, ballSpeed) {
    this.material.uniforms.uTime.value = elapsed;

    if (ballSpeed < 0.06) return;

    if (!this.lastNode) {
      this.lastNode = this._samplePoint(ballX, ballZ, 0, 1, elapsed, false);
      return;
    }

    const dx = ballX - this.lastNode.x;
    const dz = ballZ - this.lastNode.z;
    const dist = Math.hypot(dx, dz);
    if (dist < SAMPLE_SPACING) return;

    const dirX = dx / dist;
    const dirZ = dz / dist;
    const sample = getTerrainSample(ballX, ballZ);
    const inWater = sample.h < WATER_LEVEL - 0.025;

    // Ved vandkant eller skarpt retningsskift starter vi et rent nyt segment uden twist
    if (
      inWater !== this.lastNode.inWater ||
      (this.hasLastDir && dirX * this.lastDirX + dirZ * this.lastDirZ < 0.18)
    ) {
      this.hasLastDir = false;
      this.lastNode = this._samplePoint(ballX, ballZ, -dirZ, dirX, elapsed, true);
      return;
    }

    let rx = -dirZ;
    let rz = dirX;
    if (!this.lastNode.hasPerp) {
      this.lastNode = this._samplePoint(this.lastNode.x, this.lastNode.z, rx, rz, this.lastNode.time, true);
    } else {
      const bx = rx + this.lastNode.rx;
      const bz = rz + this.lastNode.rz;
      const bLen = Math.hypot(bx, bz);
      if (bLen > 1e-4) {
        rx = bx / bLen;
        rz = bz / bLen;
      }
    }

    const nextNode = this._samplePoint(ballX, ballZ, rx, rz, elapsed, true);
    this._writeSegmentToSlot(this.writeSlot, this.lastNode, nextNode);
    this.writeSlot = (this.writeSlot + 1) % MAX_SEGMENTS;

    this.lastNode = nextNode;
    this.lastDirX = dirX;
    this.lastDirZ = dirZ;
    this.hasLastDir = true;
  }

  _samplePoint(x, z, rx, rz, time, hasPerp) {
    const sample = getTerrainSample(x, z);
    const slope = Math.hypot(sample.dhdx, sample.dhdz);
    const inWater = sample.h < WATER_LEVEL - 0.025;
    const dryFactor = inWater ? 0 : smoothstep(0.08, 0.20, slope);

    let r, g, b, opacity;
    if (inWater) {
      r = 0.78;
      g = 0.95;
      b = 1.0;
      opacity = 0.44;
    } else {
      const grassR = 0.21, grassG = 0.30, grassB = 0.13;
      const earthR = 0.39, earthG = 0.27, earthB = 0.13;
      r = grassR + (earthR - grassR) * dryFactor;
      g = grassG + (earthG - grassG) * dryFactor;
      b = grassB + (earthB - grassB) * dryFactor;
      opacity = 0.68 + 0.06 * dryFactor;
    }

    // Forudberegn de 3 tværpunkter (venstre, midt, højre) én gang
    const pts = [-1.0, 0.0, 1.0].map((side) => {
      const vx = x + rx * side * BASE_HALF_WIDTH;
      const vz = z + rz * side * BASE_HALF_WIDTH;
      const gh = side === 0 ? sample.h : getTerrainHeight(vx, vz);
      const vy = (inWater ? Math.max(gh, WATER_LEVEL) : gh) + 0.024;
      return { vx, vy, vz, side };
    });

    return { x, z, rx, rz, hasPerp, inWater, r, g, b, opacity, time, pts };
  }

  _writeSegmentToSlot(slot, prevNode, nextNode) {
    const baseVert = slot * VERTS_PER_SEG;
    const writeCross = (offset, node) => {
      const isWaterF = node.inWater ? 1.0 : 0.0;
      for (let c = 0; c < 3; c++) {
        const vIdx = baseVert + offset + c;
        const p = node.pts[c];
        this.positions[vIdx * 3] = p.vx;
        this.positions[vIdx * 3 + 1] = p.vy;
        this.positions[vIdx * 3 + 2] = p.vz;

        this.colors[vIdx * 3] = node.r;
        this.colors[vIdx * 3 + 1] = node.g;
        this.colors[vIdx * 3 + 2] = node.b;

        this.meta[vIdx * 4] = p.side;
        this.meta[vIdx * 4 + 1] = node.time;
        this.meta[vIdx * 4 + 2] = node.opacity;
        this.meta[vIdx * 4 + 3] = isWaterF;
      }
    };

    writeCross(0, prevNode);
    writeCross(3, nextNode);

    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.metaAttr.needsUpdate = true;
  }
}
