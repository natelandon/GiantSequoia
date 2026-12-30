import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mulberry32 } from './util.js';
import { makeLabelSprite } from './textures.js';
import { makeConeGeometry } from './tree.js';
import { Person, contactShadow } from './scaleObjects.js';
import { SchoolBus } from './schoolBus.js';
import { terrainHeight, buildTerrainGeometry, TERRAIN_COLOR_GLSL } from './terrain.js';
import { makeFoliageMaterial, makeFoliageMesh, makeFoliageTextures } from './foliage.js';
import { fireUniforms } from './fireUniforms.js';
import { seasonUniforms } from './seasonUniforms.js';
import { NOISE2 } from './glsl.js';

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

// Forest floor: CC0 "Forest Ground 04" scan (Poly Haven), tinted toward the
// red-brown sequoia needle duff, with large-scale variation to hide tiling.
export function addGround(scene) {
  const loader = new THREE.TextureLoader();
  const base = import.meta.env.BASE_URL;
  const tex = (n, srgb) => {
    const t = loader.load(`${base}textures/ground_${n}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(380, 380);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const mat = new THREE.MeshStandardMaterial({
    map: tex('diff', true),
    normalMap: tex('nor_gl'),
    roughnessMap: tex('rough'),
    aoMap: tex('ao'),
    color: new THREE.Color(0.82, 0.76, 0.7),
    transparent: true,
    opacity: 1,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fireUniforms, seasonUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;\nvarying float vHeight;\nvarying float vUpness;')
      // Terrain is built in world x/z: vGround = (x, -z) keeps the old plane convention.
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = vec2(position.x, -position.z);\nvHeight = position.y;\nvUpness = normal.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;\nvarying float vHeight;\nvarying float vUpness;\nuniform float uFireOn, uFront, uBand, uAshAge, uFuel, uSnow, uWet;\nuniform vec3 uGroundTint, uFoliageTint;\nuniform vec2 uSource;\n' + NOISE2)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float m = noise2(vGround * 0.05) * 0.6 + noise2(vGround * 0.17) * 0.4;
          diffuseColor.rgb *= mix(vec3(0.75, 0.68, 0.62), vec3(1.15, 0.92, 0.78), m);
          // Thick reddish duff piles up near the big tree.
          float near = smoothstep(30.0, 6.0, length(vGround));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.15, 0.85, 0.7), near * 0.5);
          diffuseColor.rgb *= uGroundTint * (1.0 - 0.3 * uWet);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.5, uWet);
        ${TERRAIN_COLOR_GLSL}
        if (uSnow > 0.001) {
          vec2 sp = vec2(vGround.x, -vGround.y);
          float drift = noise2(sp * 0.06) * 0.55 + noise2(sp * 0.5) * 0.3 + noise2(sp * 3.0) * 0.15;
          float cover = smoothstep(1.0 - uSnow, 1.12 - uSnow, drift + uSnow * 0.25);
          // "Tree well": less snow right around the giant's trunk.
          cover *= mix(0.15, 1.0, smoothstep(6.0, 13.0, length(sp)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.88, 0.92) * (0.92 + 0.08 * drift), cover);
          roughnessFactor = mix(roughnessFactor, 0.85, cover);
        }
        if (uFireOn > 0.5) {
          vec2 wp = vec2(vGround.x, -vGround.y);      // ground plane local -> world xz
          float since = uFront - distance(wp, uSource); // metres since the front passed
          float area = smoothstep(112.0, 96.0, length(wp)); // fire is simulated near the tree
          float burnt = smoothstep(0.0, 3.0, since) * area;
          float n = noise2(wp * 0.35) * 0.6 + noise2(wp * 1.7) * 0.4;
          // Thick unburned litter (decades of fuel) before a megafire.
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.7, 0.55, 0.4), uFuel * (1.0 - burnt) * area);
          vec3 charC = vec3(0.022, 0.02, 0.019) * (0.6 + 0.8 * n);
          vec3 ashC = vec3(0.16, 0.13, 0.1) * (0.55 + 0.7 * n); // warm grey-brown ash, char showing through
          float weather = clamp(uAshAge * 0.8 + smoothstep(0.0, 70.0, since) * 0.25, 0.0, 0.85) * smoothstep(0.25, 0.6, n + 0.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(charC, ashC, weather), burnt);
          // Glowing embers just behind the front.
          float ember = burnt * (1.0 - smoothstep(0.0, uBand * 0.8, since)) * smoothstep(0.6, 0.85, n);
          totalEmissiveRadiance += vec3(1.0, 0.3, 0.05) * ember * 1.6;
          // Ash and char are matte: no sky sheen.
          roughnessFactor = mix(roughnessFactor, 1.0, burnt);
        }`,
      );
  };
  // Sierra Nevada terrain: flat around the tree, hills, then granite peaks.
  const ground = new THREE.Mesh(buildTerrainGeometry(), mat);
  ground.receiveShadow = true;
  scene.add(ground);
  return ground;
}

