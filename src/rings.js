import * as THREE from 'three';
import { RING_FIRST_YEAR, RING_LAST_DATA_YEAR, RING_INDEX, RING_SAMPLES, FIRE_YEARS } from './data/rings.js';
import { makeBarkMaterial } from './tree.js';
import { mulberry32, clamp, paintContext } from './util.js';

// ---------------------------------------------------------------------------
// Tree-ring model built from real data (see src/data/rings.js for sources).
//
// Ring widths = real growth index for each year x an age trend (young trees
// lay down wider rings), scaled so the rings fill this trunk's wood radius.
// The index is a regional average of many giant sequoias, so this is "a
// tree like this one", not the measured rings of one specific tree.
// ---------------------------------------------------------------------------
export const LAST_RING_YEAR = 2025; // the 2026 ring is still forming
export const WOOD_RADIUS = 3.5; // m, pith to inner bark at chest height
export const BARK = 0.4; // m of bark outside the wood
export const COOKIE_R = WOOD_RADIUS + BARK;
const SAPWOOD_RINGS = 110; // giant sequoia sapwood is a thin pale band

const fireMap = new Map(FIRE_YEARS.map(([y, scarred, recording]) => [y, { scarred, recording }]));

function buildRings() {
  const n = LAST_RING_YEAR - RING_FIRST_YEAR + 1;
  const years = new Int32Array(n), index = new Float32Array(n), samples = new Int32Array(n);
  const inner = new Float32Array(n), outer = new Float32Array(n);
  const raw = new Float32Array(n);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const y = RING_FIRST_YEAR + i;
    years[i] = y;
    const hasData = y <= RING_LAST_DATA_YEAR;
    index[i] = hasData ? RING_INDEX[i] : NaN;
    samples[i] = hasData ? RING_SAMPLES[i] : 0;
    const trend = Math.exp(-i / 1600); // matches the trunk growth curve in tree.js
    raw[i] = trend * clamp(hasData ? index[i] : 1, 0.06, 2.2);
    total += raw[i];
  }
  let r = 0;
  for (let i = 0; i < n; i++) {
    inner[i] = r;
    r += (raw[i] / total) * WOOD_RADIUS;
    outer[i] = r;
  }
  return { n, years, index, samples, inner, outer };
}
export const RINGS = buildRings();

export function ringOfYear(year) {
  const i = year - RING_FIRST_YEAR;
  return i >= 0 && i < RINGS.n ? i : -1;
}

