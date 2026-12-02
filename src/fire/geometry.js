import * as THREE from 'three';
import { fireUniforms as U } from '../fireUniforms.js';

// Shared geometry of the fire front. The fire spreads as a front moving out
// from an ignition point; every flame, smoke puff, char mark and burning
// thicket knows its distance from that point and reacts when the front
// reaches it.

/** Ignition point (x, z), up-slope of the tree. */
export const SOURCE = U.uSource.value;
/** Flames are simulated within this radius of the tree. */
export const AREA_R = 105;
/** Distance from the ignition point to the trunk. */
export const DIST_TO_TREE = SOURCE.length();

/** Distance (m) of a ground point from the ignition point. */
export const distToSource = (x, z) => Math.hypot(x - SOURCE.x, z - SOURCE.y);
