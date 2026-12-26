// A shift of the modelled ΔT (TT − UT), in units of its uncertainty, to
// test how results far from the present depend on the Earth's rotation:
// ΔT = model + k σ(year). Zero by default. Kept apart from astro.js so
// that pages can pass it to the precision worker without loading it.
let shift = 0;
export const DELTA_T_SHIFTS = [-2, -1, 0, 1, 2];
export const deltaTShift = () => shift;
export function setDeltaTShift(k) { shift = DELTA_T_SHIFTS.includes(Number(k)) ? Number(k) : 0; }
// How it is written: +σ, −2σ, nothing for the model itself
export const sigma = (k) => (k ? `${k > 0 ? '+' : '−'}${Math.abs(k) === 1 ? '' : Math.abs(k)}σ` : '');
