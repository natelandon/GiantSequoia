import * as THREE from 'three';
import { mulberry32, paintContext } from './util.js';

// ---------------------------------------------------------------------------
// Forest-floor litter, painted once at start-up: fir needles, cord-like
// sequoia sprigs, twigs, bark chips and dead leaves lying over one another.
// Colours follow photos of Giant Forest, where the litter is a warm
// red-brown. RGB = colour, alpha = height, so one texture gives both the look
// and the relief. It repeats without a seam.
// ---------------------------------------------------------------------------

const SIZE = 2048;
/** Width of one repeat, in metres. */
export const LITTER_TILE = 3.4;

export function makeLitterTexture(seed = 12) {
  const rng = mulberry32(seed);
  const canvas = () => paintContext(Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }));
  const color = canvas(), height = canvas();
  const pick = (list) => list[Math.floor(rng() * list.length)];
  color.fillStyle = '#5a4130';
  color.fillRect(0, 0, SIZE, SIZE);
  height.fillStyle = '#303030';
  height.fillRect(0, 0, SIZE, SIZE);

  /** Runs draw(ctx) on both canvases, repeated across the edges it overlaps. */
  function lay(x, y, reach, style, level, draw) {
    const l = Math.round(level * 255);
    const xs = x < reach ? [0, SIZE] : x > SIZE - reach ? [0, -SIZE] : [0];
    const ys = y < reach ? [0, SIZE] : y > SIZE - reach ? [0, -SIZE] : [0];
    for (const [ctx, paint] of [[color, style], [height, `rgb(${l},${l},${l})`]]) {
      ctx.fillStyle = ctx.strokeStyle = paint;
      for (const ox of xs) for (const oy of ys) {
        ctx.setTransform(1, 0, 0, 1, x + ox, y + oy);
        draw(ctx);
      }
    }
  }
  /** A gently curved stroke. */
  function strand(x, y, angle, length, width, style, level, bend = 0.3) {
    const dx = Math.cos(angle) * length, dy = Math.sin(angle) * length, b = (rng() - 0.5) * bend;
    lay(x, y, length + width, style, level, (ctx) => {
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-dx / 2, -dy / 2);
      ctx.quadraticCurveTo(-dy * b, dx * b, dx / 2, dy / 2);
      ctx.stroke();
    });
  }

  const at = () => rng() * SIZE;
  const px = SIZE / LITTER_TILE; // pixels per metre
  // Crumbled duff.
  for (let i = 0; i < 9000; i++) {
    const r = 2 + rng() * 6;
    lay(at(), at(), r, pick(['#4b3526', '#644834', '#6d4f39', '#553d2c', '#78583f']), 0.17 + rng() * 0.12, (ctx) => ctx.fillRect(-r / 2, -r / 2, r, r * 0.7));
  }
  const needles = ['#7d5a40', '#8c6648', '#9b7350', '#a9815b', '#6c4c36', '#b58f69', '#86593a', '#94623d'];
  const layers = 5;
  for (let layer = 0; layer < layers; layer++) {
    const level = 0.22 + (layer / layers) * 0.55, jitter = () => level + rng() * 0.1;
    for (let i = 0; i < 15000; i++) strand(at(), at(), rng() * 6.28, (0.012 + rng() * 0.02) * px, 0.9 + rng() * 0.8, pick(needles), jitter());
    // Shed sequoia sprigs: a cord with shorter cords along both sides.
    for (let i = 0; i < 420; i++) {
      const x = at(), y = at(), a = rng() * 6.28, len = (0.05 + rng() * 0.08) * px, style = pick(['#8f6040', '#a26f49', '#7c5236', '#b18358', '#96623c']), h = jitter() + 0.05;
      strand(x, y, a, len, 2.4, style, h, 0.4);
      for (let k = -3; k <= 3; k++) {
        const s = rng() < 0.5 ? 1 : -1, sub = len * (0.2 + rng() * 0.25), sa = a + s * (0.5 + rng() * 0.3);
        const bx = x + (Math.cos(a) * len * k) / 7 + (Math.cos(sa) * sub) / 2, by = y + (Math.sin(a) * len * k) / 7 + (Math.sin(sa) * sub) / 2;
        strand((bx + SIZE) % SIZE, (by + SIZE) % SIZE, sa, sub, 1.7, style, h, 0.3);
      }
    }
    // Dead leaves and chips of bark.
    for (let i = 0; i < 150; i++) {
      const w = (0.006 + rng() * 0.012) * px, l = w * (1.4 + rng() * 1.6), a = rng() * 3.14;
      lay(at(), at(), l, pick(['#a5855f', '#8c674a', '#b0946f', '#765039', '#835539']), jitter() + 0.06, (ctx) => {
        ctx.beginPath();
        ctx.ellipse(0, 0, l / 2, w / 2, a, 0, 6.3);
        ctx.fill();
      });
    }
    // Twigs, some weathered grey.
    for (let i = 0; i < 34; i++) {
      const len = (0.08 + rng() * 0.3) * px, a = rng() * 6.28, x = at(), y = at(), w = 3 + rng() * 4;
      strand(x, y, a, len, w, pick(['#6b5442', '#85705c', '#9a8874', '#54382a']), jitter() + 0.12, 0.15);
      strand(x, y - w * 0.25, a, len * 0.94, w * 0.35, 'rgba(214,188,156,0.22)', level + 0.2, 0.15);
    }
  }

  const rgb = color.getImageData(0, 0, SIZE, SIZE).data, h = height.getImageData(0, 0, SIZE, SIZE).data;
  for (let i = 0; i < rgb.length; i += 4) rgb[i + 3] = h[i];
  const t = new THREE.DataTexture(new Uint8Array(rgb.buffer), SIZE, SIZE);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
