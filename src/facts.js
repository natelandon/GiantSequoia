// Educational content. Figures come from the U.S. National Park Service,
// the USGS, and the IUCN Red List. Where sources disagree, ranges are used.
//
// `anchor` is the name of a 3D anchor in tree.js (or `world` for a fixed point);
// chapters without one appear only in the guided tour.
// `view` is where the camera flies to: absolute positions, or offsets from the anchor.

export const HOTSPOTS = [
  {
    id: 'size',
    anchor: 'trunk',
    title: 'A Giant Among Trees',
    subtitle: 'Sequoiadendron giganteum · cypress family (Cupressaceae)',
    body: [
      'Giant sequoias are the largest trees on Earth by volume. This model is based on the <b>General Sherman Tree</b> in Sequoia National Park, the biggest single-stem tree known.',
      'Coast redwoods, their cousins near the Pacific, grow taller (about 116 m). Giant sequoias win on sheer bulk: their trunks stay massive almost all the way up instead of tapering quickly.',
    ],
    stats: [
      ['Height', '83.8 m (275 ft)'],
      ['Base diameter', '11.1 m (36.5 ft)'],
      ['Trunk volume', '≈ 1,487 m³ (52,500 ft³)'],
      ['Estimated age', '≈ 2,200 years (NPS estimate)'],
    ],
    dyk: 'General Sherman’s largest branch is about 2 m (6.8 ft) thick. That is thicker than the trunks of most full-grown trees.',
    view: { pos: [48, 28, 72], target: [0, 38, 0] },
  },
  {
    id: 'bark',
    anchor: 'bark',
    title: 'Armor Made of Bark',
    subtitle: 'Spongy, fibrous, and fire-resistant',
    body: [
      'Sequoia bark is cinnamon-red, soft, and stringy, and it splits into deep vertical ridges. On old trees it can be <b>up to about 60 cm (2 ft) thick</b>.',
      'The bark has almost no flammable resin or pitch, and it insulates the living layer underneath from heat. The bark and wood are also rich in <b>tannins</b>, bitter compounds that help protect against fungi and insects.',
    ],
    stats: [
      ['Bark thickness', 'up to ≈ 60 cm'],
      ['Color', 'cinnamon to reddish-brown'],
    ],
    dyk: 'Real sequoia bark feels soft and fibrous, and you can pull it apart in strands. That loose, fibrous structure is part of what makes it a good insulator.',
    view: { offsetOut: 7, up: 1, targetUp: 0 },
  },
  {
    id: 'scar',
    anchor: 'scar',
    title: 'Built for Fire',
    subtitle: 'Scars that tell a story',
    body: [
      'Many old sequoias carry blackened hollows at their base called <b>fire scars</b> (or “cat faces”). They usually form on the uphill side of the trunk, where fallen debris collects and flames linger.',
      'For thousands of years, low to moderate fires, started by lightning and by Indigenous burning, swept through sequoia groves every few years to few decades. Their heat dries cones so they open and drop seeds, and they clear litter and open the canopy. Seedlings need bare mineral soil and sunlight, so sequoias <b>rely on fire</b> to reproduce well.',
    ],
    stats: [
      ['Historic fire interval', '≈ every 6–35 years'],
    ],
    dyk: 'Scientists match each scar to a dated tree ring. A single old sequoia can record dozens of fires, and some record more than 100.',
    view: { offsetOut: 13, up: 0.5, targetUp: 0 },
    fire: 'ground',
  },
  {
    id: 'cones',
    anchor: 'world',
    world: [1.0, 0.05, 9.0],
    title: 'Small Cones, Tiny Seeds',
    subtitle: 'The world’s largest tree starts as a flake',
    body: [
      'Despite the tree’s size, its cones are only about the size of a chicken egg: <b>5–9 cm (2–3.5 in)</b> long. These are shown at true scale next to the person.',
      'Cones can stay green and closed on the tree for up to 20 years. A big tree may hold <b>10,000 to 30,000 cones</b> at a time. Seeds get released when fire heat dries the cones, when Douglas squirrels chew the green scales, and when tiny longhorn beetle larvae bore into them.',
      'Each seed is a thin flake about 3–6 mm long, like a flake of oatmeal. Seedlings need <b>bare mineral soil and sunlight</b>, which is exactly what a fire leaves behind.',
    ],
    stats: [
      ['Cone length', '5–9 cm'],
      ['Seeds per cone', '≈ 200'],
      ['Seed length', '≈ 3–6 mm'],
    ],
    dyk: 'The person in this scene is 1.8 m tall. The tree is about 47 times taller, but it grew from a seed lighter than a grain of rice.',
    view: { pos: [2.2, 0.75, 10.3], target: [1.0, 0.0, 9.0] },
  },
  {
    id: 'crown',
    anchor: 'crown',
    title: 'Crown & Leaves',
    subtitle: 'Evergreen scales, not needles',
    body: [
      'Sequoia leaves are small, sharp, overlapping <b>scales</b>, mostly 3–6 mm long, packed in spirals around the twigs. They give the foliage its dusty blue-green color.',
      'Young sequoias are slim cones with branches down to the ground. As they age, they shed their lower limbs. The crown becomes the rounded, irregular shape you see here, sitting high above a bare trunk.',
    ],
    stats: [
      ['Leaf length', 'mostly 3–6 mm'],
      ['First branches (old trees)', 'often 30–45 m up'],
    ],
    dyk: 'Drag the age slider below the scene to watch a young cone-shaped tree become a giant with a rounded crown.',
    view: { offsetOut: 26, up: 6, targetUp: 0 },
  },
  {
    id: 'top',
    anchor: 'top',
    title: 'Lightning & the Treetop',
    subtitle: 'Height stops, growth does not',
    body: [
      'Old sequoias stand above the rest of the forest, so lightning often strikes them. Many ancient trees have <b>dead or broken tops</b>, mostly from fire and lightning damage, and new tops grow up from the branches below.',
      'A sequoia’s height levels off after about 800–1,500 years, but its trunk keeps getting wider for the rest of its life. Big old sequoias add <b>more wood each year</b> than they did when young.',
    ],
    stats: [
      ['Tallest known sequoias', '≈ 95 m (310 ft)'],
    ],
    dyk: 'The ground can be 80 m below the top. The water that keeps these leaves alive has to be pulled all that way up from the roots.',
    view: { pos: [24, 92, 34], target: [0, 80, 0] },
  },
  {
    id: 'roots',
    anchor: 'roots',
    title: 'Shallow, Wide Roots',
    subtitle: 'No taproot, just a huge mat',
    body: [
      'You might expect a giant tree to have giant deep roots. A sequoia has <b>no taproot</b>. Most of its roots lie within about <b>1 m (3 ft)</b> of the surface, but they can spread <b>30 m (100 ft) or more</b> from the trunk and cover about an acre.',
      'The roots of neighboring trees intertwine, which helps groves stand together. A wide footprint keeps the tree stable: old sequoias usually fall only when fire, rot or erosion weakens the base and roots.',
    ],
    stats: [
      ['Root depth', 'mostly within ≈ 1 m'],
      ['Root spread', '30+ m from trunk'],
    ],
    dyk: 'Trampled soil can damage these shallow roots. That’s why many famous sequoias now have fences and boardwalks around them.',
    view: { pos: [62, 14, 70], target: [0, -2, 0] },
    showRoots: true,
  },
  {
    id: 'habitat',
    title: 'Where Sequoias Grow',
    subtitle: 'A narrow belt in the Sierra Nevada',
    body: [
      'Wild giant sequoias grow in only about <b>65–75 groves</b> (the count depends on how groves are defined), scattered along the western slope of California’s Sierra Nevada. They grow mostly between <b>1,400 and 2,150 m (4,600–7,000 ft)</b> in elevation.',
      'They depend on deep winter snowpack, which melts slowly into the soil through the dry summer. They share their forests with white firs, sugar pines, incense cedars, and ponderosa pines, like the trees in the background here.',
      'Indigenous peoples, including the Mono (Monache), Yokuts, Tübatulabal and Paiute, have lived alongside the sequoia groves for thousands of years. They also used fire to shape these landscapes.',
    ],
    stats: [
      ['Native range', '≈ 420 km (260 mi) of the Sierra Nevada'],
      ['Elevation', '1,400–2,150 m'],
    ],
    dyk: 'Many millions of years ago, relatives of sequoias grew across much of the Northern Hemisphere. Today the species survives naturally only in this one mountain range.',
    view: { pos: [-140, 60, 180], target: [0, 30, 0] },
    living: true,
    map: true,
  },
  {
    id: 'threats',
    title: 'Fire, Drought & the Future',
    subtitle: 'IUCN Red List: Endangered (assessed 2013)',
    body: [
      'After more than a century with few fires, dead wood and young trees built up in many groves. Combined with hotter droughts, this has led to <b>severe wildfires</b> that burn hot enough to kill even giant sequoias.',
      'The Castle Fire (2020) and the KNP Complex and Windy fires (2021) killed an estimated <b>13–19% of the world’s large giant sequoias</b> (trees at least 1.2 m / 4 ft across) in just two years. During and after the 2012–2016 drought, a native bark beetle (<i>Phloeosinus</i>) also killed some drought-stressed sequoias, something rarely seen before.',
      'Land managers now use <b>prescribed burns</b> (carefully planned, low-intensity fires) and remove excess fuel to make groves safer. They also plant seedlings where fires were too severe for the forest to recover by itself.',
    ],
    stats: [
      ['Large sequoias lost 2020–21', '≈ 13–19%'],
      ['Conservation status', 'Endangered'],
    ],
    dyk: 'The fire that sequoias need is small and frequent. The fire that kills them is huge and rare. Protecting them means bringing back the good kind.',
    view: { pos: [-40, 18, 60], target: [0, 20, 0] },
    fire: 'mega',
  },
  {
    id: 'age',
    title: 'Living History',
    subtitle: 'Thousands of years in one trunk',
    body: [
      'Giant sequoias are among the oldest living things on Earth. Ring counts on stumps show some trees lived <b>more than 3,200 years</b>.',
      'Each year a tree adds one growth ring. A wide ring means a good year with plenty of water, and a thin ring means a drought. Scientists read these rings to learn about climate and fire going back thousands of years.',
      'Use the <b>timeline slider</b> at the bottom to grow this tree from a seedling and see what was happening in the world as it grew.',
    ],
    stats: [
      ['Oldest known (ring count)', '3,200+ years'],
      ['This tree sprouted', 'roughly 2,200 years ago'],
    ],
    dyk: 'When this tree sprouted, the Roman Republic was still expanding across the Mediterranean.',
    view: { pos: [60, 30, 90], target: [0, 36, 0] },
    rings: true,
  },
];

