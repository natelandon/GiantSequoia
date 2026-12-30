import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mulberry32 } from './util.js';
import { makeLabelSprite } from './textures.js';
import { makeConeGeometry } from './tree.js';
import { contactShadow } from './scaleObjects.js';
import { Person } from './person.js';
import { SchoolBus } from './schoolBus.js';

// Afternoon sun, slightly behind and to the left of the default camera view,
// so the crown is partly backlit (foliage glows, god rays) and the trunk is
// side-lit (cinnamon bark against shadow), like the reference photos.
export const SUN_DIR = new THREE.Vector3(-0.62, 0.62, -0.25).normalize();

export function addSkyAndLights(scene, renderer) {
  // Physically based (Preetham) sky with built-in fBm clouds, MIT-licensed three.js addon.
  const sky = new Sky();
  sky.scale.setScalar(2500);
  const u = sky.material.uniforms;
  u.turbidity.value = 3.2;
  u.rayleigh.value = 1.4;
  u.mieCoefficient.value = 0.004;
  u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(SUN_DIR);
  u.cloudCoverage.value = 0.32;
  u.cloudDensity.value = 0.45;
  u.cloudScale.value = 0.00025;
  sky.userData.isSky = true;
  scene.add(sky);

  // Image-based lighting: prefilter the sky into an environment map so every
  // PBR material picks up realistic sky fill light and reflections.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(2500);
  Object.entries(u).forEach(([k, v]) => {
    if (envSky.material.uniforms[k]) envSky.material.uniforms[k].value = v.value?.clone ? v.value.clone() : v.value;
  });
  envSky.material.uniforms.showSunDisc.value = 0;
  envScene.add(envSky);
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  scene.environmentIntensity = 0.45;

  // Blue-grey forest haze, like the depth in grove photos.
  // Exponential haze: near forest stays clear, distant peaks fade into blue air.
  scene.fog = new THREE.FogExp2(0x9fb3c2, 0.00042);

  // Warm bounce from the red-brown forest floor.
  const hemi = new THREE.HemisphereLight(0xbfd4ee, 0x5a3a22, 0.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe7c4, 3.4);
  sun.position.copy(SUN_DIR).multiplyScalar(160).add(new THREE.Vector3(0, 30, 0));
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); // rendered once, not every frame (see main.js)
  const s = sun.shadow.camera;
  s.left = -55; s.right = 55; s.top = 70; s.bottom = -70; s.near = 20; s.far = 360;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 3;
  sun.target.position.set(0, 30, 0);
  scene.add(sun, sun.target);
  return { sky, sun, hemi };
}

function makeRuler() {
  const g = new THREE.Group();
  const poleMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 90, 6), poleMat);
  pole.position.y = 45;
  g.add(pole);
  for (let y = 10; y <= 90; y += 10) {
    const tick = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 0.12), poleMat);
    tick.position.set(0.6, y, 0);
    g.add(tick);
    const label = makeLabelSprite(`${y} m · ${Math.round(y * 3.281)} ft`, { size: 1.5 });
    label.position.set(4.2, y, 0);
    g.add(label);
  }
  return g;
}

export function addScaleObjects(scene) {
  const person = new Person();
  person.add(contactShadow(0.9, 0.7));
  person.position.set(2.2, 0, 8.6);
  person.rotation.y = 0.3;
  scene.add(person);

  // A handful of fallen cones at the person's feet, at true size.
  const rng = mulberry32(5);
  const coneMat = new THREE.MeshStandardMaterial({ color: 0x74502f, roughness: 0.9, vertexColors: true });
  const coneGeo = makeConeGeometry('high'); // the ones by the person are seen up close
  const fallen = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const c = new THREE.Mesh(coneGeo, i < 3 ? new THREE.MeshStandardMaterial({ color: 0x6b7733, roughness: 0.75, vertexColors: true }) : coneMat);
    c.position.set(1.0 + (rng() - 0.5) * 1.2, 0.022, 9.0 + (rng() - 0.5) * 1.0);
    c.rotation.set(Math.PI / 2, rng() * 6, 0);
    c.castShadow = true;
    fallen.add(c);
  }
  scene.add(fallen);

  const bus = new SchoolBus();
  bus.add(contactShadow(13.5, 3.4));
  bus.position.set(-13, 0, 11);
  bus.rotation.y = 0.35;
  scene.add(bus);

  const ruler = makeRuler();
  ruler.position.set(15, 0, 4);
  scene.add(ruler);

  return { person, bus, ruler, fallen };
}
