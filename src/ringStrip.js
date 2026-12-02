import { RINGS, ringAtRadius, ringOfYear, fireIn, WOOD_RADIUS } from './rings.js';
import { RING_LAST_DATA_YEAR } from './data/rings.js';
import { clamp } from './util.js';

// ---------------------------------------------------------------------------
// "Increment core" strip: the rings laid out pith (left) to bark (right),
// each drawn at its real relative width. Drag to pan, wheel/pinch or the
// +/- buttons to zoom, click a ring (or use arrow keys) to select it.
// ---------------------------------------------------------------------------
const SAPWOOD_RINGS = 110;

export function createRingStrip(canvas, { formatYear, events = [], onSelect }) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  let viewStart = 0; // metres from the pith at the left edge
  let pxPerM = 1;
  let selected = -1, hovered = -1;
  let pendingZoom = null; // zoom requested before the canvas had a size

  const minPxPerM = () => W / WOOD_RADIUS; // whole core fits
  const maxPxPerM = () => W / 0.02; // ~2 cm across the strip

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const keepCenter = W ? viewStart + W / 2 / pxPerM : null;
    W = r.width;
    H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    if (!W) return;
    if (pendingZoom) {
      const [i, years] = pendingZoom;
      pendingZoom = null;
      zoomToRing(i, years);
    } else if (keepCenter === null) fit();
    else {
      pxPerM = clamp(pxPerM, minPxPerM(), maxPxPerM());
      centerOn(keepCenter);
    }
  }

  function clampView() {
    const span = W / pxPerM;
    viewStart = clamp(viewStart, -span * 0.05, WOOD_RADIUS - span * 0.95);
  }
  function centerOn(m) {
    viewStart = m - W / 2 / pxPerM;
    clampView();
    draw();
  }
  function fit() {
    pxPerM = minPxPerM() * 0.98;
    viewStart = -WOOD_RADIUS * 0.01;
    draw();
  }
  function zoomAt(factor, x) {
    const m = viewStart + x / pxPerM;
    pxPerM = clamp(pxPerM * factor, minPxPerM() * 0.98, maxPxPerM());
    viewStart = m - x / pxPerM;
    clampView();
    draw();
  }
  const xOf = (m) => (m - viewStart) * pxPerM;
  const ringAtX = (x) => ringAtRadius(viewStart + x / pxPerM);

  function niceStep(pxPerYear) {
    for (const s of [1, 2, 5, 10, 25, 50, 100, 250, 500]) if (s * pxPerYear >= 70) return s;
    return 1000;
  }

  function draw() {
    if (!W) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const top = 26, band = Math.max(40, H - 62), bottom = top + band;
    const i0 = Math.max(0, ringAtX(0) === -1 ? 0 : ringAtX(0));
    const i1r = ringAtX(W);
    const i1 = i1r === -1 ? RINGS.n - 1 : i1r;
    const visibleYears = Math.max(1, i1 - i0 + 1);
    const pxPerYear = W / visibleYears;

    // Wood: earlywood (light) then latewood (dark) for every ring.
    for (let i = i0; i <= i1; i++) {
      const x0 = xOf(RINGS.inner[i]), x1 = xOf(RINGS.outer[i]);
      const w = x1 - x0;
      const idx = RINGS.index[i];
      const sap = i >= RINGS.n - SAPWOOD_RINGS;
      const dry = Number.isNaN(idx) ? 0.3 : clamp(1 - idx, 0, 1);
      ctx.fillStyle = sap ? '#dcb98f' : '#b2603a';
      ctx.fillRect(x0, top, w + 0.5, band);
      const late = Math.max(w * (0.22 + dry * 0.3), Math.min(w, 0.6));
      ctx.fillStyle = sap ? `rgba(130,85,48,${0.55 + dry * 0.35})` : `rgba(70,22,10,${0.55 + dry * 0.4})`;
      ctx.fillRect(x1 - late, top, late, band);
      if (Number.isNaN(idx)) {
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(x0, top, w + 0.5, band);
      }
    }
    // Bark beyond the last ring.
    const xb = xOf(WOOD_RADIUS);
    if (xb < W) {
      ctx.fillStyle = '#7a3a1e';
      ctx.fillRect(xb, top, W - xb, band);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = '600 12px system-ui, sans-serif';
      if (W - xb > 40) ctx.fillText('Bark', xb + 8, top + band / 2 + 4);
    }
    if (xOf(0) > 40) {
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('Pith', xOf(0) - 6, top + band / 2 + 4);
      ctx.textAlign = 'left';
    }

    // Drought rings (very narrow) and fire scars, from the real records.
    for (let i = i0; i <= i1; i++) {
      const y = RINGS.years[i];
      const xm = xOf((RINGS.inner[i] + RINGS.outer[i]) / 2);
      if (RINGS.index[i] < 0.5) {
        ctx.fillStyle = '#ff9d5c';
        ctx.beginPath();
        ctx.moveTo(xm, bottom + 2);
        ctx.lineTo(xm - 5, bottom + 10);
        ctx.lineTo(xm + 5, bottom + 10);
        ctx.fill();
      }
      const f = fireIn(y);
      if (f) {
        const xr = xOf(RINGS.outer[i]);
        ctx.fillStyle = '#120704';
        ctx.fillRect(xr - 1.5, top, 3, band * (0.35 + Math.min(f.scarred, 8) * 0.06)); // scar lesion
        drawFlame(xr, top - 2);
      }
    }

    // Selection and hover.
    const box = (i, color, lw) => {
      if (i < 0 || i < i0 || i > i1) return;
      const x0 = xOf(RINGS.inner[i]), x1 = xOf(RINGS.outer[i]);
      const w = Math.max(x1 - x0, 3);
      const cx = (x0 + x1) / 2;
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.strokeRect(cx - w / 2, top - 1, w, band + 2);
    };
    box(hovered, 'rgba(255,255,255,0.6)', 1);
    box(selected, '#ffd27a', 2.5);

    // Year axis.
    const step = niceStep(pxPerYear);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(243,234,216,0.85)';
    ctx.strokeStyle = 'rgba(243,234,216,0.5)';
    ctx.lineWidth = 1;
    let lastLabelX = -1e9;
    for (let i = i0; i <= i1; i++) {
      const y = RINGS.years[i];
      if (((y % step) + step) % step !== 0) continue;
      const x = xOf(RINGS.inner[i]);
      ctx.beginPath();
      ctx.moveTo(x, top - 5);
      ctx.lineTo(x, top);
      ctx.stroke();
      if (x - lastLabelX > 60) {
        ctx.fillText(formatYear(y), x + 3, top - 14 + 9);
        lastLabelX = x;
      }
    }

    // History events below the strip.
    ctx.font = '11px system-ui, sans-serif';
    let lastEnd = -1e9;
    for (const [year, text] of events) {
      const i = ringOfYear(year);
      if (i < i0 || i > i1 || i < 0) continue;
      const x = xOf((RINGS.inner[i] + RINGS.outer[i]) / 2);
      ctx.fillStyle = '#9cc07a';
      ctx.fillRect(x - 1, bottom + 12, 2, 8);
      const label = `${formatYear(year)} · ${text.split(/[.,;]/)[0]}`;
      const tw = Math.min(ctx.measureText(label).width, 260);
      if (x > lastEnd + 8 && x + tw < W) {
        ctx.fillStyle = 'rgba(243,234,216,0.8)';
        ctx.fillText(label, x + 4, bottom + 26, 260);
        lastEnd = x + tw;
      }
    }
  }

  function drawFlame(x, y) {
    ctx.fillStyle = '#ff6a1a';
    ctx.beginPath();
    ctx.moveTo(x, y - 12);
    ctx.quadraticCurveTo(x + 6, y - 5, x + 3, y);
    ctx.lineTo(x - 3, y);
    ctx.quadraticCurveTo(x - 6, y - 5, x, y - 12);
    ctx.fill();
    ctx.fillStyle = '#ffd27a';
    ctx.beginPath();
    ctx.arc(x, y - 3, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  function select(i, { center = true, notify = true } = {}) {
    selected = clamp(i, 0, RINGS.n - 1);
    if (center) {
      const m = (RINGS.inner[selected] + RINGS.outer[selected]) / 2;
      const x = xOf(m);
      if (x < W * 0.1 || x > W * 0.9) centerOn(m);
    }
    draw();
    if (notify) onSelect?.(selected);
  }

  /** Zoom so roughly `years` rings around ring i fill the strip. */
  function zoomToRing(i, years = 120) {
    if (!W) {
      pendingZoom = [i, years];
      return;
    }
    const a = RINGS.inner[clamp(i - years / 2, 0, RINGS.n - 1)];
    const b = RINGS.outer[clamp(i + years / 2, 0, RINGS.n - 1)];
    pxPerM = clamp(W / Math.max(b - a, 1e-4), minPxPerM() * 0.98, maxPxPerM());
    centerOn((RINGS.inner[i] + RINGS.outer[i]) / 2);
  }

  // --- Interaction ---
  let drag = null;
  const pointers = new Map();
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e.offsetX);
    drag = { x: e.offsetX, start: viewStart, moved: false, pinch: pointers.size === 2 ? { d: 0, px: pxPerM } : null };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, e.offsetX);
    if (drag && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.abs(a - b);
      if (!drag.pinch.d) drag.pinch.d = d;
      else {
        pxPerM = clamp(drag.pinch.px * (d / drag.pinch.d), minPxPerM() * 0.98, maxPxPerM());
        clampView();
        draw();
      }
      drag.moved = true;
      return;
    }
    if (drag) {
      const dx = e.offsetX - drag.x;
      if (Math.abs(dx) > 3) drag.moved = true;
      viewStart = drag.start - dx / pxPerM;
      clampView();
      draw();
    } else {
      const i = ringAtX(e.offsetX);
      if (i !== hovered) {
        hovered = i;
        draw();
      }
    }
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (drag && !drag.moved && e.type === 'pointerup') {
      const i = ringAtX(e.offsetX);
      if (i >= 0) select(i, { center: false });
    }
    if (pointers.size === 0) drag = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => {
    if (!drag && hovered !== -1) {
      hovered = -1;
      draw();
    }
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        viewStart += e.deltaX / pxPerM;
        clampView();
        draw();
      } else zoomAt(Math.exp(-e.deltaY * 0.0025), e.offsetX);
    },
    { passive: false },
  );
  canvas.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      select((selected < 0 ? 0 : selected) + (e.key === 'ArrowRight' ? 1 : -1));
    } else if (e.key === '+' || e.key === '=') zoomAt(1.5, W / 2);
    else if (e.key === '-') zoomAt(1 / 1.5, W / 2);
  });
  new ResizeObserver(resize).observe(canvas);

  return {
    select,
    zoomToRing,
    zoomIn: () => zoomAt(1.6, W / 2),
    zoomOut: () => zoomAt(1 / 1.6, W / 2),
    fit,
    get selected() { return selected; },
    lastDataYear: RING_LAST_DATA_YEAR,
  };
}