// Present year. The modelled tree germinated REFERENCE_AGE years earlier (astronomical -174 = 175 BCE).
export const PRESENT_YEAR = 2026;

export const HISTORY = [
  [-174, 'Around this time (roughly 2,200 years ago), a seed lands on bare soil after a fire and sprouts on the western slope of the Sierra Nevada.'],
  [-26, 'Augustus becomes the first Roman emperor.'],
  [79, 'Mount Vesuvius erupts and buries Pompeii.'],
  [476, 'The Western Roman Empire falls.'],
  [800, 'Charlemagne is crowned emperor in Rome.'],
  [1000, 'Norse sailors reach North America, around this time.'],
  [1215, 'The Magna Carta is sealed in England.'],
  [1440, 'Gutenberg develops his printing press, around this time.'],
  [1492, 'Columbus reaches the Caribbean.'],
  [1776, 'The U.S. Declaration of Independence is signed.'],
  [1852, 'Hunter Augustus T. Dowd comes upon the Calaveras Grove. Within a year, its “Discovery Tree” is cut down for display.'],
  [1864, 'The Yosemite Grant protects the Mariposa Grove of giant sequoias.'],
  [1879, 'According to park tradition, trapper James Wolverton names the General Sherman Tree.'],
  [1890, 'Sequoia National Park is established to protect the groves.'],
  [1969, 'Humans walk on the Moon.'],
  [2021, 'Lightning-started wildfires in 2020–21 kill an estimated 13–19% of the world’s large sequoias. The KNP Complex Fire reaches Giant Forest; the General Sherman Tree’s base is wrapped in fire-resistant material, and it survives.'],
  [2026, 'Today: still growing, adding wood every year.'],
];

