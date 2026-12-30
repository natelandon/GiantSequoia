// Public entry point for the wildlife models, one module per animal. Each is
// a THREE.Group built procedurally from reference photos (Wikimedia Commons;
// see README) that exposes its moving parts; `animate()` moves them. Where the
// animal goes is decided elsewhere (wildlife.js).
//
// Local axes for every animal: +z = forward (head), +y = back/up, +x = left.
export { Squirrel } from './squirrel.js';
export { Woodpecker } from './woodpecker.js';
export { Beetle } from './beetle.js';
export { Raven } from './raven.js';
