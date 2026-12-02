import { heightAtAge, widthFactorAtAge, trunkRadiusAt, REFERENCE_AGE } from '../tree.js';
import { HISTORY, PRESENT_YEAR, formatYear } from '../facts.js';
import { $ } from './dom.js';

const GERMINATION_YEAR = PRESENT_YEAR - REFERENCE_AGE;

/** The "Grow the tree" slider: sets the tree's age and explains that moment. */
export class AgeTimeline {
  constructor({ tree, onChange }) {
    this.tree = tree;
    this.onChange = onChange;
    this.input = $('age');
    this.input.addEventListener('input', () => this.set(this.input.valueAsNumber));
    this.set(REFERENCE_AGE);
  }

  get age() {
    return this.input.valueAsNumber;
  }

  set(age) {
    this.input.value = age;
    this.tree.setAge(age);
    const year = GERMINATION_YEAR + age;
    const h = heightAtAge(age);
    const d = 2 * trunkRadiusAt(1.4) * widthFactorAtAge(age);
    $('age-year').textContent = year === PRESENT_YEAR ? 'Today' : formatYear(year);
    $('age-years').textContent = `${age.toLocaleString()} years old`;
    $('age-height').textContent = `Height ≈ ${h.toFixed(h < 10 ? 1 : 0)} m`;
    $('age-diam').textContent = `Diameter ≈ ${d.toFixed(d < 2 ? 2 : 1)} m`;
    let ev = HISTORY[0];
    for (const e of HISTORY) if (e[0] <= year) ev = e;
    $('age-event').innerHTML = `<b>${formatYear(ev[0])}:</b> ${ev[1]}`;
    this.onChange?.(age);
  }

  reset() {
    if (this.age !== REFERENCE_AGE) this.set(REFERENCE_AGE);
  }
}
