import * as THREE from 'three';
import { paintContext } from './util.js';

// Text labels for the height ruler.
export function makeLabelSprite(text, { size = 3, color = '#fff', bg = 'rgba(20,28,18,0.75)' } = {}) {
  const cv = document.createElement('canvas');
  const c = paintContext(cv);
  const font = 'bold 48px system-ui, sans-serif';
  c.font = font;
  const tw = c.measureText(text).width;
  cv.width = tw + 40;
  cv.height = 72;
  c.font = font;
  c.fillStyle = bg;
  c.beginPath();
  c.roundRect(0, 0, cv.width, cv.height, 16);
  c.fill();
  c.fillStyle = color;
  c.textBaseline = 'middle';
  c.fillText(text, 20, cv.height / 2 + 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, toneMapped: false, fog: false }));
  spr.scale.set((size * cv.width) / cv.height, size, 1);
  spr.renderOrder = 10;
  return spr;
}
