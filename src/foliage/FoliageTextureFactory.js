import * as THREE from 'three';
import { mulberry32, paintContext } from '../util.js';
import { LeafCanvas, SEQUOIA_PALETTE, FIR_PALETTE, WHITETHORN_PALETTE, MANZANITA_PALETTE, paintSequoia, paintFir, paintShrub } from './painters.js';

// ---------------------------------------------------------------------------
// Foliage textures
//
// Colour and alpha are painted on two separate canvases and merged into a
// DataTexture. Painting leaves onto a transparent canvas would premultiply
// the edges with black, which shows up as dark/grey fringes once mipmapped.
// Here every transparent texel still carries foliage green, so edges stay
// clean at any distance. A normal map is derived from the alpha (as height)
// so individual scale-leaves catch the light up close.
// ---------------------------------------------------------------------------

/** Alpha cutoff shared by foliage materials and their mip chains. */
export const ALPHA_TEST = 0.38;

const SIZE = 1024;
const KINDS = {
  sequoia: { palette: SEQUOIA_PALETTE, paint: paintSequoia },
  fir: { palette: FIR_PALETTE, paint: paintFir },
  whitethorn: { palette: WHITETHORN_PALETTE, paint: paintShrub },
  manzanita: { palette: MANZANITA_PALETTE, paint: paintShrub },
};

/**
 * Paints, packs and caches foliage textures ({ map, normalMap }) per
 * kind and seed, so every material for one species shares the same GPU textures.
 */
export class FoliageTextureFactory {
  #cache = new Map();

  /** Returns { map, normalMap } for one of the KINDS. */
  get(kind = 'sequoia', seed = 3) {
    const key = `${kind}-${seed}`;
    if (!this.#cache.has(key)) this.#cache.set(key, FoliageTextureFactory.#create(kind, seed));
    return this.#cache.get(key);
  }

  static #create(kind, seed) {
    const S = SIZE;
    const { palette: P, paint } = KINDS[kind];
    const colCv = document.createElement('canvas');
    const alpCv = document.createElement('canvas');
    colCv.width = colCv.height = alpCv.width = alpCv.height = S;
    const c = paintContext(colCv);
    const a = paintContext(alpCv);
    c.fillStyle = P.base; // transparent texels still hold foliage colour
    c.fillRect(0, 0, S, S);
    a.fillStyle = '#000';
    a.fillRect(0, 0, S, S);
    paint(new LeafCanvas(c, a), S, mulberry32(seed), P);

    const col = c.getImageData(0, 0, S, S).data;
    const alp = a.getImageData(0, 0, S, S).data;
    const data = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) {
      data[i * 4] = col[i * 4];
      data[i * 4 + 1] = col[i * 4 + 1];
      data[i * 4 + 2] = col[i * 4 + 2];
      data[i * 4 + 3] = alp[i * 4];
    }
    const map = finish(new THREE.DataTexture(data, S, S));
    map.mipmaps = buildMipChain(data, S);
    map.generateMipmaps = false;
    map.colorSpace = THREE.SRGBColorSpace;
    const normalMap = finish(new THREE.DataTexture(heightToNormal(alp, S, 2.5), S, S));
    return { map, normalMap };
  }
}

function finish(t) {
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function heightToNormal(alpha, S, strength) {
  const out = new Uint8Array(S * S * 4);
  const h = (x, y) => alpha[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      out[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      out[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      out[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}

// Alpha-tested foliage thins out with distance: box-filtered mip levels
// average alpha below the cutoff, so distant trees look bare. Build the mip
// chain by hand and rescale each level's alpha so the fraction of texels
// passing the alpha test matches the full-resolution texture
// (alpha-to-coverage-preserving mipmaps, Castaño 2010).
function coverage(data, n, scale) {
  const cut = ALPHA_TEST * 255;
  let c = 0;
  for (let i = 3; i < n * 4; i += 4) if (Math.min(255, data[i] * scale) > cut) c++;
  return c / n;
}

function buildMipChain(base, S) {
  const target = coverage(base, S * S, 1);
  const mips = [{ data: base, width: S, height: S }];
  let prev = base, size = S;
  while (size > 1) {
    const ns = size >> 1;
    const out = new Uint8Array(ns * ns * 4);
    for (let y = 0; y < ns; y++) {
      for (let x = 0; x < ns; x++) {
        const o = (y * ns + x) * 4;
        const i00 = (2 * y * size + 2 * x) * 4, i01 = i00 + 4, i10 = i00 + size * 4, i11 = i10 + 4;
        for (let ch = 0; ch < 4; ch++) out[o + ch] = (prev[i00 + ch] + prev[i01 + ch] + prev[i10 + ch] + prev[i11 + ch]) >> 2;
      }
    }
    // Binary-search an alpha scale that restores the original coverage.
    let lo = 1, hi = 8;
    for (let it = 0; it < 12; it++) {
      const mid = (lo + hi) / 2;
      if (coverage(out, ns * ns, mid) < target) lo = mid;
      else hi = mid;
    }
    const k = (lo + hi) / 2;
    const scaled = new Uint8Array(out);
    for (let i = 3; i < scaled.length; i += 4) scaled[i] = Math.min(255, out[i] * k);
    mips.push({ data: scaled, width: ns, height: ns });
    prev = out; // keep filtering from unscaled data
    size = ns;
  }
  return mips;
}
