# Giant Sequoia: An Interactive Field Guide

A three.js teaching model of a giant sequoia (*Sequoiadendron giganteum*), based on the General Sherman Tree.

**Live site:** [giant-sequoia.vercel.app](https://giant-sequoia.vercel.app)

## Screenshots

[![The full tree at real scale beside a person, a school bus and a height ruler, with numbered tour markers](docs/screenshots/overview.jpg)](https://giant-sequoia.vercel.app)

*The tree at real scale (84 m), with size comparisons, numbered tour stops and the age slider.*

<table>
  <tr>
    <td width="50%"><a href="docs/screenshots/groundfire.jpg"><img src="docs/screenshots/groundfire.jpg" alt="A low ground fire creeping around the base of the tree while the crown stays green"></a><br><sub><b>Natural ground fire:</b> low flames char the trunk base and never reach the crown</sub></td>
    <td width="50%"><a href="docs/screenshots/megafire.jpg"><img src="docs/screenshots/megafire.jpg" alt="A megafire with tall flames and smoke reaching the scorched crown, next to a comparison table"></a><br><sub><b>Modern megafire:</b> ladder fuels carry the flames into the crown</sub></td>
  </tr>
  <tr>
    <td><a href="docs/screenshots/winter-night.jpg"><img src="docs/screenshots/winter-night.jpg" alt="The grove at 9 pm in winter, with snow on the ground and trees, stars, and the wildlife panel"></a><br><sub><b>Seasons and wildlife:</b> a winter night, with the animals that live in the grove</sub></td>
    <td><a href="docs/screenshots/map.jpg"><img src="docs/screenshots/map.jpg" alt="Map of the southern sequoia groves with the KNP Complex, Castle and Windy fire perimeters and a star at Giant Forest"></a><br><sub><b>Grove map:</b> all 81 groves and the 2020–21 fire perimeters</sub></td>
  </tr>
  <tr>
    <td><a href="docs/screenshots/rings.jpg"><img src="docs/screenshots/rings.jpg" alt="Increment-core strip of tree rings with 1580 selected as a very narrow drought ring"></a><br><sub><b>Tree rings:</b> real NOAA data, here the 1580 drought ring</sub></td>
    <td><a href="docs/screenshots/tour.jpg"><img src="docs/screenshots/tour.jpg" alt="Guided tour stop 2, Armor Made of Bark, explaining bark thickness and fire resistance"></a><br><sub><b>Guided tour:</b> 10 stops, from bark and fire to roots and age</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screenshots/woodpecker.jpg"><img src="docs/screenshots/woodpecker.jpg" alt="A white-headed woodpecker flying past the trunk with its wings open, showing the white wing patches"></a><br><sub><b>White-headed woodpecker:</b> flying back down after a climb up the trunk</sub></td>
    <td width="50%"><a href="docs/screenshots/squirrel.jpg"><img src="docs/screenshots/squirrel.jpg" alt="A Douglas squirrel climbing the bark, seen from the side"></a><br><sub><b>Douglas squirrel:</b> climbing the trunk to cut cones</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screenshots/ravens.jpg"><img src="docs/screenshots/ravens.jpg" alt="Two ravens seen from below against a blue sky"></a><br><sub><b>Ravens:</b> a pair flying together above the crown</sub></td>
    <td width="50%"><a href="docs/screenshots/roots.jpg"><img src="docs/screenshots/roots.jpg" alt="The ground turned see-through to show wide, shallow roots spreading past a school bus"></a><br><sub><b>Root view:</b> the shallow, wide root system under the ground</sub></td>
  </tr>
</table>

## Run it

```sh
npm install
npm run dev      # local dev server
npm run build    # static site in dist/ (host anywhere)
```

## What's in it

- **A procedural tree at real scale (metres).** The trunk profile follows General Sherman's measurements, and the model includes buttress flare, fluting, a fire scar, drooping limbs, and true-size cones.
- **10 guided tour stops**: size, bark, fire, cones and seeds, crown, treetop, roots, habitat, threats, and age. Click the numbered markers or use "Start the guided tour". You can also use the ← / → keys.
- **Size comparisons**: a 1.8 m person, a 12 m school bus, and a height ruler in metres and feet.
- **Root view**: the ground turns see-through to show the shallow, wide root system.
- **Timeline slider**: grow the tree from a seedling to 2,200 years old. Young trees are cone-shaped and become round-crowned giants after about 400 years. Each year on the timeline is paired with a world-history event.

## Fire ecology comparison

Click "Compare two kinds of fire" in the toolbar, or "Watch it happen" on the *Built for Fire* and *Fire, Drought & the Future* tour stops. It plays two scenarios on one shared timeline:

- **Natural ground fire.** Low flames creep across an open grove. They char the base of the trunk while the crown stays untouched. Heat opens the cones, seeds rain down (shown enlarged), and seedlings sprout in the ash.
- **Modern megafire.** A century of fuel builds up: deep litter and thickets of young firs. Tall flames climb these "ladder fuels" into the crown, the crown is scorched and burned away, the trunk chars high up, and few seedlings follow.

Choosing a scenario plays it from the start (storm, lightning strike, spread). A comparison table stays visible.

Everything is driven by one value, the scenario's progress, so the timeline can be scrubbed. `src/fireUniforms.js` holds the shared state that the ground, bark and foliage shaders read. `src/fire.js` holds the flames, smoke, seeds, embers, seedlings, ladder fuels, fire light and smoky atmosphere. The narrative text lives in `src/facts.js` (`FIRE_SCENARIOS`, `FIRE_COMPARE`).

Share links: `#fire=ground` or `#fire=mega` play from the start. Add `&t=0.45` to open paused at that point in the timeline (0–1).

## Seasons & wildlife

Click "Seasons & wildlife" in the toolbar, or the button on the *Where Sequoias Grow* tour stop.

- **Four seasons.** Winter: snow on the ground, crowns and limbs, a snow-free "tree well" by the trunk, falling snow, and frosted firs. Spring: wet meltwater ground, leftover snow patches, fresh foliage and drifting pollen. Autumn: warmer tones and drifting shed foliage. Summer: the standard look. Each season has a short explanation tied to sequoia ecology (snowpack as the trees' water supply, summer drought, squirrel caching).
- **Day/night.** The sun follows the real solar path for Giant Forest's latitude (36.5° N) on a solstice or equinox day, so it sits low in winter and high in summer. Scrub the time slider or play a day (one day per minute). At night you see stars and moonlight, the shadows switch to the moon, and the animals rest.
- **Wildlife** (all animated; "Find" flies to and follows each one):
  - *Douglas squirrel.* Forages on the ground, climbs the trunk to a limb, runs out along the branch to cut cones at its tip (they drop to the forest floor), then runs down the trunk head-first.
  - *White-headed woodpecker.* Hitches up the trunk a few quick hops at a time, then stops to hammer the bark with its whole body, propped on its tail. From the top it flies back down in bounds, a few wingbeats and then a glide with its wings shut.
  - *Longhorn cone beetle* (shown 2.5× life size). Crawls on a fallen cone; its larvae open cones and release seeds without fire.
  - *Ravens.* Circle the crown, flapping and soaring by turns. Two fly as a pair, and now and then a bird rolls onto its back and drops.

The animals climb along `trunkSurface()` in `src/tree.js`, the same function that builds the trunk mesh, so they stay on the bark. The squirrel's route is also measured against the trunk and limb meshes once at start-up, so its paws rest on the visible surface and it goes around the base of the limb it is heading for. Shared shader state lives in `src/seasonUniforms.js`; the sun path, sky and particles in `src/seasons.js`; the animals in `src/wildlife.js`. Closing the panel returns to the standard summer afternoon used by the tour, fire and rings views.

Share links: `#season=winter&time=21` sets the season and hour (0–24), and `#animal=squirrel|woodpecker|beetle|raven` finds an animal.

## Grove map

Click "Map of the groves" in the toolbar, or the button on the *Where Sequoias Grow* tour stop. It's an illustrated SVG map of all 81 giant sequoia groves along the Sierra Nevada. It shows:
- the final perimeters of the 2020–21 fires (Castle and Shotgun 2020, KNP Complex and Windy 2021), all recorded by CAL FIRE as caused by lightning;
- the Yosemite, Sequoia and Kings Canyon park boundaries;
- a star at Giant Forest, the grove of the General Sherman Tree this model is based on.

You can zoom with **Southern groves** or **Whole range**, turn the fire layer on and off, and click a grove (or Tab to it and press Enter, or pick one from the list) to see its location, elevation, notes, and any fire perimeter it falls inside. A dot marks a grove's reference point, not its full extent; 38 of the 81 points fall inside a 2020–21 perimeter.

Data and credits are in `data/map/README.md`. To regenerate `src/data/groveMap.js`, run `python3 scripts/build-map-data.py`. Share links: `#map` or `#map=mariposa-grove`.

## Tree-ring explorer (real data)

Click "Read 2,200 years of rings" in the toolbar, or "Read the real tree rings" on the *Living History* tour stop. It has two views:
- **A 3D "tree cookie":** a cross-section the size of this trunk, with the rings drawn from the data. Click a ring on it.
- **An increment-core strip:** rings from pith (175 BCE) to bark (2025), each at its real relative width. Drag to pan, scroll or pinch to zoom, click or use the arrow keys to select. It marks very narrow (drought) rings, fire scars and history events.

The panel explains each ring: year, the tree's age, the growth index in plain language, whether a fire was recorded, and what was happening in the world. "Jump to" lists notable years found from the data, such as the narrowest ring (1580), the widest (1885), the biggest fire year and the last fire before suppression.

**Data** (NOAA NCEI, cited in full in `data/noaa/README.md`):
- Ring widths: *Sierra Regional Giant Sequoia Composite*, ITRDB CA726 (Touchan, Hughes, Meko, Brown, Woodhouse, Baisan). A standardised index from 23 groves, 1373 BCE–2012 CE, used in Touchan et al. 2021 to reconstruct Sierra snowpack.
- Fire years: Swetnam's Moro Rock fire-scar record, Giant Forest (IMPD USMR1002), 1261–1991. See Swetnam et al. 2009, *Fire Ecology* 5(3).
- To regenerate `src/data/rings.js`, run `python3 scripts/build-ring-data.py`.

The index is a regional average, so scaling it to one trunk is illustrative: "a tree like this one". The NOAA file for the Giant Forest chronology alone (CA714) has misaligned columns, so the regional composite is used instead. Years use astronomical numbering internally (0 = 1 BCE), and are displayed as BCE/CE.

## Rendering

- **Bark**: a CC0 *Metasequoia* (dawn redwood) bark scan, with colour, normal, roughness and AO maps. A shader regrades it to giant sequoia's cinnamon-orange and adds grey weathered patches on the ridges.
- **Foliage**: alpha-tested cards using a generated texture of drooping, scale-leaved sprays. A shader adds light shining through backlit leaves and wind sway, and the leaves cast leaf-shaped shadows.
- **Forest floor**: a painted litter of sequoia needles, sprigs and twigs over a CC0 bare-soil scan, with bark-chip relief. Granite boulders, fallen logs, dead branches, cones, grass, whitethorn and manzanita are built in code. One seeded layout places them all and keeps the tour objects clear. They collect snow in winter and char or burn away in the fire scenarios.
- **Forest slopes**: thousands of firs cover the valley and hills. Beyond them a shader draws the canopy as tree crowns.
- **Trunk**: buttresses, burls, fluting and a fire scar, all built in the geometry.
- **Sky and light**: three.js `Sky` (Preetham atmospheric scattering with fBm clouds). The sky also lights the scene through a prefiltered environment map, combined with a shadow-casting sun.
- **Post-processing** (toggle "Cinematic lighting"): N8AO ambient occlusion and screen-space god rays. Tone mapping is Khronos PBR Neutral.
- Add `?lowfx` to the URL to start with post-processing off on slower machines.

## Performance

Measured on a 2019 MacBook Pro (Intel UHD 630 integrated GPU) in Chrome: 60 fps in every view, including the megafire. Startup goes from page load to first frame in about 7–10 s, most of it compiling shaders behind a loading screen.

About 1.6 M triangles and ~170 draw calls per frame in the overview. Things that keep it fast:
- The thousands of background firs are impostors. A detailed fir is rendered once at start-up (3 shape variants) into two textures, its colour and the direction each part faces, and each fir is then one camera-facing quad that is still lit by the sun, moon and snow.
- Foliage clumps are instanced, with 30 cards per clump on the main tree, and 14 on background sequoias. Background trees use a low-detail build with no shadows or normal maps.
- Small plants, twigs and cones on the forest floor shrink away with distance, and whole groups are skipped once they're too far to see.
- The ground reads its random patterns from one small noise texture, and bark detail finer than a pixel is skipped.
- The shadow map is static: it's rendered once and only redrawn when the age slider or a toggle changes something.
- God rays come from the already-rendered frame, with no extra scene render. Ambient occlusion runs at half resolution with 8 samples.
- Resolution adapts automatically: the pixel ratio drops when the frame rate falls below ~40 fps and rises again when there's headroom.
- Add `?stats` to the URL to show fps, pixel ratio, draw calls and triangles in the tab title. Add `&px=1` to pin the resolution for benchmarking.
- All shaders are compiled in parallel before the first frame (`renderer.compileAsync`, behind a loading screen), so opening a feature never stalls. Materials whose settings are uniforms share one shader program; nothing uses `MeshPhysicalMaterial`, and the scene has only one point light (the fire's), because every point light is compiled into every lit shader.
- The bark and soil textures are 1024 px JPEGs (1.9 MB downloaded). The rest are painted in code at start-up.

## Accessibility

- All controls are native buttons, checkboxes and sliders, so they work with the keyboard. The tour also supports ← / → and Escape closes any panel.
- The 3D canvas is exposed as an image whose description names what it shows and the current mode. Mode changes are announced politely to screen readers.
- Animal photos have alt text. Camera following is replaced by a fixed shot when "reduce motion" is set.

## Fact sources

The educational text was checked in December 2026 against:
- **NPS Sequoia & Kings Canyon:** General Sherman Tree, giant sequoias and fire, KNP Complex Fire and 2020–21 sequoia mortality pages (nps.gov/seki).
- **USFS:** *Silvics of North America* (giant sequoia) and the Fire Effects Information System species review.
- **Hartesveldt et al. 1975**, *The Giant Sequoia of the Sierra Nevada* (NPS).
- **Swetnam et al. 2009**, *Fire Ecology* 5(3).
- **CAL FIRE / InciWeb:** fire causes and acreage.
- **IUCN Red List:** Endangered, assessed 2013.

Where sources disagree (bark thickness, number of groves, tallest tree), the text uses ranges or the more cautious figure. The General Sherman naming story is marked as park tradition.

## Credits and licences

- Animal photos in the Seasons & wildlife panel (`public/images/`), all from Wikimedia Commons: Douglas squirrel by Toffel (public domain); white-headed woodpecker by Adam Jackson (CC0); *Phymatodes nitidus* by Junkyardsparkle (CC0); common raven by Mykola Swarnyk ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)). Each credit is also shown under its photo.
- Terrain (`src/terrain.js`) is procedural: a flat grove floor, forested hills and a granite crest with snowfields, standing in for the Sierra Nevada's western slope.
- Animals (`src/squirrel.js`, `src/woodpecker.js`, `src/beetle.js`, `src/raven.js`) are procedural models shaped from Wikimedia Commons reference photos (Douglas squirrel, white-headed woodpecker, *Phymatodes* beetle, common raven). The photos were used as reference only and aren't shipped. The squirrel's body and legs are sculpted, painted and rigged in Blender by `scripts/build-squirrel.py`; its movement is timed from National Park Service footage of Douglas squirrels at Mount Rainier. The woodpecker's rocking, blows and hops are timed from videos of wild white-headed woodpeckers. The ravens' wingbeats, rolls and paired flight follow videos of wild ravens.

- Textures: [Poly Haven](https://polyhaven.com) *Metasequoia Bark* and *Forest Ground 04* (colour map only), CC0.
- [N8AO](https://github.com/N8python/n8ao) ambient occlusion, ISC.
- God rays follow the technique in *GPU Gems 3*, ch. 13 (Volumetric Light Scattering as a Post-Process). [Shadertoy](https://www.shadertoy.com) radial-blur and god-ray shaders were used as references only. No Shadertoy code is included: most Shadertoy shaders are CC BY-NC-SA, which would restrict how this project can be shared.
- The model was checked against General Sherman Tree photos on Wikimedia Commons (reference only, not shipped).

## Share links

- `#stop=3` opens tour stop 3 (Built for Fire).
- `#age=500` sets the tree's age.
- `?instant` skips camera animations.

## Editing content

All text lives in `src/facts.js`: tour stops (`HOTSPOTS`) and the timeline (`HISTORY`). Figures come from the NPS, USGS and IUCN. The growth curves in `src/tree.js` (`heightAtAge`, `widthFactorAtAge`) are approximations for illustration.

## Files

| File | Purpose |
| --- | --- |
| `src/tree.js` | trunk, branches, foliage, cones, juvenile crown, roots, age scaling |
| `src/textures.js` | ruler label sprites |
| `src/foliage.js` | spray texture, foliage cards, translucency and wind shader |
| `src/postfx.js` | N8AO ambient occlusion, god rays, SMAA |
| `public/textures/` | CC0 bark and ground texture maps |
| `src/terrain.js` | Sierra Nevada terrain height and colour |
| `src/scaleObjects.js` | shared base class and helpers for the size references |
| `src/person.js` | `Person` scale reference: a hiker with hat, jacket and backpack |
| `src/schoolBus.js` | `SchoolBus` scale reference |
| `src/environment.js` | sky, environment lighting, person, bus, ruler |
| `src/ground.js`, `src/litterTexture.js` | the ground's shader and its painted needle litter |
| `src/floorLayout.js` | where every log, boulder, shrub and patch of grass goes |
| `src/forestFloor.js` | `ForestFloor`: the boulders, logs, branches, cones, grass and shrubs |
| `src/firs.js` | the fir model, the forest of fir billboards and the saplings |
| `src/main.js` | composition root: builds the scene, wires the controllers, runs the frame loop |
| `src/app/CameraDirector.js` | camera flights, named views, following animals |
| `src/app/ModeManager.js` | one exploration mode open at a time; Escape closes it |
| `src/app/PerformanceMonitor.js` | adaptive resolution and the `?stats` readout |
| `src/ui/*.js` | one class per panel (`TourPanel`, `FirePanel`, `RingsPanel`, `LivingPanel`), plus `AgeTimeline`, `SceneToggles` and `SceneDescription` |
| `src/glsl.js` | shared shader noise functions |
| `src/ui/MapPanel.js`, `src/data/groveMap.js` | the grove map and its generated data |
| `src/tree/` | `Sequoia` class plus `TrunkBuilder`, `CrownBuilder`, `RootSystem`, bark material and trunk shape (`src/tree.js` re-exports them) |
| `src/fire/` | `FireSimulation` coordinating `FlameField`, `SmokeField`, `SeedRain`, `EmberRise`, `SeedlingPatch`, `LadderFuel`, `FireLight`, `FireAtmosphere` |
| `src/seasons/` | `DayNightLighting`, `StarField`, `Precipitation`, `ShadowRefresher` (coordinated by `Seasons` in `src/seasons.js`) |
| `src/foliage/` | `FoliageTextureFactory` and the leaf painters |
| `src/woodpecker.js`, `src/beetle.js`, `src/raven.js` | the `Woodpecker`, `Beetle` and `Raven` models (`src/animals.js` re-exports every animal) |
| `src/animalKit.js` | the shared modelling kit (lofts, fur, long hairs, feathers, eyes) |
| `src/squirrel.js` | the `Squirrel` model: head, plumed tail, and how the whole animal moves |
| `src/squirrelBody.js` | the squirrel's body and legs: loads the Blender model, furs it, and bends its joints so the paws stay planted |
| `src/models/squirrel-body.glb` | that model (skin, paws and skeleton). Rebuild it with `/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P scripts/build-squirrel.py` (made with Blender 4.5) |
| `src/wildlife.js` | one behaviour class per animal (`SquirrelBehaviour`, `WoodpeckerBehaviour`, `BeetleBehaviour`, `RavenFlock`) |
| `src/facts.js` | educational content |