// ---------------------------------------------------------------------------
// Background white firs as impostors.
//
// A detailed fir (trunk + hundreds of foliage clumps) is rendered once at
// start-up into a texture, three times with different shapes. Every fir in
// the forest is then a single camera-facing quad showing one of those
// pictures: ~300 triangles for the whole forest, one layer of pixels per tree,
// instead of thousands of overlapping alpha-tested cards.
// ---------------------------------------------------------------------------
const FIR_MODEL_H = 40; // modelled height in metres; instances scale from this
const IMPOSTOR_W = 26; // world-space width / height captured in the texture
const IMPOSTOR_H = 52;

function buildFirModel(rng, slender) {
  const g = new THREE.Group();
  const h = FIR_MODEL_H;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.4, 1, 1, 10).translate(0, 0.5, 0).scale(h * 0.016, h * 0.97, h * 0.016),
    new THREE.MeshStandardMaterial({ color: 0x4f4038, roughness: 1 }),
  );
  g.add(trunk);
  const textures = makeFoliageTextures('fir', 17);
  const mat = makeFoliageMaterial(textures, { translucency: 0, sway: 0, detail: false });
  const items = [];
  for (let y = h * 0.22; y < h; y += 1.9 + rng() * 0.8) {
    const k = (h - y) / (h * 0.7);
    const r = 0.6 + k * h * slender;
    const n = 3 + Math.floor(k * 5);
    for (let j = 0; j < n; j++) {
      const ang = rng() * Math.PI * 2;
      const rr = r * (0.35 + rng() * 0.65);
      items.push({ p: new THREE.Vector3(Math.cos(ang) * rr, y, Math.sin(ang) * rr), s: 2.6 + k * 3.0, sy: 0.55, tint: (rr / r) * 0.45 + 0.6 });
    }
  }
  g.add(makeFoliageMesh(items, { textures, material: mat, rng, cards: 16, hue: [0.38, 0.48], light: [0.75, 1.0], sat: 0.25, shadows: false }));
  return g;
}

function renderImpostor(renderer, model) {
  const rt = new THREE.WebGLRenderTarget(512, 1024, { type: THREE.HalfFloatType, samples: 4 });
  rt.texture.generateMipmaps = true;
  rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
  const scene = new THREE.Scene();
  scene.add(model);
  // Soft, mostly-from-above light so the baked picture reads well from any side.
  scene.add(new THREE.HemisphereLight(0xc8dcf4, 0x4a3a28, 2.6));
  const key = new THREE.DirectionalLight(0xffe7c4, 3.2);
  key.position.set(0.4, 1, 0.8);
  scene.add(key);
  const cam = new THREE.OrthographicCamera(-IMPOSTOR_W / 2, IMPOSTOR_W / 2, IMPOSTOR_H - 0.5, -0.5, -100, 100);
  cam.position.set(0, 0, 50);
  const prevTarget = renderer.getRenderTarget();
  const prevColor = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  // Clear to transparent *green* so mipmapped edges don't get dark halos.
  renderer.setClearColor(0x1f3329, 0);
  renderer.setRenderTarget(rt);
  renderer.clear();
  renderer.render(scene, cam);
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevColor, prevAlpha);
  model.traverse((o) => o.geometry?.dispose());
  return rt.texture;
}