// Years are stored in astronomical numbering (0 = 1 BCE, -174 = 175 BCE), the
// same convention as the NOAA tree-ring data, so there is no "year 0" shown.
export function formatYear(y) {
  return y <= 0 ? `${1 - y} BCE` : y < 1000 ? `${y} CE` : `${y}`;
}

// ---------------------------------------------------------------------------
// Fire ecology comparison. Both scenarios share the same phase boundaries
// (fractions of the timeline), so visitors can flip between them at any
// moment and compare like with like.
// ---------------------------------------------------------------------------
export const FIRE_PHASES = [0, 0.12, 0.3, 0.48, 0.68, 1];

export const FIRE_SCENARIOS = {
  ground: {
    label: 'Natural ground fire',
    phases: [
      {
        title: 'A summer thunderstorm',
        text: 'For thousands of years, lightning and Indigenous burning sent low fires through sequoia groves every few years to few decades, keeping the forest floor open. Here a summer thunderstorm builds over the ridge, and lightning strikes a tall dead snag. The dry wood starts to smoulder.',
      },
      {
        title: 'A low fire creeps through',
        text: 'Flames stay low, well below the big trees’ lowest branches, burning dry needles and fallen branches. The fire moves slowly along the ground, leaving black char behind it.',
      },
      {
        title: 'The giant shrugs it off',
        text: 'Thick, resin-free bark insulates the living wood. The fire chars the base of the trunk, sometimes adding to an old fire scar, but the crown, 40 m and more above, is never reached.',
      },
      {
        title: 'Heat opens the cones',
        text: 'Hot, dry air rising from the fire dries the cones overhead. They open and drop their seeds onto the freshly cleared ground. Seeds are shown enlarged here so you can see them.',
      },
      {
        title: 'A nursery in the ash',
        text: 'Seedlings need bare mineral soil and sunlight, exactly what the fire left behind. Within a few years, young sequoias crowd the sunny openings. Seedlings are shown a few years after the fire.',
      },
    ],
  },
  mega: {
    label: 'Modern megafire',
    phases: [
      {
        title: 'Lightning over a century of fuel',
        text: 'After more than a century with few fires (fire suppression and the end of Indigenous burning), thick layers of needles and logs and dense thickets of young white firs and incense cedars, called "ladder fuels", surround the giant. The great 2020–21 sequoia fires all began this way: Castle in 2020, and KNP Complex and Windy in 2021, were all started by lightning storms.',
      },
      {
        title: 'A hotter, faster fire',
        text: 'Fed by drought-dried fuel, flames grow many metres tall and the fire spreads fast. The Castle Fire (2020) and the KNP Complex and Windy fires (2021) burned this way through parts of the sequoia groves.',
      },
      {
        title: 'Flames climb the ladder',
        text: 'The burning thickets carry fire upward into the crown. Thick bark protects the trunk, but it cannot protect a crown that is burning.',
      },
      {
        title: 'The crown is scorched',
        text: 'With its leaves scorched or burned away, the tree can no longer make food. Many cones burn in the crown, so far fewer seeds survive to sprout.',
      },
      {
        title: 'Aftermath',
        text: 'In 2020–21, fires like this killed an estimated 13–19% of the world’s large giant sequoias (trees at least 1.2 m / 4 ft across). Prescribed burns and clearing ladder fuels help bring back the gentle kind of fire these trees depend on.',
      },
    ],
  },
};

