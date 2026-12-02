/**
 * Keeps the frame rate smooth by adjusting resolution, and (with ?stats)
 * shows fps, pixel ratio, draw calls and triangles in the tab title.
 */
export class PerformanceMonitor {
  #frameTime = 0;
  #frames = 0;
  #statsTime = 0;
  #statsFrames = 0;

  constructor(renderer, { onResize } = {}) {
    this.renderer = renderer;
    this.onResize = onResize;
    // Retina screens at full 2x would shade 4x the pixels: start lower and adapt.
    this.maxPixelRatio = Math.min(window.devicePixelRatio, 1.5);
    this.pixelRatio = Math.min(window.devicePixelRatio, 1.25);
    // ?px=1 pins the resolution (for benchmarking), turning adaptation off.
    const pinned = parseFloat(new URLSearchParams(location.search).get('px'));
    this.adaptive = !(pinned > 0);
    if (!this.adaptive) this.pixelRatio = pinned;
    renderer.setPixelRatio(this.pixelRatio);
    this.stats = location.search.includes('stats');
    if (this.stats) renderer.info.autoReset = false;
  }

  /** Call once per frame before rendering, with the raw frame time. */
  beginFrame(rawDt) {
    if (!this.adaptive || !(rawDt > 0) || rawDt > 0.5) return; // ignore tab switches / first frame
    this.#frameTime += rawDt;
    if (++this.#frames < 40) return;
    const avg = this.#frameTime / this.#frames;
    this.#frameTime = this.#frames = 0;
    let next = this.pixelRatio;
    if (avg > 1 / 40) next = Math.max(0.6, this.pixelRatio - 0.15);
    else if (avg < 1 / 55 && this.pixelRatio < this.maxPixelRatio) next = Math.min(this.maxPixelRatio, this.pixelRatio + 0.1);
    if (next !== this.pixelRatio) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
      this.onResize?.();
    }
  }

  /** Call once per frame after rendering. */
  endFrame(rawDt) {
    if (!this.stats) return;
    this.#statsFrames++;
    this.#statsTime += rawDt > 0 ? rawDt : 0;
    if (this.#statsFrames % 30 === 4) {
      const r = this.renderer.info.render;
      const fps = Math.round(30 / Math.max(this.#statsTime, 1e-3));
      document.title = `${fps} fps · px ${this.pixelRatio.toFixed(2)} · calls ${r.calls} · tris ${(r.triangles / 1e3).toFixed(0)}k`;
      this.#statsTime = 0;
    }
    this.renderer.info.reset();
  }
}
