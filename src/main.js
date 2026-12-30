// Composition root: builds the scene, wires the controllers together and runs
// the frame loop. Behaviour lives in the classes under app/ and ui/.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSequoia, REFERENCE_AGE } from './tree.js';
import { addSkyAndLights, addScaleObjects, SUN_DIR } from './environment.js';
import { addGround } from './ground.js';
import { FloorLayout } from './floorLayout.js';
import { ForestFloor } from './forestFloor.js';
import { addForest } from './firs.js';
import { foliageUniforms } from './foliage.js';
import { terrainHeight } from './terrain.js';
import { createPostFX } from './postfx.js';
import { HOTSPOTS } from './facts.js';
import { createSeasons } from './seasons.js';
import { createWildlife } from './wildlife.js';
import { squirrelBodyReady } from './squirrelBody.js';
import { createFire } from './fire.js';
import { createCookie } from './rings.js';
import { CameraDirector } from './app/CameraDirector.js';
import { ModeManager } from './app/ModeManager.js';
import { PerformanceMonitor } from './app/PerformanceMonitor.js';
import { AgeTimeline } from './ui/AgeTimeline.js';
import { SceneToggles } from './ui/SceneToggles.js';
import { TourPanel } from './ui/TourPanel.js';
import { FirePanel } from './ui/FirePanel.js';
import { RingsPanel } from './ui/RingsPanel.js';
import { LivingPanel } from './ui/LivingPanel.js';
import { MapPanel } from './ui/MapPanel.js';
import { SceneDescription } from './ui/SceneDescription.js';
import { $ } from './ui/dom.js';

const query = new URLSearchParams(location.search);
performance.mark('app-start');

// ---------- Renderer, scene, camera ----------
// No canvas MSAA: the post-processing chain renders offscreen and uses SMAA.
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// The shadow map is rendered once and redrawn only when something changes.
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
const markShadowsDirty = () => (renderer.shadowMap.needsUpdate = true);
// Khronos PBR Neutral keeps hues and saturation (cinnamon bark, green foliage) true.
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.8;
$('scene').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 8000);
camera.position.set(88, 30, 128);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 40, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.12; // close enough to see the beetle on a cone
controls.maxDistance = 1500;
controls.maxPolarAngle = Math.PI * 0.97; // allow looking steeply up the trunk

// ---------- World ----------
const lights = addSkyAndLights(scene, renderer);
const floorLayout = new FloorLayout();
const ground = addGround(scene, floorLayout);
const forestFloor = new ForestFloor(floorLayout);
scene.add(forestFloor.group);
addForest(scene, renderer);
const scaleObjects = addScaleObjects(scene);
const tree = createSequoia();
scene.add(tree.group);
const fire = createFire({ scene, renderer, camera, tree, ...lights });
const cookie = createCookie();
scene.add(cookie.mesh);

// A few more mature sequoias on the slopes: one low-detail build, cloned.
const grove = createSequoia({ detail: 'low' });
grove.setAge(REFERENCE_AGE);
for (const [x, z, s, r] of [[-125, -55, 0.85, 1.2], [-60, -150, 0.95, 2.6], [45, -175, 0.8, 4.1], [-175, 45, 0.9, 5.3], [150, -110, 0.75, 0.4]]) {
  const twin = grove.group.clone();
  twin.position.set(x, terrainHeight(x, z) - 1, z);
  twin.scale.setScalar(s);
  twin.rotation.y = r;
  scene.add(twin);
}

const fx = createPostFX(renderer, scene, camera, SUN_DIR);
const perf = new PerformanceMonitor(renderer, { onResize: () => fx.setSize(window.innerWidth, window.innerHeight) });
const seasons = createSeasons({ scene, renderer, camera, controls, ...lights, sunDir: SUN_DIR, raysScale: fx.raysScale, markShadowsDirty });
// ?simt=45 starts the animal clock later (handy for screenshots of a given moment).
let simTime = parseFloat(query.get('simt')) || 0;
await squirrelBodyReady; // loads while the rest of the scene is built
const wildlife = createWildlife({ scene, camera, beetleCone: scaleObjects.fallen.children[3], tree });
wildlife.update(0, simTime); // place animals before any "find" link frames them

