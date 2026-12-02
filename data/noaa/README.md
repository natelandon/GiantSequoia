# NOAA tree-ring and fire-scar data

Source files are kept here unmodified. `scripts/build-ring-data.py` turns them into `src/data/rings.js`.
Downloaded from the NOAA NCEI World Data Service for Paleoclimatology on 2026-12-01.

## Ring widths: `ca726-crn-noaa.txt`

Touchan, R., Hughes, M.K., Meko, D.M., Brown, P.M., Woodhouse, C.A., Baisan, C.H. *Sierra Regional Giant Sequoia Composite, SEGI, ITRDB CA726.* NOAA NCEI.
- Landing page: https://www.ncei.noaa.gov/access/paleo-search/study/32195
- Dataset DOI: https://doi.org/10.25921/1pfh-mb79
- Publication: Touchan, R., Black, B., Shamir, E., Hughes, M.K., Meko, D.M. (2021). *A multimillennial snow water equivalent reconstruction from giant sequoia tree rings.* Climate Dynamics. https://doi.org/10.1007/s00382-020-05548-0

Contents: a standardised ring-width index (`trsgi`, where 1.0 = average growth) and the number of trees sampled, for each year from 1373 BCE to 2012 CE. Years use astronomical numbering (0 = 1 BCE). The index is a composite of 23 giant sequoia groves.

## Fire scars: `usmr1002.fhx`, `usmr1002-fhx-noaa.txt`

Swetnam, T.W. *Swetnam fire data from Moro Rock, IMPD USMR1002.* International Multiproxy Paleofire Database, NOAA NCEI.
- Related publication: Swetnam, T.W., Baisan, C.H., Caprio, A.C., Brown, P.M., Touchan, R., Anderson, R.S., Hallett, D.J. (2009). *Multi-millennial fire history of the Giant Forest, Sequoia National Park, California, USA.* Fire Ecology 5(3): 120–150. https://doi.org/10.4996/fireecology.0503120

Contents: FHX2-format fire-scar record from 12 ponderosa pines at Moro Rock in the Giant Forest, 1261–1991. These trees record the surface fires that burned through the grove.

## Terms

NOAA asks users to cite the original publication, the NOAA landing page, the dataset and publication DOIs, and the date accessed. No other restrictions are stated.