/** Ring index containing radius r (m from the pith), or -1 for bark/outside. */
export function ringAtRadius(r) {
  if (r < 0 || r > WOOD_RADIUS) return -1;
  let lo = 0, hi = RINGS.n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (RINGS.outer[mid] < r) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function fireIn(year) {
  return fireMap.get(year) ?? null;
}

/** Plain-language reading of a growth index value. */
export function describeGrowth(idx) {
  if (Number.isNaN(idx)) return { label: 'No data yet', tone: 'none', text: 'The published record ends in 2012, so this ring has not been measured yet.' };
  if (idx < 0.5) return { label: 'Very narrow ring', tone: 'drought', text: 'Very little growth, a sign of severe drought: little winter snow, so little water in the summer.' };
  if (idx < 0.8) return { label: 'Narrow ring', tone: 'dry', text: 'Below-average growth, typical of a dry year with a thin snowpack.' };
  if (idx <= 1.2) return { label: 'Average ring', tone: 'avg', text: 'About normal growth for this tree at this age.' };
  return { label: 'Wide ring', tone: 'wet', text: 'Strong growth, usually after a wet winter and deep snowpack.' };
}

// Rings are not perfect circles. The same gentle outline is used for the
// texture, the slab's shape and click picking, so they all line up.
export function outline(theta) {
  return 1 + 0.028 * Math.sin(2 * theta + 0.7) + 0.016 * Math.sin(3 * theta + 2.1) + 0.009 * Math.sin(5 * theta + 0.4);
}

// ---------------------------------------------------------------------------
// The cross-section texture ("tree cookie").
// ---------------------------------------------------------------------------
function drawCookie(size = 2048) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = paintContext(cv);
  const C = size / 2;
  const pxPerM = C / COOKIE_R;
  const rng = mulberry32(77);
  // Canvas y points down but texture v points up: flip y so canvas angles
  // match UV angles (used by the highlight shader and click picking).
  const pt = (th, rPx) => [C + Math.cos(th) * rPx, C - Math.sin(th) * rPx];
  const path = (rMeters, steps = 160) => {
    c.beginPath();
    for (let k = 0; k <= steps; k++) {
      const th = (k / steps) * Math.PI * 2;
      const [x, y] = pt(th, rMeters * pxPerM * outline(th));
      k ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.closePath();
  };

  // Bark: fibrous cinnamon band with dark furrows.
  c.fillStyle = '#7a3a1e';
  path(COOKIE_R, 220);
  c.fill();
  for (let k = 0; k < 900; k++) {
    const th = rng() * Math.PI * 2;
    const r0 = WOOD_RADIUS * outline(th), r1 = COOKIE_R * outline(th) * (0.97 + rng() * 0.03);
    c.strokeStyle = rng() < 0.3 ? '#3a1a0c' : ['#9a4e2a', '#b0603a', '#6a2e16'][k % 3];
    c.lineWidth = 1 + rng() * 2.5;
    c.beginPath();
    c.moveTo(...pt(th, r0 * pxPerM));
    c.lineTo(...pt(th + (rng() - 0.5) * 0.01, r1 * pxPerM));
    c.stroke();
  }

  // Wood: heartwood (deep red-brown) with a thin pale sapwood band outside.
  const sapStart = RINGS.inner[RINGS.n - SAPWOOD_RINGS];
  c.fillStyle = '#d8b48a';
  path(WOOD_RADIUS);
  c.fill();
  const g = c.createRadialGradient(C, C, 0, C, C, sapStart * pxPerM);
  g.addColorStop(0, '#9c4a2c');
  g.addColorStop(0.7, '#a8532f');
  g.addColorStop(1, '#8e4126');
  c.fillStyle = g;
  path(sapStart);
  c.fill();

  // Latewood lines: one per year, darker and thicker for narrow (dry) rings.
  for (let i = 0; i < RINGS.n; i++) {
    const idx = RINGS.index[i];
    const sap = i >= RINGS.n - SAPWOOD_RINGS;
    const dry = Number.isNaN(idx) ? 0.3 : clamp(1 - idx, 0, 1);
    c.strokeStyle = sap ? `rgba(120,80,45,${0.35 + dry * 0.4})` : `rgba(55,18,8,${0.3 + dry * 0.55})`;
    c.lineWidth = Math.max(0.6, (RINGS.outer[i] - RINGS.inner[i]) * pxPerM * (0.25 + dry * 0.35));
    path(RINGS.outer[i], i < 200 ? 120 : 200);
    c.stroke();
  }

  // Fire scars: healed lesions in the rings on the up-slope side (+angle ~ 90 deg).
  for (const [year, scarred] of FIRE_YEARS) {
    const i = ringOfYear(year);
    if (i < 0) continue;
    const th = Math.PI / 2 + (rng() - 0.5) * 0.25;
    const r = RINGS.outer[i] * outline(th) * pxPerM;
    const span = 0.05 + Math.min(scarred, 8) * 0.012;
    c.strokeStyle = '#140805';
    c.lineWidth = 3 + Math.min(scarred, 6);
    c.beginPath();
    c.arc(C, C, r, -th - span, -th + span); // canvas angles run clockwise
    c.stroke();
  }

  // Pith and a few radial drying checks.
  c.fillStyle = '#3a1a0e';
  c.beginPath();
  c.arc(C, C, 5, 0, Math.PI * 2);
  c.fill();
  for (let k = 0; k < 6; k++) {
    const th = rng() * Math.PI * 2;
    const r0 = (0.35 + rng() * 0.4) * WOOD_RADIUS * pxPerM;
    c.strokeStyle = 'rgba(30,10,4,0.8)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(...pt(th, r0 * outline(th)));
    c.lineTo(...pt(th + 0.01, WOOD_RADIUS * pxPerM * outline(th)));
    c.stroke();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ---------------------------------------------------------------------------
// The 3D slab, with selected/hovered ring highlighting in the shader.
// ---------------------------------------------------------------------------
export function createCookie() {
  const geo = new THREE.CylinderGeometry(COOKIE_R, COOKIE_R * 1.01, 0.8, 160, 1, false);
  // Bend the outline to match the rings (x = r sin(theta), z = r cos(theta) in three.js).
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    if (Math.hypot(x, z) < 1e-4) continue;
    const s = outline(Math.atan2(x, z));
    p.setX(i, x * s);
    p.setZ(i, z * s);
  }
  // Side UVs: tile the bark around the circumference.
  const sideCount = (160 + 1) * 2;
  for (let i = 0; i < sideCount; i++) uv.setXY(i, uv.getX(i) * 10, uv.getY(i) * 0.35);
  geo.computeVertexNormals();

  const sel = { value: new THREE.Vector2(-1, -1) };
  const hov = { value: new THREE.Vector2(-1, -1) };
  const faceMat = new THREE.MeshStandardMaterial({ map: drawCookie(), roughness: 0.75 });
  faceMat.onBeforeCompile = (shader) => {
    shader.uniforms.uSel = sel;
    shader.uniforms.uHov = hov;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec2 uSel; uniform vec2 uHov;
        float cookieOutline(float t) { return 1.0 + 0.028 * sin(2.0 * t + 0.7) + 0.016 * sin(3.0 * t + 2.1) + 0.009 * sin(5.0 * t + 0.4); }
        float ringBand(float r, vec2 b, float minW) {
          if (b.x < 0.0) return 0.0;
          float c = 0.5 * (b.x + b.y), hw = max(0.5 * (b.y - b.x), minW);
          return 1.0 - smoothstep(hw, hw + minW, abs(r - c));
        }`)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec2 d = vMapUv - 0.5;
          float r = length(d) * 2.0 / cookieOutline(atan(d.y, d.x)); // 0 at pith .. 1 at bark edge
          float px = fwidth(r);
          totalEmissiveRadiance += vec3(1.0, 0.85, 0.35) * ringBand(r, uSel, px * 1.5) * 1.6;
          totalEmissiveRadiance += vec3(0.9, 0.95, 1.0) * ringBand(r, uHov, px) * 0.45;
        }`,
      );
  };
  const barkMat = makeBarkMaterial();
  const mesh = new THREE.Mesh(geo, [barkMat, faceMat, barkMat]);
  mesh.position.set(19, 0.4, 22);
  mesh.rotation.y = -0.6;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.visible = false;

  const toUv = (rMeters) => rMeters / COOKIE_R;
  return {
    mesh,
    /** Highlight ring i (or -1 to clear). */
    setSelected(i) {
      sel.value.set(i < 0 ? -1 : toUv(RINGS.inner[i]), i < 0 ? -1 : toUv(RINGS.outer[i]));
    },
    setHovered(i) {
      hov.value.set(i < 0 ? -1 : toUv(RINGS.inner[i]), i < 0 ? -1 : toUv(RINGS.outer[i]));
    },
    /** Ring index under a raycast hit on the top face, -1 for bark, null if not the face. */
    ringFromHit(hit) {
      if (!hit || hit.face?.materialIndex !== 1 || !hit.uv) return null;
      const dx = hit.uv.x - 0.5, dy = hit.uv.y - 0.5;
      const r = (Math.hypot(dx, dy) * 2) / outline(Math.atan2(dy, dx)) * COOKIE_R;
      return ringAtRadius(r);
    },
  };
}
