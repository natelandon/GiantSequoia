// Procedural painters for foliage card textures. Each paints colour onto one
// canvas and coverage (white) onto a matching alpha canvas.

export const SEQUOIA_PALETTE = {
  base: '#34482a',
  inner: ['#2f4526', '#38522b', '#3e5a33', '#33493a'], // shaded, slightly blue-green
  mid: ['#4d6a37', '#56743c', '#5e7a46', '#4f6b44'],
  tip: ['#7b9450', '#86a05a', '#90a862', '#7d9a5c'], // new growth at the tips
  stem: '#5b4a2c',
};
export const FIR_PALETTE = {
  base: '#22352b',
  inner: ['#1f3329', '#243a2f', '#203630'],
  mid: ['#2e4a3a', '#35523f', '#2f4b41'],
  tip: ['#4c6d55', '#557861', '#4a6a5c'],
  stem: '#4a3a2a',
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

// White fir: flat sprays with two ranks of short, straight needles.
export function paintFir(canvas, S, rng, P) {
  function branch(x, y, ang, len, needle) {
    const n = Math.floor(len / 3.2);
    canvas.both(P.stem, (ctx, style) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    });
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const bx = x + Math.cos(ang) * i * 3.2, by = y + Math.sin(ang) * i * 3.2;
      const zone = t < 0.4 ? P.inner : t < 0.85 ? P.mid : P.tip;
      for (const side of [-1, 1]) {
        const na = ang + side * (1.15 + (rng() - 0.5) * 0.3);
        const nl = needle * (0.8 + rng() * 0.4) * (1 - t * 0.3);
        canvas.both(pick(rng, zone), (ctx, style) => {
          ctx.strokeStyle = style;
          ctx.lineWidth = 2.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(na) * nl, by + Math.sin(na) * nl);
          ctx.stroke();
        });
      }
      if (i > 3 && i % 7 === 0 && len > 120) {
        const side = (i / 7) % 2 ? 1 : -1;
        branch(bx, by, ang + side * 0.75, len * 0.4 * (1 - t), needle * 0.85);
      }
    }
  }
  for (let k = 0; k < 7; k++) {
    const ang = -Math.PI / 2 + (k / 6 - 0.5) * 2.4;
    branch(S / 2 + Math.cos(ang) * 30, S * 0.6 + Math.sin(ang) * 20, ang, S * (0.32 + rng() * 0.1), 15);
  }
}