function makeBillboardMaterial(map, burnable = false) {
  const mat = new THREE.MeshBasicMaterial({ map, alphaTest: 0.4 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uSnow: seasonUniforms.uSnow, uFoliageTint: seasonUniforms.uFoliageTint });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSnow;\nuniform vec3 uFoliageTint;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        diffuseColor.rgb *= uFoliageTint;
        // Snow on the sunlit tops of branches (the bright parts of the picture).
        float lit = smoothstep(0.04, 0.16, dot(diffuseColor.rgb, vec3(0.33)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.83, 0.88), uSnow * (0.25 + 0.5 * lit));`,
      );
    if (burnable) {
      // Ladder fuels: blacken as the front reaches them, then burn away.
      Object.assign(shader.uniforms, { uFront: fireUniforms.uFront, uSource: fireUniforms.uSource });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uFront;\nuniform vec2 uSource;\nvarying float vBurn;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vBurn;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), smoothstep(0.05, 0.5, vBurn));
          // Foliage burns away, leaving a thin charred snag (centre strip of the picture).
          bool snag = abs(vMapUv.x - 0.5) < 0.018 && vMapUv.y < 0.5;
          if (vBurn > 0.6 + (1.0 - vMapUv.y) * 0.3 && !snag) discard;`,
        );
    }
    // Cylindrical billboard: rotate each instance's quad about its vertical
    // axis to face the camera, keeping the tree upright.
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `vec3 iPos = instanceMatrix[3].xyz;
      float sx = length(instanceMatrix[0].xyz);
      float sy = length(instanceMatrix[1].xyz);
      vec3 toCam = cameraPosition - iPos;
      toCam.y = 0.0;
      toCam = normalize(toCam);
      vec3 right = vec3(toCam.z, 0.0, -toCam.x);
      vec3 wp = iPos + right * transformed.x * sx + vec3(0.0, transformed.y * sy, 0.0);
      vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      ${burnable ? 'vBurn = clamp((uFront - distance(iPos.xz, uSource)) / 14.0, 0.0, 1.0);' : ''}`,
    );
  };
  mat.customProgramCacheKey = () => `fir-billboard-${burnable}`;
  return mat;
}

let firImpostors = null;

/**
 * Extra fir billboards (e.g. young "ladder fuel" thickets for the fire
 * simulation), reusing the impostor textures baked by addForest().
 * trees: [{ x, z, h }]
 */
export function makeFirBillboards(trees, { burnable = false } = {}) {
  const quad = new THREE.PlaneGeometry(IMPOSTOR_W, IMPOSTOR_H).translate(0, IMPOSTOR_H / 2 - 0.5, 0);
  const mesh = new THREE.InstancedMesh(quad, makeBillboardMaterial(firImpostors[0], burnable), trees.length);
  const m = new THREE.Matrix4(), col = new THREE.Color();
  trees.forEach((t, i) => {
    const s = t.h / FIR_MODEL_H;
    mesh.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, 0, t.z), new THREE.Quaternion(), new THREE.Vector3(s, s, s)));
    mesh.setColorAt(i, col.setRGB(1.05, 1.08, 1.0)); // young growth, a little brighter
  });
  mesh.frustumCulled = false;
  return mesh;
}

export function addForest(scene, renderer) {
  const rng = mulberry32(99);
  const trees = [];
  let tries = 0;
  // Impostors are one quad each, so the forest can continue up the hillsides
  // (to ~1.3 km) at almost no cost.
  while (trees.length < 900 && tries++ < 20000) {
    const a = rng() * Math.PI * 2;
    const d = 55 + Math.pow(rng(), 1.15) * 1250;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    // Keep the view from the default camera mostly open.
    if (z > 10 && Math.abs(x - z * 0.68) < 70 && d < 260) continue;
    if (terrainHeight(x, z) > 520) continue; // treeline
    trees.push({ x, z, h: 30 + rng() * 25, v: Math.floor(rng() * 3) });
  }
  // Quad spanning the captured area, with its base at the tree's foot.
  const quad = new THREE.PlaneGeometry(IMPOSTOR_W, IMPOSTOR_H).translate(0, IMPOSTOR_H / 2 - 0.5, 0);
  const variants = [0.14, 0.16, 0.18].map((slender, i) => renderImpostor(renderer, buildFirModel(mulberry32(31 + i), slender)));
  firImpostors = variants;
  const m = new THREE.Matrix4(), col = new THREE.Color();
  variants.forEach((map, v) => {
    const list = trees.filter((t) => t.v === v);
    const mesh = new THREE.InstancedMesh(quad, makeBillboardMaterial(map), list.length);
    list.forEach((t, i) => {
      const s = t.h / FIR_MODEL_H;
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, terrainHeight(t.x, t.z) - 0.5, t.z), new THREE.Quaternion(), new THREE.Vector3(s, s, s)));
      const l = 0.85 + rng() * 0.3;
      mesh.setColorAt(i, col.setRGB(l, l * (0.97 + rng() * 0.06), l));
    });
    mesh.frustumCulled = false; // vertices are moved in the shader
    scene.add(mesh);
  });
  return trees.length;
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
  const coneMat = new THREE.MeshStandardMaterial({ color: 0x6d5531, roughness: 0.9 });
  const coneGeo = makeConeGeometry('high'); // the ones by the person are seen up close
  const fallen = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const c = new THREE.Mesh(coneGeo, i < 3 ? new THREE.MeshStandardMaterial({ color: 0x5f6b2f, roughness: 0.8 }) : coneMat);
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
