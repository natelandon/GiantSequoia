// Procedural painters for foliage card textures. Each paints colour onto one
// canvas and coverage (white) onto a matching alpha canvas.

export const SEQUOIA_PALETTE = {
  base: '#46582c',
  inner: ['#38491f', '#425627', '#4a5d2c', '#3c4d2a'], // shaded
  mid: ['#5f7636', '#697f3b', '#728844', '#5f763d'],
  tip: ['#8d9f4e', '#98aa58', '#a2b260', '#8ea257'], // new growth at the tips
  stem: '#5b4a2c',
};
export const FIR_PALETTE = {
  base: '#39462b',
  inner: ['#313d27', '#37442a', '#2f3b29'],
  mid: ['#4c5c37', '#54653c', '#48593a'],
  tip: ['#75874f', '#7f9157', '#6c7f50'],
  stem: '#5a4a39',
};
// Shrubs of the grove floor. `leaf`: [length, width] as a share of the texture.
export const WHITETHORN_PALETTE = {
  base: '#74783f', inner: ['#5b612f', '#666b36'], mid: ['#7f8447', '#8b8f50', '#777c40'], tip: ['#9fa160', '#aaab6a'],
  stem: '#a39a86', leaf: [0.05, 0.022],
};
export const MANZANITA_PALETTE = {
  base: '#66702e', inner: ['#505a22', '#5a6428'], mid: ['#747f34', '#80893b', '#6d772f'], tip: ['#98a048', '#a5ab54'],
  stem: '#7a3526', leaf: [0.044, 0.028],
};

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

/**
 * A colour canvas and an alpha canvas painted in lockstep: every shape is
 * drawn once in its colour and once in white on the alpha canvas.
 */
export class LeafCanvas {
  /** @param {CanvasRenderingContext2D} color @param {CanvasRenderingContext2D} alpha */
  constructor(color, alpha) {
    this.color = color;
    this.alpha = alpha;
  }

  /** Runs draw(ctx, style) on the colour canvas with `style`, then on the alpha canvas with white. */
  both(style, draw) {
    draw(this.color, style);
    draw(this.alpha, '#fff');
  }
}

// Giant sequoia: woody twig carrying many cord-like branchlets. Each cord is
// a chain of tiny overlapping awl-shaped scales, so it reads as braided rope.
export function paintSequoia(canvas, S, rng, P) {
  const c = canvas.color;
  function scaleLeaf(x, y, ang, len, w, col) {
    canvas.both(col, (ctx, style) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.fillStyle = style;
      ctx.beginPath();
      ctx.moveTo(0, -w);
      ctx.quadraticCurveTo(len * 0.6, -w * 0.9, len, 0); // pointed tip
      ctx.quadraticCurveTo(len * 0.6, w * 0.9, 0, w);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });
    // Light catches the upper edge of each scale.
    c.save();
    c.translate(x, y);
    c.rotate(ang);
    c.strokeStyle = 'rgba(210,225,170,0.25)';
    c.lineWidth = 0.8;
    c.beginPath();
    c.moveTo(len * 0.1, -w * 0.6);
    c.lineTo(len * 0.85, -w * 0.15);
    c.stroke();
    c.restore();
  }

  // One cord: scales alternate left/right along a gently curving path, and
  // get smaller and lighter toward the growing tip.
  function cord(x, y, ang, len, w) {
    const steps = Math.floor(len / (w * 0.9));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      ang += (rng() - 0.5) * 0.08 + 0.004; // slight droop
      x += Math.cos(ang) * w * 0.9;
      y += Math.sin(ang) * w * 0.9;
      const zone = t < 0.35 ? P.inner : t < 0.8 ? P.mid : P.tip;
      const side = i % 2 ? 1 : -1;
      const ww = w * (1 - t * 0.45);
      scaleLeaf(x, y, ang + side * 0.55, ww * 2.4, ww * 0.75, pick(rng, zone));
    }
  }

  function spray(x, y, ang, len) {
    // Woody axis.
    const pts = [[x, y]];
    let px = x, py = y, pa = ang;
    const n = 12;
    for (let i = 0; i < n; i++) {
      pa += (rng() - 0.5) * 0.1;
      px += Math.cos(pa) * (len / n);
      py += Math.sin(pa) * (len / n);
      pts.push([px, py]);
    }
    canvas.both(P.stem, (ctx, style) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
    });
    // Branchlets: alternate sides, angled forward, shorter toward the tip.
    for (let i = 1; i < n; i++) {
      const [bx, by] = pts[i];
      const t = i / n;
      const side = i % 2 ? 1 : -1;
      const bl = len * (0.45 - t * 0.3) * (0.8 + rng() * 0.4);
      cord(bx, by, pa + side * (0.7 + rng() * 0.3), bl, 4.2 + rng() * 1.2);
    }
    cord(px, py, pa, len * 0.25, 4.5); // leading tip
  }

  // Sprays fan out from the lower middle of the card toward the edges.
  for (let k = 0; k < 9; k++) {
    const ang = -Math.PI / 2 + (k / 8 - 0.5) * 2.6 + (rng() - 0.5) * 0.25;
    const r0 = 40 + rng() * 60;
    const x = S / 2 + Math.cos(ang) * r0;
    const y = S * 0.62 + Math.sin(ang) * r0 * 0.6;
    spray(x, y, ang, S * (0.3 + rng() * 0.12));
  }
}

