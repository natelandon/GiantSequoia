# Grove map source data

Downloaded 2026-12-01. `scripts/build-map-data.py` turns these files into `src/data/groveMap.js`.

| File | What it is | Source and licence |
|---|---|---|
| `groves.json` | 81 giant sequoia groves: name, managing area, coordinates, elevation, notes | Parsed from Wikipedia, [List of giant sequoia groves](https://en.wikipedia.org/wiki/List_of_giant_sequoia_groves), CC BY-SA 4.0. Coordinates are grove reference points, not grove boundaries. |
| `fires-2020-2021.geojson` | Final perimeters of the Castle and Shotgun fires (2020, SQF Complex), and the KNP Complex and Windy fires (2021). CAUSE 1 = lightning | CAL FIRE FRAP, [California Fire Perimeters (all)](https://catalog.data.gov/dataset/california-fire-perimeters-all), public data. Simplified to about 150 m. CAL FIRE notes that perimeters can be over-generalised and may include unburned islands. |
| `parks.geojson` | Yosemite, Sequoia and Kings Canyon National Park boundaries | National Park Service Land Resources Division boundary service, US government public domain. Simplified. |
| `basemap.json` | California outline, Sierra Nevada and Central Valley region polygons, Lake Tahoe, and a few cities | [Natural Earth](https://www.naturalearthdata.com/), public domain. |