// ---------- Controllers ----------
const director = new CameraDirector(camera, controls);
const age = new AgeTimeline({ tree, onChange: markShadowsDirty });
const toggles = new SceneToggles({ scaleObjects, tree, ground, forestFloor, director, onChange: markShadowsDirty });
const modes = new ModeManager({
  // Fire, rings and seasons all show the mature tree with the roots hidden.
  onBeforeEnter: (mode) => {
    if (!mode.resetsWorld) return;
    toggles.setRoots(false);
    age.reset();
  },
});
const tour = modes.register(new TourPanel({ tree, camera, director, age, toggles, modes }));
const firePanel = modes.register(new FirePanel({ fire, director, modes, toggles }));
const ringsPanel = modes.register(new RingsPanel({ cookie, renderer, camera, director, modes, onShadowsChange: markShadowsDirty }));
const livingPanel = modes.register(new LivingPanel({ seasons, wildlife, director, modes }));
const mapPanel = modes.register(new MapPanel({ modes }));
tour.setLinks([
  // Detours from a tour stop come back to that stop when closed.
  { id: 'info-fire', key: 'fire', open: (scenario) => modes.open('fire', { scenario }, { returnTo: true }) },
  { id: 'info-rings', key: 'rings', open: () => modes.open('rings', undefined, { returnTo: true }) },
  { id: 'info-living', key: 'living', open: () => modes.open('living', undefined, { returnTo: true }) },
  { id: 'info-map', key: 'map', open: () => modes.open('map', undefined, { returnTo: true }) },
]);
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => director.flyToView(b.dataset.view));

// Text alternative for the 3D view: names the current mode and announces changes.
const description = new SceneDescription(renderer.domElement, $('scene-live'));
const panels = { tour, fire: firePanel, rings: ringsPanel, living: livingPanel, map: mapPanel };
const describeScene = (announce) => {
  const active = panels[modes.active];
  description.set(active ? `${active.describe()} ${SceneDescription.OVERVIEW}` : SceneDescription.OVERVIEW, { announce });
};
modes.onChange(() => describeScene(true));
// A panel opened from a tour stop says where closing it will take you.
for (const b of document.querySelectorAll('[id$="-close"]')) b.dataset.label = b.getAttribute('aria-label');
modes.onChange((active) => {
  const btn = active && document.getElementById(`${active}-close`);
  if (!btn) return;
  const back = modes.returnsTo === 'tour';
  btn.textContent = back ? '← Back to tour' : '×';
  btn.classList.toggle('back', back);
  btn.setAttribute('aria-label', back ? 'Close and return to your tour stop' : btn.dataset.label);
});
setInterval(() => describeScene(false), 1500); // keep the label current without spamming announcements

// ---------- Share links ----------
// #stop=3, #age=300, #view=lookup|crown|overview, #fire=ground|mega[&t=0.4],
// #season=winter&time=21&animal=squirrel, #rings[=1580], #map[=giant-forest]
function applyHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const num = (k) => parseFloat(p.get(k));
  if (num('stop') >= 1 && num('stop') <= HOTSPOTS.length) modes.open('tour', { stop: num('stop') - 1 });
  if (num('age') >= 1) age.set(Math.min(Math.round(num('age')), REFERENCE_AGE));
  if (p.has('view')) director.flyToView(p.get('view'));
  if (p.has('season') || p.has('time') || p.has('animal')) {
    modes.open('living', { season: p.get('season'), hour: num('time'), animal: p.get('animal') });
  }
  if (p.has('rings')) modes.open('rings', { year: num('rings') });
  if (p.has('map')) modes.open('map', { grove: p.get('map') || undefined });
  if (p.get('fire') === 'ground' || p.get('fire') === 'mega') {
    const t = num('t');
    modes.open('fire', { scenario: p.get('fire'), t: Number.isFinite(t) ? t : 0, play: !Number.isFinite(t) });
  }
}
window.addEventListener('hashchange', applyHash);
applyHash();

// ---------- Frame loop ----------
const timer = new THREE.Timer();
timer.connect(document);
// Compile every shader (including ones for hidden features like the fire) in
// parallel before the first frame, using KHR_parallel_shader_compile where the
// browser supports it. Compiling one at a time on first draw took ~25 s on an
// integrated GPU; this also avoids freezes later when a feature first opens.
const loading = $('loading');
performance.mark('scene-built');
renderer.compileAsync(scene, camera).finally(() => {
  performance.mark('shaders-compiled');
  renderer.setAnimationLoop(frame);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    loading.classList.add('done');
    loading.setAttribute('aria-busy', 'false');
    setTimeout(() => loading.remove(), 600);
  }));
});

function frame(timestamp) {
  timer.update(timestamp);
  const rawDt = timer.getDelta();
  const dt = THREE.MathUtils.clamp(rawDt, 0, 0.05); // first-frame delta can be negative
  simTime += dt; // monotonic clock from the clamped delta
  perf.beginFrame(rawDt);

  if (modes.active === 'fire') firePanel.update(dt);
  if (modes.active === 'living') livingPanel.update(dt);
  seasons.update(simTime);
  wildlife.setDaylight(seasons.daylight);
  wildlife.update(dt, simTime);
  director.update(dt); // after the animals move, so a followed animal stays centred
  forestFloor.update(camera);
  fire.update(timer.getElapsed());
  foliageUniforms.uTime.value = timer.getElapsed();
  foliageUniforms.uSunDirView.value.copy(SUN_DIR).transformDirection(camera.matrixWorldInverse);

  if (toggles.cinematic) fx.render();
  else renderer.render(scene, camera);
  tour.updateMarkers();
  perf.endFrame(rawDt);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  fx.setSize(window.innerWidth, window.innerHeight);
});