// White fir: one whole flat bough, base at the top of the canvas and tip at the
// bottom, with twigs in pairs carrying two ranks of short, straight needles.
export function paintFir(canvas, S, rng, P) {
  const line = (col, width, x0, y0, x1, y1) => canvas.both(col, (ctx, style) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  });
  // A twig: stem, needles, and smaller twigs of its own. `out` = 0 at the bough's stem, 1 at its edge.
  function twig(x, y, ang, len, depth, out0) {
    const step = 5, n = Math.max(3, Math.floor(len / step));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      ang += (rng() - 0.5) * 0.05;
      const nx = x + Math.cos(ang) * step, ny = y + Math.sin(ang) * step;
      line(P.stem, depth ? 2 : 3.5, x, y, nx, ny);
      x = nx;
      y = ny;
      const out = Math.min(1, out0 + t * (1 - out0));
      const zone = out < 0.35 ? P.inner : t < 0.78 ? P.mid : P.tip;
      for (const side of [-1, 1]) {
        const a = ang + side * (1.0 + (rng() - 0.5) * 0.4), l = 13 * (0.75 + rng() * 0.5) * (1 - 0.35 * t);
        line(pick(rng, zone), 3, x, y, x + Math.cos(a) * l, y + Math.sin(a) * l);
      }
      if (depth < 2 && i > 1 && i % 5 === 0 && len > 60) {
        const side = (i / 5) % 2 ? 1 : -1;
        twig(x, y, ang + side * (0.7 + rng() * 0.25), len * (0.42 + rng() * 0.15) * (1 - t * 0.75), depth + 1, out);
      }
    }
  }
  const cx = S / 2;
  for (let y = S * 0.03; y < S * 0.93; y += 30 + rng() * 14) {
    const t = y / S;
    // Widest a third of the way out, tapering to the tip; twigs differ in length.
    const reach = S * 0.47 * Math.min(1, 0.45 + t * 1.9) * Math.pow(1 - t, 0.62);
    for (const side of [-1, 1]) twig(cx, y, Math.PI / 2 - side * (1.02 + (rng() - 0.5) * 0.25), reach * (0.7 + rng() * 0.42), 0, 0);
  }
  twig(cx, S * 0.02, Math.PI / 2, S * 0.95, 2, 0.2);
}

/** A shrub's branch: a forking stem with small oval leaves held on both sides. */
export function paintShrub(canvas, S, rng, P) {
  const leaf = (x, y, angle, depth) => {
    const k = 0.75 + rng() * 0.5, l = P.leaf[0] * S * k, w = P.leaf[1] * S * k;
    const style = pick(rng, depth < 0.35 ? P.inner : depth < 0.75 ? P.mid : P.tip);
    canvas.both(style, (ctx, s) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillStyle = s;
      ctx.beginPath();
      ctx.ellipse(l * 0.55, 0, l / 2, w / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    // Pale midrib.
    const c = canvas.color;
    c.strokeStyle = 'rgba(225,230,190,0.16)';
    c.lineWidth = S * 0.0016;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(angle) * l, y + Math.sin(angle) * l);
    c.stroke();
  };
  const grow = (x, y, angle, length, width, level) => {
    const steps = Math.max(5, Math.round(length / (S * 0.026)));
    let a = angle;
    const forks = [];
    for (let i = 0; i < steps; i++) {
      const nx = x + (Math.cos(a) * length) / steps, ny = y + (Math.sin(a) * length) / steps;
      canvas.both(P.stem, (ctx, s) => {
        ctx.strokeStyle = s;
        ctx.lineCap = 'round';
        ctx.lineWidth = width * (1 - (0.7 * i) / steps);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(nx, ny);
        ctx.stroke();
      });
      x = nx;
      y = ny;
      a += (rng() - 0.5) * 0.25;
      if (level === 0 && i > 1 && i % 3 === 0) forks.push([x, y, a + (rng() < 0.5 ? -1 : 1) * (0.55 + rng() * 0.4)]);
      if (level > 0 || i > steps * 0.35) for (const side of [-1, 1]) if (rng() < 0.85) leaf(x, y, a + side * (0.7 + rng() * 0.6), Math.hypot(x / S - 0.5, y / S - 1) + (rng() - 0.5) * 0.3);
    }
    leaf(x, y, a, 1);
    for (const [fx, fy, fa] of forks) grow(fx, fy, fa, length * (0.3 + rng() * 0.2), width * 0.55, level + 1);
  };
  for (const lean of [-0.62, -0.22, 0.2, 0.6]) grow(S * (0.5 + lean * 0.12), S * 0.97, -Math.PI / 2 + lean, S * (0.72 + rng() * 0.14), S * 0.012, 0);
}