export const FIRE_COMPARE = [
  ['Fuel', 'Thin needle layer', 'Deep litter and thickets of young trees'],
  ['Flames', 'Low, about 0.5–2 m', 'Tens of metres, reaching the crown'],
  ['Trunk', 'Charred at the base', 'Charred far up the trunk'],
  ['Crown', 'Untouched', 'Scorched or burned away'],
  ['Seeds', 'Released onto bare soil', 'Many burned in the cones'],
  ['Outcome', 'Tree survives, many seedlings', 'Tree often dies, few seedlings'],
];

// ---------------------------------------------------------------------------
// Wildlife in the "Seasons & wildlife" panel.
// ---------------------------------------------------------------------------
export const WILDLIFE = [
  {
    id: 'squirrel',
    name: 'Douglas squirrel',
    latin: 'Tamiasciurus douglasii',
    photo: {
      src: 'images/douglas-squirrel.jpg',
      alt: 'A Douglas squirrel on a fallen log in Sequoia National Park: olive-brown back, orange chest and legs, white eye ring, and a bushy grey-edged tail.',
      credit: 'Photo: Toffel, Wikimedia Commons, public domain',
    },
    text: 'Also called the chickaree. It cuts green sequoia cones from high in the tree and eats the fleshy green cone scales. It eats few of the tiny seeds, so many seeds fall free. It also buries cones to eat in winter. Watch it climb to a limb, cut cones among the foliage, then run down the trunk head-first.',
  },
  {
    id: 'woodpecker',
    name: 'White-headed woodpecker',
    latin: 'Dryobates albolarvatus',
    photo: {
      src: 'images/woodpecker.jpg',
      alt: 'A white-headed woodpecker perched on a branch: black body, all-white head and throat, a small red patch on the back of the head, and a grey chisel bill.',
      credit: 'Photo: Adam Jackson, Wikimedia Commons, CC0',
    },
    text: 'A woodpecker of Sierra Nevada conifer forests. It flakes off bark scales to find insects and also eats pine seeds. Woodpeckers carve nest holes in dead trees and dead branches, including old snags in sequoia groves, and owls, bats, squirrels and other animals later move into the old holes.',
  },
  {
    id: 'beetle',
    name: 'Longhorn cone beetle',
    latin: 'Phymatodes nitidus',
    photo: {
      src: 'images/beetle.jpg',
      alt: 'Close-up of a Phymatodes nitidus beetle from Kern County, California: red-brown head, thorax and legs, long antennae, and glossy black wing covers crossed by two white bands.',
      credit: 'Photo: Junkyardsparkle, Kern County, CA, Wikimedia Commons, CC0',
    },
    text: 'Shown 2.5× life size, on a fallen cone. A small longhorn beetle with reddish-brown head, thorax and legs; its wing covers are reddish at the base and dark toward the tip, with pale bands. Its larvae tunnel into green sequoia cones. The damaged cone scales dry out and open, releasing seeds a few at a time: a steady seed rain that continues even in years without fire.',
  },
  {
    id: 'raven',
    name: 'Common raven',
    latin: 'Corvus corax',
    photo: {
      src: 'images/raven.jpg',
      alt: 'A common raven soaring overhead, seen from below: long fingered wingtips and a wedge-shaped tail.',
      credit: 'Photo: Mykola Swarnyk, Wikimedia Commons, CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    },
    text: 'Ravens soar over Sierra groves on updrafts, often in pairs, and sometimes nest high in big conifers. Look for the wedge-shaped tail, heavy bill and long, finger-tipped wings that set a raven apart from a crow. They circle above the treetop.',
  },
];
